//! Lo que hace la máquina cuando alguien sigue el programa: anotar cada paso, detenerse y enseñar sus variables.

use bytecode::{Outline, Place, Scope, StepId, TextId, Variable};

use super::memory::owner_value;
use super::{Loaded, Machine, Position};
use crate::error::{ErrorKind, RuntimeError};
use crate::following::{
    Breakpoint, Debugger, FollowedFrame, Follower, ShownFrame, ShownState, ShownVariable, Stop,
    StopReason, TraceEvent, unnamed,
};
use crate::memory::MemoryView;
use crate::show::{function_name, value_text};
use crate::value::{ArrayRef, Packed, Value};

/// Hasta dónde se enseña un arreglo: cuántos niveles y cuántos elementos de cada uno.
const MAXIMUM_DEPTH: usize = 4;
const MAXIMUM_CHILDREN: usize = 100;

const CANCELLED: &str = "Se detuvo la depuración.";

/// Las variables con valor que se ven desde un sitio, por su nombre. Si dos se llaman igual, vale la de más adentro.
#[derive(Default)]
pub(super) struct Bindings(Vec<(TextId, Value)>);

impl Bindings {
    fn set(&mut self, name: TextId, value: Value) {
        match self.0.iter_mut().find(|(known, _)| *known == name) {
            Some(known) => known.1 = value,
            None => self.0.push((name, value)),
        }
    }

    /// Una variable, por cómo se escribe.
    pub fn get(&self, texts: &[String], name: &str) -> Option<Value> {
        self.0
            .iter()
            .find(|(known, _)| texts[known.0 as usize] == name)
            .map(|&(_, value)| value)
    }
}

/// Un programa detenido entre dos instrucciones.
#[derive(Clone, Copy)]
struct Paused<'s> {
    functions: &'s [Loaded<'s>],
    stack: &'s [Packed],
    at: Position,
}

impl<'a> Machine<'a> {
    // ---- Anotar

    /// El programa llega a un paso.
    pub(super) fn follow(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
        at: Position,
        step: StepId,
    ) -> Result<(), String> {
        let step = self.program.steps[step.0 as usize];
        let Some(follower) = &mut self.follower else {
            return Ok(());
        };

        follower.arrive(step.place);
        if step.can_stop && follower.debugger.is_some() {
            let paused = Paused {
                functions,
                stack,
                at,
            };

            self.debug(paused, step.place)
        } else {
            Ok(())
        }
    }

    /// Empieza una función.
    pub(super) fn follow_enter(&mut self, function: usize) {
        let source = &self.program.functions[function];
        let depth = self.frames.len();

        if let Some(follower) = &mut self.follower
            && let Some(outline) = &source.outline
        {
            follower.enter(function, source.name, outline.place, depth);
        }
    }

    /// Termina la función en curso.
    pub(super) fn follow_leave(&mut self) {
        let program = self.program;

        if let Some(follower) = &mut self.follower {
            follower.leave(|function| program.functions[function].name);
        }
    }

    /// Un error termina las llamadas que empezaron cuando había más de unas cuantas a medias.
    pub(super) fn follow_unwinding(&mut self, depth: Option<usize>) {
        while let Some(follower) = &self.follower
            && follower
                .frames
                .last()
                .is_some_and(|frame| depth.is_none_or(|depth| frame.depth > depth))
        {
            self.follow_leave();
        }
    }

    // ---- Detenerse

    /// Decide si el programa se detiene en un paso y, si lo hace, espera a que se pida seguir.
    fn debug(&mut self, paused: Paused<'_>, place: Place) -> Result<(), String> {
        let Some(news) = self.debugger().map(Debugger::read_news) else {
            return Ok(());
        };

        if news.is_terminated {
            return Err(self.cancel());
        }

        let (depth, frame) = self.follower.as_ref().map_or((0, None), last_frame);
        // Se cuentan siempre: un mensaje de registro no depende de por qué se detenga el programa.
        let (breakpoints, message) = self.reach_breakpoints(paused, place);
        let Some(debugger) = self.debugger() else {
            return Ok(());
        };
        let reason = if debugger.take_entry() {
            StopReason::Entry
        } else if news.is_paused {
            StopReason::Pause
        } else if !breakpoints.is_empty() {
            StopReason::Breakpoint
        } else if debugger.is_step_done(depth, frame) {
            StopReason::Step
        } else {
            return Ok(());
        };
        let state = self.show_state(paused);

        self.tell(TraceEvent::Stopped(Box::new(Stop {
            reason,
            place,
            state,
            breakpoints,
            message,
        })));
        if self
            .debugger()
            .is_some_and(|debugger| !debugger.wait(depth, frame))
        {
            return Err(self.cancel());
        }
        self.tell(TraceEvent::Continued);
        Ok(())
    }

