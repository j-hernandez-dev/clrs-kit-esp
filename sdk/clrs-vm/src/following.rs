//! Seguir un programa mientras se ejecuta: anotar por dónde va y detenerlo.
//!
//! Hace falta que se compilara para eso. Cada `paso` del programa llega a quien lo sigue; con un [`DebugControl`], además se
//! puede detener ahí. Mientras está detenido se ven sus variables: ver [`ShownState`].
//!
//! - `control` es lo que pide quien depura, que puede estar en otro hilo, y decide dónde detenerse.
//! - `state` es lo que se ve de un programa detenido.

mod control;
mod state;

use bytecode::{Place, TextId};

pub(crate) use control::Debugger;
pub use control::{Breakpoint, DebugControl, DebugOrder};
pub(crate) use state::unnamed;
pub use state::{ShownContent, ShownFrame, ShownMemory, ShownState, ShownVariable};

/// Cuántos pasos se anotan de un programa. Después sigue sin ellos.
pub const PROGRAM_STEPS: usize = 100_000;

/// Cuántos se anotan de cada prueba.
pub const TEST_STEPS: usize = 10_000;

/// Quién sigue a un programa.
pub struct Following<'a> {
    /// Recibe lo que va pasando.
    pub listen: &'a mut dyn FnMut(TraceEvent),
    /// Cuántos pasos se anotan como mucho.
    pub limit: usize,
    /// Con qué se detiene el programa. Nada, si sólo se anotan sus pasos.
    pub control: Option<&'a DebugControl>,
}

impl<'a> Following<'a> {
    /// El mismo, para seguir un programa que dura menos que él.
    pub fn shortened<'b>(self) -> Following<'b>
    where
        'a: 'b,
    {
        Following {
            listen: self.listen,
            limit: self.limit,
            control: self.control,
        }
    }
}

/// Lo que va pasando.
#[derive(Debug, Clone, PartialEq)]
pub enum TraceEvent {
    /// El programa dio un paso.
    Step(TraceStep),
    /// Ya no se anotan más pasos.
    Truncated,
    /// Lo que escribe un punto de registro, o por qué no se pudo calcular la condición de uno.
    Message {
        /// De qué punto es.
        breakpoint: u32,
        /// Si es un error.
        is_error: bool,
        /// Lo que dice.
        text: String,
        /// Dónde está el programa.
        place: Place,
    },
    /// El programa se detuvo, y espera una orden.
    Stopped(Box<Stop>),
    /// Sigue.
    Continued,
    /// Lo que escribe una prueba mientras se depura.
    Output(String),
}

/// Un paso de un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TraceStep {
    /// Dónde está.
    pub place: Place,
    /// Si no es una instrucción, sino el principio o el final de una función.
    pub flow: Option<Flow>,
}

/// El principio o el final de una llamada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Flow {
    /// Si empieza. Si no, termina, también por un error.
    pub is_start: bool,
    /// El nombre de la función, en los textos del programa.
    pub function: TextId,
    /// El número de la llamada, que no se repite.
    pub frame: u32,
    /// El de la que la hizo. Nada, si fue el programa principal.
    pub parent: Option<u32>,
}

/// Un programa detenido.
#[derive(Debug, Clone, PartialEq)]
pub struct Stop {
    /// Por qué se detuvo.
    pub reason: StopReason,
    /// Dónde.
    pub place: Place,
    /// Lo que se ve de él.
    pub state: ShownState,
    /// En qué puntos de interrupción.
    pub breakpoints: Vec<u32>,
    /// Algo más que decir, como que no se pudo calcular una condición.
    pub message: Option<String>,
}

/// Por qué se detiene un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopReason {
    /// Se pidió al empezar.
    Entry,
    /// Se pidió una pausa.
    Pause,
    /// Llegó a un punto de interrupción.
    Breakpoint,
    /// Avanzó lo que se pidió.
    Step,
}

/// Una llamada en marcha, para quien sigue el programa.
#[derive(Debug, Clone, Copy)]
pub(crate) struct FollowedFrame {
    pub id: u32,
    pub parent: Option<u32>,
    /// Qué función es.
    pub function: usize,
    /// Cuántas llamadas había a medias cuando empezó: con eso se sabe dónde están sus registros.
    pub depth: usize,
    /// Por dónde va. Si sólo se anotan los pasos, su declaración.
    pub place: Place,
}

/// Lo que sabe la máquina de quien sigue el programa.
pub(crate) struct Follower<'a> {
    listen: &'a mut dyn FnMut(TraceEvent),
    limit: usize,
    recorded: usize,
    is_truncated: bool,
    pub frames: Vec<FollowedFrame>,
    last_frame: u32,
    /// Por dónde va el programa principal.
    pub main_place: Option<Place>,
    pub debugger: Option<Debugger<'a>>,
}

impl<'a> Follower<'a> {
    /// `is_test`: si el programa se ejecuta para probarlo, y sus pruebas empiezan después.
    pub fn new(following: Following<'a>, is_test: bool) -> Self {
        let mut debugger = following.control.map(Debugger::new);

        if let Some(debugger) = &mut debugger {
            debugger.set_entering(!is_test);
        }
        Self {
            listen: following.listen,
            limit: following.limit,
            recorded: 0,
            is_truncated: false,
            frames: Vec::new(),
            last_frame: 0,
            main_place: None,
            debugger,
        }
    }

    pub fn tell(&mut self, event: TraceEvent) {
        (self.listen)(event);
    }

    /// Anota un paso, si todavía cabe.
    fn record(&mut self, step: TraceStep) {
        if self.recorded < self.limit {
            self.recorded += 1;
            self.tell(TraceEvent::Step(step));
        } else if !self.is_truncated {
            self.is_truncated = true;
            self.tell(TraceEvent::Truncated);
        }
    }

    /// Empieza una prueba. Lo que va antes no cuenta como pasos suyos, ni es donde se detiene al empezar.
    pub fn restart(&mut self) {
        self.recorded = 0;
        self.is_truncated = false;
        if let Some(debugger) = &mut self.debugger {
            debugger.set_entering(true);
        }
    }

    /// El programa llegó a un lugar.
    pub fn arrive(&mut self, place: Place) {
        // Sólo importa por dónde va cada llamada si alguien la puede mirar.
        if self.debugger.is_some() {
            match self.frames.last_mut() {
                Some(frame) => frame.place = place,
                None => self.main_place = Some(place),
            }
        }
        self.record(TraceStep { place, flow: None });
    }

    /// Empieza una función.
    pub fn enter(&mut self, function: usize, name: TextId, place: Place, depth: usize) {
        self.last_frame += 1;

        let frame = FollowedFrame {
            id: self.last_frame,
            parent: self.frames.last().map(|frame| frame.id),
            function,
            depth,
            place,
        };

        self.frames.push(frame);
        self.record(TraceStep {
            place,
            flow: Some(Flow {
                is_start: true,
                function: name,
                frame: frame.id,
                parent: frame.parent,
            }),
        });
    }

    /// Termina la última que empezó.
    pub fn leave(&mut self, name_of: impl Fn(usize) -> TextId) {
        let Some(frame) = self.frames.pop() else {
            return;
        };

        self.record(TraceStep {
            place: self
                .frames
                .last()
                .map_or(frame.place, |caller| caller.place),
            flow: Some(Flow {
                is_start: false,
                function: name_of(frame.function),
                frame: frame.id,
                parent: frame.parent,
            }),
        });
    }
}
