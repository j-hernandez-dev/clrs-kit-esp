//! Un programa con ventanas: qué se ejecuta en cada momento.
//!
//! El programa tiene un solo hilo. Lo que hace en sus componentes provoca eventos, y después de cada llamada deja paso a los que
//! ya ocurrieron; si espera a una persona, su función queda a medias y se atiende lo demás. Hay tres clases de turno: el
//! programa principal o la prueba, la respuesta a un evento y una pregunta que hay que responder antes de seguir, como si se
//! cierra una ventana.
//!
//! Una función que puede tener que esperar reserva el turno mientras responde a un evento: si dos avanzaran a la vez, cada una
//! encontraría a medias lo que hace la otra. Lo suelta mientras espera a la persona, que puede tardar lo que quiera.

use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;

use bytecode::{Instruction, Register};

use super::following::Doing;
use super::guards::Guard;
use super::{END_OF_INPUT, Frame, Loaded, Machine, Position, WINDOW, explain_console, main_base};
use crate::console::{Line, Waker};
use crate::error::{ErrorKind, RuntimeError};
use crate::following::{Activity, StopReason};
use crate::gui::{Callback, Datum, Model, Notice, Problem, Request, Shared};
use crate::library::gui::{Gui, Pause, explain, no_screen, to_value, with_code};
use crate::text::Units;
use crate::value::{Packed, Value};

/// Cada cuánto se mira, mientras se espera, si alguien quiere detener el programa.
const CHECK: Duration = Duration::from_millis(20);

/// Cuántas veces pasan los demás antes de que una respuesta que terminó suelte el turno. Con esto, los programas que escriben
/// desde varias respuestas a la vez dan lo mismo que en la 3.0.0.
const PASSES: u32 = 4;

/// Lo que se está ejecutando.
pub(super) enum Turn {
    /// El programa principal, o la función de una prueba.
    Main,
    /// La respuesta a un evento.
    Event {
        /// Si nadie más responde mientras tanto.
        reserves: bool,
    },
    /// Una función que decide algo.
    Question(Question),
}

/// Algo que decide el programa. Lo deciden, por orden, todas las funciones que lo atienden, hasta que una se opone.
pub(super) struct Question {
    request: Request,
    /// La que responde ahora.
    asked: usize,
    /// La función a medias que lo pidió. Nada, si fue la persona.
    asker: Option<u32>,
}

/// Algo que ocurrió y tiene quien lo atienda.
struct Event {
    component: usize,
    callback: Callback,
    values: Vec<Datum>,
}

/// Un paso pendiente. Se dan en orden.
enum Job {
    /// Ocurrió algo: hay que ver si se puede responder ya.
    Begin(Event),
    /// Responder.
    Answer(Event),
    /// Seguir con una función a medias.
    Continue(u32),
    /// Soltar el turno, después de dejar pasar esas veces a los demás.
    Release(u32),
}

/// Quien espera a que termine la respuesta en curso.
enum Waiter {
    Event(Event),
    /// Una función a medias que ya tiene lo que esperaba.
    Paused(u32),
}

/// Lo que falta atender de las ventanas de un programa.
#[derive(Default)]
pub(super) struct Schedule {
    jobs: VecDeque<Job>,
    waiters: VecDeque<Waiter>,
    /// Si una respuesta reservó el turno.
    is_reserved: bool,
    /// Si se ejecuta el programa principal o la función de una prueba.
    is_main: bool,
    paused: Vec<Paused>,
    last: u32,
}

/// Una función a medias.
struct Paused {
    id: u32,
    turn: Turn,
    at: Position,
    /// Sus registros y los de las funciones a las que llamó.
    registers: Vec<Packed>,
    frames: Vec<Frame>,
    guards: Vec<Guard>,
    activity: Activity,
    waiting: Waiting,
    /// Lo que esperaba, cuando ya se sabe.
    result: Option<Value>,
}

