//! Lo que pide quien depura un programa, y dónde hay que detenerse.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use bytecode::Watch;

/// Lo que pide quien depura un programa. Puede hacerlo desde otro hilo mientras el programa se ejecuta.
#[derive(Debug, Default)]
pub struct DebugControl {
    state: Mutex<Requests>,
    changed: Condvar,
    /// Si hay algo nuevo. Así un programa que no está detenido sólo mira esto en cada paso.
    has_news: AtomicBool,
    stops_on_entry: bool,
}

#[derive(Debug, Default)]
struct Requests {
    orders: VecDeque<DebugOrder>,
    /// Los puntos de interrupción. Valen para todos los programas que use este control, como los casos de unas pruebas.
    breakpoints: Vec<Breakpoint>,
    /// Cuántas veces han cambiado.
    version: u64,
}

/// Una orden para el programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DebugOrder {
    /// Que se detenga.
    Pause,
    /// Que siga.
    Continue,
    /// Que siga hasta el próximo paso, aunque sea dentro de una función.
    StepIn,
    /// Hasta el próximo de la misma función, o de la que la llamó.
    StepOver,
    /// Hasta volver a la que llamó.
    StepOut,
    /// Que termine.
    Terminate,
}

/// Un punto de interrupción.
#[derive(Debug, Clone, PartialEq)]
pub struct Breakpoint {
    /// Un número que no se repite.
    pub id: u32,
    /// En qué archivo del programa está.
    pub file: u32,
    /// En qué línea. Ahí debe empezar un paso.
    pub line: u32,
    /// Lo que se escribió en él.
    pub watch: Watch,
}

impl DebugControl {
    /// `stops_on_entry`: si el programa se detiene en su primer paso.
    pub fn new(breakpoints: Vec<Breakpoint>, stops_on_entry: bool) -> Self {
        Self {
            state: Mutex::new(Requests {
                orders: VecDeque::new(),
                breakpoints,
                version: 1,
            }),
            has_news: AtomicBool::new(true),
            stops_on_entry,
            ..Self::default()
        }
    }

    /// Da una orden. Se atienden todas, en el orden en que llegan.
    pub fn send(&self, order: DebugOrder) {
        self.change(|requests| requests.orders.push_back(order));
    }

    /// Cambia los puntos de interrupción. Uno que sigue igual conserva cuántas veces se alcanzó.
    pub fn set_breakpoints(&self, breakpoints: Vec<Breakpoint>) {
        self.change(|requests| {
            requests.breakpoints = breakpoints;
            requests.version += 1;
        });
    }

    fn change(&self, change: impl FnOnce(&mut Requests)) {
        change(&mut self.lock());
        self.has_news.store(true, Ordering::Release);
        self.changed.notify_all();
    }

    fn lock(&self) -> MutexGuard<'_, Requests> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Por dónde va un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Spot {
    /// Qué está haciendo: su parte principal, o la respuesta a un evento.
    pub activity: u32,
    /// Cuántas llamadas tiene a medias.
    pub depth: usize,
    /// Cuál es la última.
    pub frame: Option<u32>,
}

/// Hasta dónde avanza un programa que se detuvo.
#[derive(Debug, Clone, Copy)]
struct StepPlan {
    order: DebugOrder,
    /// Desde dónde. Nada, si lo que hacía ya terminó: entonces, hasta lo siguiente que haga.
    from: Option<Spot>,
}

impl StepPlan {
    /// Si ya avanzó lo que se pidió.
    fn is_done(self, now: Spot) -> bool {
        let Some(from) = self.from else {
            return true;
        };

        match self.order {
            DebugOrder::StepIn => true,
            // Lo que responde a otro evento no es lo que se estaba siguiendo.
            DebugOrder::StepOver | DebugOrder::StepOut if now.activity != from.activity => false,
            DebugOrder::StepOver => {
                now.depth < from.depth || (now.depth == from.depth && now.frame == from.frame)
            }
            DebugOrder::StepOut => now.depth < from.depth,
            DebugOrder::Pause | DebugOrder::Continue | DebugOrder::Terminate => false,
        }
    }
}