    fn debugger(&mut self) -> Option<&mut Debugger<'a>> {
        self.follower.as_mut()?.debugger.as_mut()
    }

    /// El programa se canceló mientras esperaba.
    pub(super) fn explain_cancelled(&mut self) -> RuntimeError {
        RuntimeError {
            message: CANCELLED.to_owned(),
            place: None,
            kind: ErrorKind::Cancelled,
        }
    }

    fn cancel(&mut self) -> String {
        self.testing.kind = ErrorKind::Cancelled;
        CANCELLED.to_owned()
    }

    fn tell(&mut self, event: TraceEvent) {
        if let Some(follower) = &mut self.follower {
            follower.tell(event);
        }
    }

    /// Cuenta los puntos de esta línea y escribe los mensajes de registro. Da en cuáles hay que detenerse, y por qué no se pudo
    /// calcular la condición de alguno.
    fn reach_breakpoints(
        &mut self,
        paused: Paused<'_>,
        place: Place,
    ) -> (Vec<u32>, Option<String>) {
        let reached: Vec<Breakpoint> = self.debugger().map_or_else(Vec::new, |debugger| {
            debugger
                .breakpoints
                .iter()
                .filter(|point| point.line == place.start_line && point.file == place.file)
                .cloned()
                .collect()
        });
        let mut stopping = Vec::new();
        let mut message = None;

        if reached.is_empty() {
            return (stopping, message);
        }

        let bindings = self.bindings(paused);

        for breakpoint in reached {
            let condition = breakpoint
                .watch
                .condition
                .as_ref()
                .map_or(Ok(true), |condition| self.is_met(condition, &bindings));

            match condition {
                Ok(true) => {}
                Ok(false) => continue,
                Err(problem) => {
                    let text = format!(
                        "No se pudo evaluar la condición del punto de interrupción de la línea {}: {problem}",
                        breakpoint.line
                    );

                    self.tell(TraceEvent::Message {
                        breakpoint: breakpoint.id,
                        is_error: true,
                        text: text.clone(),
                        place,
                    });
                    message = Some(text);
                    stopping.push(breakpoint.id);
                    continue;
                }
            }

            let counts = self
                .debugger()
                .is_some_and(|debugger| debugger.hit(&breakpoint));

            if !counts {
                continue;
            }
            match &breakpoint.watch.message {
                None => stopping.push(breakpoint.id),
                Some(segments) => {
                    let text = self.render(segments, &bindings);

                    self.tell(TraceEvent::Message {
                        breakpoint: breakpoint.id,
                        is_error: false,
                        text,
                        place,
                    });
                }
            }
        }
        (stopping, message)
    }

    // ---- Variables

    /// Por dónde va una llamada.
    fn position_of(&self, paused: Paused<'_>, frame: &FollowedFrame) -> Position {
        self.frames
            .get(frame.depth)
            .map_or(paused.at, |known| known.position)
    }

    /// Por dónde va el programa principal.
    fn main_position(&self, paused: Paused<'_>) -> Position {
        self.main_end
            .or_else(|| self.frames.first().map(|frame| frame.position))
            .unwrap_or(paused.at)
    }

    /// Añade las variables con valor de unos ámbitos.
    fn bind<'s>(
        &self,
        paused: Paused<'_>,
        position: Position,
        variables: impl IntoIterator<Item = &'s Variable>,
        bindings: &mut Bindings,
    ) {
        let far = paused.functions[position.function].source.far_slots as usize;

        for variable in variables {
            let value = owner_value(paused.stack, position.base, far, variable.place);

            match self.unboxed(value) {
                Value::Unset => {}
                value => bindings.set(variable.name, value),
            }
        }
    }

    /// Las del programa principal. Las de sus bloques de código sólo se ven fuera de toda función.
    fn main_bindings(&self, paused: Paused<'_>) -> Bindings {
        let position = self.main_position(paused);
        let source = paused.functions[position.function].source;
        let is_outside = self
            .follower
            .as_ref()
            .is_none_or(|follower| follower.frames.is_empty());
        let mut bindings = Bindings::default();

        for scope in open_scopes(source.scopes(), position) {
            // El primero dura hasta el final del programa.
            if is_outside || scope.end as usize == source.code.len() {
                self.bind(paused, position, &scope.variables, &mut bindings);
            }
        }
        bindings
    }

    /// Todo lo que se puede nombrar donde está el programa.
    fn bindings(&self, paused: Paused<'_>) -> Bindings {
        let mut bindings = self.main_bindings(paused);

        if let Some(frame) = self
            .follower
            .as_ref()
            .and_then(|follower| follower.frames.last())
        {
            let position = self.position_of(paused, frame);

            self.bind(paused, position, self.parameters_of(frame), &mut bindings);
            for scope in open_scopes(self.outline_of(frame).scopes.as_slice(), position) {
                self.bind(paused, position, &scope.variables, &mut bindings);
            }
        }
        bindings
    }

    fn show_state(&mut self, paused: Paused<'_>) -> ShownState {
        let program = self.program;
        let mut view = program.uses_memory.then(MemoryView::default);
        let globals = self.main_bindings(paused);
        let variables = self.show_bindings(globals, &mut view);
        let followed = self
            .follower
            .as_ref()
            .map_or_else(Vec::new, |follower| follower.frames.clone());
        let mut frames = Vec::with_capacity(followed.len());

        for frame in &followed {
            let position = self.position_of(paused, frame);
            let (mut parameters, mut locals) = (Bindings::default(), Bindings::default());

            self.bind(paused, position, self.parameters_of(frame), &mut parameters);
            for scope in open_scopes(&self.outline_of(frame).scopes, position) {
                self.bind(paused, position, &scope.variables, &mut locals);
            }
            frames.push(ShownFrame {
                id: frame.id,
                name: function_name(program, u32::try_from(frame.function).unwrap_or_default())
                    .to_owned(),
                place: frame.place,
                parameters: self.show_bindings(parameters, &mut view),
                locals: self.show_bindings(locals, &mut view),
            });
        }

        ShownState {
            place: self
                .follower
                .as_ref()
                .and_then(|follower| follower.main_place),
            variables,
            frames,
            // Al final: ya se conocen los punteros de todas las variables.
            memory: view.map(|view| view.finish(&mut self.heap, program)),
        }
    }

    fn show_bindings(
        &mut self,
        bindings: Bindings,
        view: &mut Option<MemoryView>,
    ) -> Vec<ShownVariable> {
        let program = self.program;

        bindings
            .0
            .into_iter()
            .map(|(name, value)| {
                self.show_value(value, view, &mut Vec::new())
                    .named(program.texts[name.0 as usize].as_str())
            })
            .collect()
    }

    /// Un valor, con lo que contiene. `open` son los arreglos en los que está.
    fn show_value(
        &mut self,
        value: Value,
        view: &mut Option<MemoryView>,
        open: &mut Vec<ArrayRef>,
    ) -> ShownVariable {
        if let Some(view) = view
            && let Some(pointer) = self.heap.memory.view(value)
        {
            return view.describe(&self.heap, &pointer);
        }

        let kind = match value {
            Value::Array(array) => return self.show_array(array, view, open),
            Value::Text(_) => "cadena",
            Value::Number(_) => "número",
            Value::Boolean(_) => "booleano",
            Value::Function(_) | Value::Library(_) | Value::Closure(_) => "función",
            _ => "nulo",
        };

        unnamed(kind, value_text(&mut self.heap, self.program, value))
    }

    fn show_array(
        &mut self,
        array: ArrayRef,
        view: &mut Option<MemoryView>,
        open: &mut Vec<ArrayRef>,
    ) -> ShownVariable {
        const KIND: &str = "arreglo";

        if open.contains(&array) {
            return unnamed(KIND, "↻ referencia circular");
        }

        let count = self.heap.array(array).len();
        let shown = unnamed(KIND, format!("Arreglo({count})"));

        if open.len() >= MAXIMUM_DEPTH {
            return shown;
        }

        open.push(array);

        let mut children: Vec<_> = (0..count.min(MAXIMUM_CHILDREN))
            .map(|index| {
                let item = self.heap.array(array).get(index).or_null().value();

                self.show_value(item, view, open).named(index.to_string())
            })
            .collect();

        open.pop();
        if count > MAXIMUM_CHILDREN {
            children.push(
                unnamed(
                    "información",
                    format!("{} elementos más", count - MAXIMUM_CHILDREN),
                )
                .named("…"),
            );
        }
        ShownVariable {
            children,
            is_indexed: true,
            ..shown
        }
    }

    fn outline_of(&self, frame: &FollowedFrame) -> &Outline {
        self.program.functions[frame.function]
            .outline
            .as_ref()
            .expect("sólo se sigue una función que se puede seguir")
    }

    fn parameters_of(&self, frame: &FollowedFrame) -> &[Variable] {
        &self.outline_of(frame).parameters
    }
}

/// Cuántas llamadas hay y cuál es la última.
fn last_frame(follower: &Follower<'_>) -> (usize, Option<u32>) {
    (
        follower.frames.len(),
        follower.frames.last().map(|frame| frame.id),
    )
}

/// Los ámbitos en los que está una llamada, de fuera hacia dentro.
fn open_scopes(scopes: &[Scope], position: Position) -> impl Iterator<Item = &Scope> {
    // La instrucción en marcha es la anterior a la siguiente.
    let current = position.next - 1;

    scopes
        .iter()
        .filter(move |scope| (scope.start as usize..scope.end as usize).contains(&current))
}