/// Qué espera una función a medias.
enum Waiting {
    Dialog(u64),
    /// Que se decida algo que pidió ella.
    Answer,
    /// Que le vuelva a tocar.
    Turn,
    /// Que se termine de atender todo lo que provocó.
    Quiet,
    Line,
}

impl Schedule {
    /// Empieza el programa principal o la función de una prueba.
    pub const fn start(&mut self) {
        self.is_main = true;
    }

    /// Los valores que usan las funciones a medias.
    pub fn values(&self) -> impl Iterator<Item = Value> + '_ {
        self.paused.iter().flat_map(|paused| {
            let closures = paused
                .frames
                .iter()
                .map(|frame| frame.position)
                .chain([paused.at])
                .filter_map(|position| position.closure)
                .map(Value::Closure);

            paused
                .registers
                .iter()
                .map(|value| value.value())
                .chain(closures)
                .chain(paused.result)
        })
    }

    /// Las llamadas a medias de cada función en pausa, con sus registros.
    pub fn calls(&self) -> impl Iterator<Item = (&[Packed], impl Iterator<Item = Position>)> {
        self.paused.iter().map(|paused| {
            let positions = paused.frames.iter().map(|frame| frame.position);

            (paused.registers.as_slice(), positions.chain([paused.at]))
        })
    }

    /// Una función a medias: sus registros, por dónde va cada una de sus llamadas y cómo se siguen.
    pub fn halfway(&self, id: u32) -> Option<(&[Packed], Vec<Position>, &Activity)> {
        let paused = &self.paused[self.find(|paused| paused.id == id)?];
        let positions = paused.frames.iter().map(|frame| frame.position);

        Some((
            &paused.registers,
            positions.chain([paused.at]).collect(),
            &paused.activity,
        ))
    }

    /// La parte principal del programa, si está a medias, y cómo se sigue.
    pub fn main(&self) -> Option<(u32, &Activity)> {
        let paused = &self.paused[self.find(|paused| matches!(paused.turn, Turn::Main))?];

        Some((paused.id, &paused.activity))
    }

    /// La función a medias que espera a que se conteste a un diálogo, y cómo se sigue. De varias, la parte principal o, si no es una de
    /// ellas, la última.
    pub fn dialog(&self) -> Option<(Position, &Activity)> {
        self.paused
            .iter()
            .filter(|paused| matches!(paused.waiting, Waiting::Dialog(_)))
            .max_by_key(|paused| matches!(paused.turn, Turn::Main))
            .map(|paused| (paused.at, &paused.activity))
    }

    /// Por dónde va la parte principal, si está a medias.
    pub fn main_position(&self) -> Option<Position> {
        self.halfway(self.main()?.0)?.1.first().copied()
    }

    fn find(&self, is_it: impl Fn(&Paused) -> bool) -> Option<usize> {
        self.paused.iter().position(is_it)
    }

    /// Si sólo queda la función que espera a que se atienda todo.
    fn is_quiet(&self) -> bool {
        !self.is_reserved && self.jobs.is_empty() && self.waiters.is_empty()
    }

    /// Ocurrió algo. Si nadie reservó el turno, se responde.
    fn begin(&mut self, event: Event) {
        if self.is_reserved {
            self.waiters.push_back(Waiter::Event(event));
        } else {
            self.is_reserved = event.callback.can_wait;
            self.jobs.push_back(Job::Answer(event));
        }
    }

    /// Terminó la respuesta que reservaba el turno, o espera a una persona.
    fn release(&mut self) {
        self.is_reserved = false;
        while !self.is_reserved
            && let Some(waiter) = self.waiters.pop_front()
        {
            match waiter {
                Waiter::Event(event) => self.begin(event),
                Waiter::Paused(id) => {
                    self.is_reserved = true;
                    self.jobs.push_back(Job::Continue(id));
                }
            }
        }
    }
}

/// Lo que toca después de un turno.
pub(super) enum Next {
    /// Ejecutar desde ahí.
    Run(Turn, Position),
    /// Nada: el programa terminó.
    Nothing,
}