/// Lo que recuerda la máquina de un programa que se depura.
pub(crate) struct Debugger<'a> {
    control: &'a DebugControl,
    pub breakpoints: Vec<Breakpoint>,
    /// De qué cambio son.
    version: u64,
    /// Cuántas veces se alcanzó cada punto.
    hits: HashMap<u32, u64>,
    plan: Option<StepPlan>,
    /// Si falta detenerse en el primer paso.
    is_entering: bool,
}

/// Lo que se pidió desde el paso anterior.
#[derive(Default)]
pub(crate) struct News {
    pub is_paused: bool,
    pub is_terminated: bool,
}

impl<'a> Debugger<'a> {
    pub fn new(control: &'a DebugControl) -> Self {
        // Este programa todavía no los conoce.
        control.has_news.store(true, Ordering::Release);

        Self {
            control,
            breakpoints: Vec::new(),
            version: 0,
            hits: HashMap::new(),
            plan: None,
            is_entering: control.stops_on_entry,
        }
    }

    /// Dice si el paso siguiente es el primero. Al depurar una prueba, lo que va antes no cuenta.
    pub fn set_entering(&mut self, is_entering: bool) {
        self.is_entering = is_entering && self.control.stops_on_entry;
    }

    /// Mira qué se pidió. Las órdenes de avanzar son para un programa detenido: aquí sobran.
    pub fn read_news(&mut self) -> News {
        let mut news = News::default();

        // Casi nunca hay nada, y mirarlo cuesta menos que cambiarlo.
        if self.control.has_news.load(Ordering::Acquire) {
            let control = self.control;
            let mut requests = control.lock();

            control.has_news.store(false, Ordering::Release);

            self.update_breakpoints(&requests);
            for order in requests.orders.drain(..) {
                news.is_paused |= order == DebugOrder::Pause;
                news.is_terminated |= order == DebugOrder::Terminate;
            }
        }
        news
    }

    fn update_breakpoints(&mut self, requests: &Requests) {
        if self.version == requests.version {
            return;
        }
        for breakpoint in &requests.breakpoints {
            if !self.breakpoints.contains(breakpoint) {
                self.hits.remove(&breakpoint.id);
            }
        }
        self.breakpoints.clone_from(&requests.breakpoints);
        self.version = requests.version;
    }

    /// Alcanza un punto. Da si esta vez cuenta.
    pub fn hit(&mut self, breakpoint: &Breakpoint) -> bool {
        let count = self.hits.entry(breakpoint.id).or_default();

        *count += 1;
        breakpoint.watch.hits.is_none_or(|hits| hits.is_met(*count))
    }

    /// Si es el primer paso y hay que detenerse.
    pub fn take_entry(&mut self) -> bool {
        std::mem::take(&mut self.is_entering)
    }

    /// Si avanzó lo que se pidió.
    pub fn is_step_done(&self, now: Spot) -> bool {
        self.plan.is_some_and(|plan| plan.is_done(now))
    }

    /// Terminó algo de lo que hace el programa, y ahora espera. Dice si con eso avanzó lo que se pidió: si se estaba dentro de una
    /// función, ya salió de ella.
    pub fn finish(&mut self, activity: u32) -> bool {
        let Some(plan) = &mut self.plan else {
            return false;
        };

        match plan.from {
            Some(from) if from.activity == activity && from.depth > 0 => true,
            Some(from) if from.activity == activity => {
                plan.from = None;
                false
            }
            _ => false,
        }
    }

    /// Espera a que se pida seguir. Da si hay que hacerlo: si no, el programa termina.
    ///
    /// `now` es por dónde va. Nada, si no está haciendo nada: entonces, avanzar es llegar a lo siguiente que haga.
    pub fn wait(&mut self, now: Option<Spot>) -> bool {
        let control = self.control;
        let mut requests = control.lock();

        self.plan = None;
        loop {
            self.update_breakpoints(&requests);
            match requests.orders.pop_front() {
                Some(DebugOrder::Terminate) => return false,
                // Ya está detenido.
                Some(DebugOrder::Pause) => {}
                Some(order) => {
                    if order != DebugOrder::Continue {
                        self.plan = Some(StepPlan { order, from: now });
                    }
                    return true;
                }
                None => {
                    requests = control
                        .changed
                        .wait(requests)
                        .unwrap_or_else(PoisonError::into_inner);
                }
            }
        }
    }
}