impl Machine<'_> {
    /// Si hay que dejar paso a lo que ocurrió en las ventanas. Entonces lo que se ejecuta queda a medias.
    pub(super) fn must_attend(&mut self) -> bool {
        let Some(gui) = &mut self.gui else {
            return false;
        };
        let has_pending = !gui.provoked.is_empty()
            || !self.schedule.jobs.is_empty()
            || (gui.settles && self.schedule.is_main && !self.schedule.is_quiet());

        if has_pending {
            gui.pause = Some(Pause::Turn);
        }
        has_pending
    }

    /// Terminó una respuesta que había reservado el turno.
    pub(super) fn release_turn(&mut self) {
        self.schedule.jobs.push_back(Job::Release(PASSES));
    }

    /// Apunta lo que provocó el programa.
    fn schedule_provoked(&mut self) {
        let Some(gui) = &mut self.gui else {
            return;
        };

        for notice in gui.provoked.drain(..) {
            if let Some(event) = event_of(notice) {
                self.schedule.jobs.push_back(Job::Begin(event));
            }
        }
    }

    /// Deja a medias la función que se detuvo en la instrucción anterior a una posición. Da lo que hay que preguntar al programa,
    /// si es por eso, o el error si no podía esperar.
    pub(super) fn pause(
        &mut self,
        stack: &[Packed],
        at: Position,
        turn: Turn,
        pause: Pause,
    ) -> Result<Option<Question>, String> {
        let settles = self.gui.as_ref().is_some_and(|gui| gui.settles);
        let id = self.schedule.last + 1;
        let (waiting, question) = match pause {
            Pause::Dialog(operation) => (Waiting::Dialog(operation), None),
            Pause::Line => (Waiting::Line, None),
            Pause::Turn if settles && matches!(turn, Turn::Main) => (Waiting::Quiet, None),
            Pause::Turn => (Waiting::Turn, None),
            Pause::Request(request) => (
                Waiting::Answer,
                Some(Question {
                    request,
                    asked: 0,
                    asker: Some(id),
                }),
            ),
        };
        let waits_for_someone = matches!(waiting, Waiting::Dialog(_) | Waiting::Line);

        if waits_for_someone && matches!(turn, Turn::Question(_)) {
            return Err(explain(Problem::CallbackWaits));
        }
        self.schedule_provoked();
        self.schedule.last = id;

        let releases = waits_for_someone && matches!(turn, Turn::Event { reserves: true });
        let floor = main_base(self.program) + WINDOW;
        let end = (at.base + WINDOW).max(floor);

        if matches!(waiting, Waiting::Turn) {
            self.schedule.jobs.push_back(Job::Continue(id));
        }
        self.schedule.paused.push(Paused {
            id,
            turn,
            at,
            registers: stack[floor..end].to_vec(),
            frames: std::mem::take(&mut self.frames),
            guards: std::mem::take(&mut self.guards),
            activity: self
                .follower
                .as_mut()
                .map(|follower| std::mem::take(&mut follower.activity))
                .unwrap_or_default(),
            waiting,
            result: None,
        });
        if releases {
            self.schedule.release();
        }
        Ok(question)
    }

    /// Sigue con una función a medias.
    fn resume(&mut self, functions: &[Loaded<'_>], stack: &mut Vec<Packed>, place: usize) -> Next {
        let paused = self.schedule.paused.remove(place);
        let floor = main_base(self.program) + WINDOW;
        let end = floor + paused.registers.len();

        if stack.len() < end {
            stack.resize(end, Packed::UNSET);
        }
        stack[floor..end].copy_from_slice(&paused.registers);
        // Al dejar paso no se espera ningún valor.
        if let Some(value) = paused.result
            && let Some(target) =
                target_of(functions[paused.at.function].source.code[paused.at.next - 1])
        {
            stack[paused.at.base + usize::from(target.0)] = value.into();
        }
        self.frames = paused.frames;
        self.guards = paused.guards;
        if let Some(follower) = &mut self.follower {
            follower.activity = paused.activity;
        }
        self.run(paused.turn, paused.at)
    }

    fn run(&mut self, turn: Turn, at: Position) -> Next {
        self.schedule.is_main = matches!(turn, Turn::Main);
        Next::Run(turn, at)
    }

    /// Prepara una llamada a una función que atiende un evento.
    fn answer_with(&mut self, stack: &mut Vec<Packed>, turn: Turn, event: &Event) -> Next {
        let gui = self.gui.as_ref().expect("el programa tiene ventanas");
        let callee = gui.callbacks[event.callback.id as usize];
        let id = Datum::Text(gui.shared.lock().at(event.component).id.clone());
        let (function, closure) = match callee {
            Value::Function(function) => (function as usize, None),
            Value::Closure(own) => (self.heap.closure(own).function as usize, Some(own)),
            _ => unreachable!("sólo se conectan funciones del programa"),
        };
        let source = &self.program.functions[function];
        let base = main_base(self.program) + WINDOW + source.far_slots as usize;
        let asker = match &turn {
            Turn::Question(question) => question.asker,
            Turn::Main | Turn::Event { .. } => None,
        };

        if let Some(follower) = &mut self.follower {
            match asker.and_then(|asker| Some((asker, self.schedule.halfway(asker)?.2))) {
                Some((asker, activity)) => follower.activity = activity.asked_by(asker),
                None => follower.start_activity(),
            }
        }
        if stack.len() < base + WINDOW {
            stack.resize(base + WINDOW, Packed::UNSET);
        }
        // Lo que no declara no le interesa.
        for (register, value) in std::iter::once(&id)
            .chain(&event.values)
            .take(event.callback.parameters)
            .enumerate()
        {
            stack[base + register] = to_value(&mut self.heap, value).into();
        }
        self.run(
            turn,
            Position {
                function,
                next: 0,
                base,
                closure,
            },
        )
    }

    /// Lo que toca cuando no se está ejecutando nada.
    pub(super) fn next_turn(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &mut Vec<Packed>,
        is_main_done: bool,
    ) -> Result<Next, RuntimeError> {
        self.schedule_provoked();
        loop {
            let Some(gui) = &self.gui else {
                return Ok(Next::Nothing);
            };
            let settles = gui.settles;
            let shared = Arc::clone(&gui.shared);

            if let Some(request) = take(&shared, |model| model.take_request()) {
                return Ok(self.ask(
                    stack,
                    Question {
                        request,
                        asked: 0,
                        asker: None,
                    },
                ));
            }
            match self.schedule.jobs.pop_front() {
                Some(Job::Begin(event)) => {
                    // Al llegar su turno, el componente puede haberse cerrado.
                    if shared.lock().at(event.component).is_alive {
                        self.schedule.begin(event);
                    }
                    continue;
                }
                Some(Job::Answer(event)) => {
                    let turn = Turn::Event {
                        reserves: event.callback.can_wait,
                    };

                    return Ok(self.answer_with(stack, turn, &event));
                }
                Some(Job::Continue(id)) => {
                    let place = self
                        .schedule
                        .find(|paused| paused.id == id)
                        .expect("sigue a medias");

                    return Ok(self.resume(functions, stack, place));
                }
                Some(Job::Release(0)) => {
                    self.schedule.release();
                    continue;
                }
                Some(Job::Release(passes)) => {
                    self.schedule.jobs.push_back(Job::Release(passes - 1));
                    continue;
                }
                None => {}
            }
            if let Some(place) = self
                .schedule
                .find(|paused| matches!(paused.waiting, Waiting::Quiet))
                && self.schedule.is_quiet()
                && self.schedule.paused.len() == 1
            {
                return Ok(self.resume(functions, stack, place));
            }
            if let Some(notice) = take(&shared, |model| model.take_notice()) {
                if let Notice::Answer { operation, value } = &notice {
                    let value = to_value(&mut self.heap, value);

                    self.give(
                        |waiting| matches!(waiting, Waiting::Dialog(own) if own == operation),
                        value,
                    );
                } else if let Some(event) = event_of(notice) {
                    self.schedule.jobs.push_back(Job::Begin(event));
                }
                continue;
            }
            if self.is_waiting_for_line()
                && let Some(line) = self.poll_line()?
            {
                let line = self.read_value(line);

                self.give(|waiting| matches!(waiting, Waiting::Line), line);
                continue;
            }

            let is_running = shared.lock().is_running();

            if is_main_done && self.schedule.paused.is_empty() && (settles || !is_running) {
                return Ok(Next::Nothing);
            }
            self.wait_for_news(functions, stack, &shared)?;
        }
    }

    /// Una función a medias ya tiene lo que esperaba.
    fn give(&mut self, is_it: impl Fn(&Waiting) -> bool, value: Value) {
        let Some(place) = self.schedule.find(|paused| is_it(&paused.waiting)) else {
            return;
        };
        let paused = &mut self.schedule.paused[place];
        let id = paused.id;
        let reserves = matches!(paused.turn, Turn::Event { reserves: true });

        paused.result = Some(value);
        paused.waiting = Waiting::Turn;
        if !reserves {
            self.schedule.jobs.push_back(Job::Continue(id));
        } else if self.schedule.is_reserved {
            self.schedule.waiters.push_back(Waiter::Paused(id));
        } else {
            self.schedule.is_reserved = true;
            self.schedule.jobs.push_back(Job::Continue(id));
        }
    }

    /// Pregunta algo al programa.
    pub(super) fn ask(&mut self, stack: &mut Vec<Packed>, question: Question) -> Next {
        let request = &question.request;
        let (component, callback) = request.callbacks[question.asked];
        let event = Event {
            component,
            callback,
            values: request.values.clone(),
        };

        self.answer_with(stack, Turn::Question(question), &event)
    }

    /// Terminó una función que decidía algo. Si otra tiene que decidirlo, es lo que toca; si no, sigue quien lo pidió.
    pub(super) fn decide(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &mut Vec<Packed>,
        question: Question,
        answer: Value,
    ) -> Result<Option<Next>, RuntimeError> {
        let is_prevented = match answer {
            Value::Boolean(answer) => answer,
            Value::Null | Value::Unset => false,
            _ => {
                let text = "El callback de este evento debe devolver un valor lógico o NULO.";
                let (_, callback) = question.request.callbacks[question.asked];

                return Err(RuntimeError {
                    message: with_code(Problem::CallbackWaits, text),
                    place: self
                        .gui
                        .as_ref()
                        .and_then(|gui| gui.places.get(callback.id as usize).copied())
                        .flatten(),
                    kind: ErrorKind::Error,
                });
            }
        };
        let is_last = question.asked + 1 == question.request.callbacks.len();

        if !is_prevented && !is_last {
            return Ok(Some(self.ask(
                stack,
                Question {
                    asked: question.asked + 1,
                    ..question
                },
            )));
        }
        if let Some(gui) = &mut self.gui {
            let mut model = gui.shared.lock();

            model.finish_request(&question.request, is_prevented);
            gui.provoked.append(&mut model.take_provoked());
            drop(model);
            gui.refresh();
        }

        // Si lo pidió la persona, no hay ninguna función esperando.
        let Some(asker) = question.asker else {
            self.finish_activity(functions, stack)?;
            return Ok(None);
        };
        // La función que pidió cerrar una ventana no devuelve nada.
        let caller = self
            .schedule
            .find(|paused| paused.id == asker)
            .expect("espera la respuesta");

        self.schedule.paused[caller].result = Some(Value::Null);
        Ok(Some(self.resume(functions, stack, caller)))
    }

    /// Espera a que ocurra algo.
    fn wait_for_news(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
        shared: &Shared,
    ) -> Result<(), RuntimeError> {
        let has_screen = self.gui.as_ref().is_some_and(Gui::has_screen);

        if self.stop.is_set() {
            return Err(self.explain_stop());
        }
        self.follow_rest(functions);

        let news = self.read_news();

        if news.is_terminated {
            return Err(self.explain_cancelled());
        }
        if news.is_paused {
            return self.stop_idle(functions, stack, StopReason::Pause, Doing::Waiting);
        }
        // Sin nadie que las muestre, nadie va a hacer nada en ellas.
        if !has_screen && !self.testing.is_test && !self.is_waiting_for_line() {
            return Err(RuntimeError {
                message: explain(Problem::NoScreen),
                place: None,
                kind: ErrorKind::Error,
            });
        }

        self.console.flush().map_err(|error| RuntimeError {
            message: explain_console(&error),
            place: None,
            kind: ErrorKind::Error,
        })?;

        let is_watched = self.follower.is_some() || self.stop.is_used();
        let mut model = shared.lock();

        if !model.has_news() {
            drop(shared.wait(model, is_watched.then_some(CHECK)));
        } else if let Some(reason) = model.take_failure() {
            return Err(RuntimeError {
                message: no_screen(&reason),
                place: None,
                kind: ErrorKind::Error,
            });
        }
        Ok(())
    }

    /// Si el programa sigue después de su parte principal: tiene ventanas que atender. Una prueba termina con su función.
    pub(super) fn waits_for_events(&self) -> bool {
        self.gui
            .as_ref()
            .is_some_and(|gui| !gui.settles && gui.shared.lock().is_running())
    }

    fn is_waiting_for_line(&self) -> bool {
        self.schedule
            .find(|paused| matches!(paused.waiting, Waiting::Line))
            .is_some()
    }

    /// La línea que espera `leer`, si ya se escribió.
    fn poll_line(&mut self) -> Result<Option<Units>, RuntimeError> {
        self.next_line().map_err(|message| RuntimeError {
            message,
            place: None,
            kind: std::mem::take(&mut self.testing.kind),
        })
    }

    /// La siguiente línea de la entrada. Nada, si todavía no se escribió y mientras tanto se pueden atender las ventanas.
    pub(super) fn next_line(&mut self) -> Result<Option<Units>, String> {
        if let Some(line) = self.testing.next_line()? {
            return Ok(Some(line));
        }

        let line = if let Some(gui) = &self.gui {
            let shared = Arc::clone(&gui.shared);
            let wake: Waker = Arc::new(move || shared.wake());

            self.console.poll_line(&wake)
        } else {
            self.console.read_line().map(Line::Read)
        };

        match line.map_err(|error| explain_console(&error))? {
            Line::Read(Some(line)) => Ok(Some(Units::from(line.as_str()))),
            Line::Read(None) => Err(END_OF_INPUT.to_owned()),
            Line::Waiting => Ok(None),
        }
    }
}

/// Lo que ocurrió, si no es la respuesta de un diálogo.
fn event_of(notice: Notice) -> Option<Event> {
    match notice {
        Notice::Event {
            component,
            callback,
            values,
        } => Some(Event {
            component,
            callback,
            values,
        }),
        Notice::Answer { .. } => None,
    }
}

/// Saca algo de los componentes, y los suelta.
fn take<T>(shared: &Shared, take: impl FnOnce(&mut Model) -> Option<T>) -> Option<T> {
    take(&mut shared.lock())
}

/// Dónde deja su resultado una instrucción. Nada, si no da ninguno.
const fn target_of(instruction: Instruction) -> Option<Register> {
    match instruction {
        Instruction::CallLibrary { target, .. }
        | Instruction::CallLibraryFrom { target, .. }
        | Instruction::CallValue { target, .. }
        | Instruction::CallGuarded { target, .. }
        | Instruction::Read { target } => Some(target),
        _ => None,
    }
}
