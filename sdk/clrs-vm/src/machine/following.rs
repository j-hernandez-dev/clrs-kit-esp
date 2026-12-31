//! Lo que hace la máquina cuando alguien sigue el programa: anotar cada paso, detenerse y enseñar sus variables.

use std::borrow::Cow;

use bytecode::{Instruction, Outline, Place, Scope, StepId, TextId, Variable};

use super::memory::owner_value;
use super::{Loaded, Machine, Position, WINDOW, main_base};
use crate::error::{ErrorKind, RuntimeError};
use crate::following::{
    Breakpoint, Debugger, FollowedFrame, News, ShownFrame, ShownState, ShownVariable, Spot,
    StepKind, Stop, StopReason, TraceEvent, TraceStep, WAITING, unnamed,
};
use crate::library::native_at;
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

/// Un programa detenido.
#[derive(Clone, Copy)]
struct Halted<'s> {
    functions: &'s [Loaded<'s>],
    stack: &'s [Packed],
    doing: Doing,
}

/// Lo que hacía un programa al detenerse.
#[derive(Debug, Clone, Copy)]
pub(super) enum Doing {
    /// Iba a ejecutar la instrucción siguiente a una posición.
    Running(Position),
    /// Esperaba a que ocurriera algo en sus ventanas. Su parte principal puede estar a medias.
    Waiting,
    /// Acababa de terminar lo que hacía.
    Finishing,
}

/// Las llamadas a medias de algo que hace el programa, y dónde están sus registros.
struct Calls<'s> {
    stack: Cow<'s, [Packed]>,
    /// Por dónde va cada una, también las que no se siguen.
    positions: Vec<Position>,
    followed: Vec<FollowedFrame>,
}

impl Calls<'_> {
    /// Por dónde va una de las que se siguen.
    fn position_of(&self, frame: &FollowedFrame) -> Option<Position> {
        self.positions.get(frame.depth).copied()
    }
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

        follower.work = self.heap.work();
        follower.arrive(step.place);
        if step.can_stop && follower.debugger.is_some() {
            let halted = Halted {
                functions,
                stack,
                doing: Doing::Running(at),
            };

            self.debug(halted, step.place)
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
            follower.work = self.heap.work();
            follower.enter(function, source.name, outline.place, depth);
        }
    }

    /// Termina la función en curso.
    pub(super) fn follow_leave(&mut self) {
        let program = self.program;

        if let Some(follower) = &mut self.follower {
            follower.work = self.heap.work();
            follower.leave(|function| program.functions[function].name);
        }
    }

    /// Un error termina las llamadas que empezaron cuando había más de unas cuantas a medias.
    pub(super) fn follow_unwinding(&mut self, depth: Option<usize>) {
        while let Some(follower) = &self.follower
            && follower
                .activity
                .frames
                .last()
                .is_some_and(|frame| depth.is_none_or(|depth| frame.depth > depth))
        {
            self.follow_leave();
        }
    }

    /// El programa no tiene nada que ejecutar: anota qué espera.
    pub(super) fn follow_rest(&mut self, functions: &[Loaded<'_>]) {
        let is_main_done = self.main_value.is_some();
        let Some(follower) = &mut self.follower else {
            return;
        };

        if let Some((at, activity)) = self.schedule.dialog() {
            if let Instruction::CallLibrary { function, .. }
            | Instruction::CallLibraryFrom { function, .. } =
                functions[at.function].source.code[at.next - 1]
            {
                follower.rest(TraceStep {
                    place: activity.place,
                    activity: activity.id,
                    kind: StepKind::Dialog(native_at(self.library[usize::from(function.0)]).name),
                    work: follower.work,
                });
            }
        } else if is_main_done {
            follower.rest(TraceStep {
                place: None,
                activity: 0,
                kind: StepKind::Idle,
                work: follower.work,
            });
        }
    }

    // ---- Detenerse

    /// Decide si el programa se detiene en un paso y, si lo hace, espera a que se pida seguir.
    fn debug(&mut self, halted: Halted<'_>, place: Place) -> Result<(), String> {
        let news = self.read_news();

        if news.is_terminated {
            return Err(self.cancel());
        }

        // Se cuentan siempre: un mensaje de registro no depende de por qué se detenga el programa.
        let (breakpoints, message) = self.reach_breakpoints(halted, place);
        let Some(follower) = &mut self.follower else {
            return Ok(());
        };
        let spot = follower.activity.spot();
        let Some(debugger) = &mut follower.debugger else {
            return Ok(());
        };
        let reason = if debugger.take_entry() {
            StopReason::Entry
        } else if news.is_paused {
            StopReason::Pause
        } else if !breakpoints.is_empty() {
            StopReason::Breakpoint
        } else if debugger.is_step_done(spot) {
            StopReason::Step
        } else {
            return Ok(());
        };
        let state = self.show_state(halted);

        self.stop(
            Stop {
                reason,
                place,
                state,
                breakpoints,
                message,
            },
            Some(spot),
        )
    }

    /// Avisa de que el programa está detenido, y espera a que se pida seguir.
    fn stop(&mut self, stop: Stop, spot: Option<Spot>) -> Result<(), String> {
        self.tell(TraceEvent::Stopped(Box::new(stop)));
        if self.debugger().is_some_and(|debugger| !debugger.wait(spot)) {
            return Err(self.cancel());
        }
        self.tell(TraceEvent::Continued);
        Ok(())
    }

    /// Lo que se pidió desde la última vez.
    pub(super) fn read_news(&mut self) -> News {
        self.debugger().map(Debugger::read_news).unwrap_or_default()
    }

    /// Detiene un programa que no está en ninguna instrucción: espera a que ocurra algo en sus ventanas.
    pub(super) fn stop_idle(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
        reason: StopReason,
        doing: Doing,
    ) -> Result<(), RuntimeError> {
        let state = self.show_state(Halted {
            functions,
            stack,
            doing,
        });
        let spot = match doing {
            Doing::Waiting => self.schedule.main().map(|(_, activity)| activity.spot()),
            _ => None,
        };
        let stop = Stop {
            reason,
            place: state
                .frames
                .last()
                .map(|frame| frame.place)
                .or(state.place)
                .unwrap_or_default(),
            state,
            breakpoints: Vec::new(),
            message: Some(WAITING.to_owned()),
        };

        self.stop(stop, spot).map_err(|_| self.explain_cancelled())
    }

    /// Terminó la parte principal o la respuesta a un evento, y el programa espera. Si se estaba avanzando en ella, se detiene.
    pub(super) fn finish_activity(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
    ) -> Result<(), RuntimeError> {
        let Some(follower) = &mut self.follower else {
            return Ok(());
        };
        let activity = std::mem::take(&mut follower.activity);

        if follower
            .debugger
            .as_mut()
            .is_some_and(|debugger| debugger.finish(activity.id))
        {
            self.stop_idle(functions, stack, StopReason::Step, Doing::Finishing)
        } else {
            Ok(())
        }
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
        halted: Halted<'_>,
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

        let bindings = self.bindings(halted);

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

    /// Las llamadas a medias, de las primeras a las que están en marcha. Las de quien espera una respuesta van antes que las de quien
    /// se la da.
    fn calls<'s>(&self, halted: Halted<'s>) -> Vec<Calls<'s>> {
        let mut calls = Vec::new();
        let mut waiting = match halted.doing {
            Doing::Running(at) => {
                let activity = self.follower.as_ref().map(|follower| &follower.activity);

                calls.push(Calls {
                    stack: Cow::Borrowed(halted.stack),
                    positions: self
                        .frames
                        .iter()
                        .map(|frame| frame.position)
                        .chain([at])
                        .collect(),
                    followed: activity.map_or_else(Vec::new, |activity| activity.frames.clone()),
                });
                activity
                    .and_then(|activity| activity.caller)
                    .map(|caller| caller.paused)
            }
            Doing::Waiting => self.schedule.main().map(|(paused, _)| paused),
            Doing::Finishing => None,
        };

        while let Some(id) = waiting
            && let Some((registers, positions, activity)) = self.schedule.halfway(id)
        {
            let floor = main_base(self.program) + WINDOW;

            calls.push(Calls {
                stack: [&halted.stack[..floor], registers].concat().into(),
                positions,
                followed: activity.frames.clone(),
            });
            waiting = activity.caller.map(|caller| caller.paused);
        }
        calls.reverse();
        calls
    }

    /// Por dónde va el programa principal.
    fn main_position(&self, calls: &[Calls<'_>]) -> Option<Position> {
        self.main_end
            .or_else(|| self.schedule.main_position())
            .or_else(|| calls.first()?.positions.first().copied())
    }

    /// Añade las variables con valor de unos ámbitos.
    fn bind<'s>(
        &self,
        halted: Halted<'_>,
        stack: &[Packed],
        position: Position,
        variables: impl IntoIterator<Item = &'s Variable>,
        bindings: &mut Bindings,
    ) {
        let far = halted.functions[position.function].source.far_slots as usize;

        for variable in variables {
            let value = owner_value(stack, position.base, far, variable.place);

            match self.unboxed(value) {
                Value::Unset => {}
                value => bindings.set(variable.name, value),
            }
        }
    }

    /// Las del programa principal. Las de sus bloques de código sólo se ven fuera de toda función.
    fn main_bindings(&self, halted: Halted<'_>, calls: &[Calls<'_>]) -> Bindings {
        let mut bindings = Bindings::default();
        let Some(position) = self.main_position(calls) else {
            return bindings;
        };
        let source = halted.functions[position.function].source;
        let is_outside = calls.iter().all(|calls| calls.followed.is_empty());

        for scope in open_scopes(source.scopes(), position) {
            // El primero dura hasta el final del programa.
            if is_outside || scope.end as usize == source.code.len() {
                // Sus registros están siempre en su sitio.
                self.bind(
                    halted,
                    halted.stack,
                    position,
                    &scope.variables,
                    &mut bindings,
                );
            }
        }
        bindings
    }

    /// Las variables de una llamada: lo que recibió y lo que declaró.
    fn frame_bindings(
        &self,
        halted: Halted<'_>,
        calls: &Calls<'_>,
        frame: &FollowedFrame,
    ) -> [Bindings; 2] {
        let (mut parameters, mut locals) = (Bindings::default(), Bindings::default());

        if let Some(position) = calls.position_of(frame) {
            let outline = self.outline_of(frame);
            let bind = |variables: &[Variable], bindings: &mut Bindings| {
                self.bind(halted, &calls.stack, position, variables, bindings);
            };

            bind(&outline.parameters, &mut parameters);
            for scope in open_scopes(&outline.scopes, position) {
                bind(&scope.variables, &mut locals);
            }
        }
        [parameters, locals]
    }

    /// Todo lo que se puede nombrar donde está el programa.
    fn bindings(&self, halted: Halted<'_>) -> Bindings {
        let calls = self.calls(halted);
        let mut bindings = self.main_bindings(halted, &calls);

        if let Some(last) = calls.last()
            && let Some(frame) = last.followed.last()
        {
            for (name, value) in self
                .frame_bindings(halted, last, frame)
                .into_iter()
                .flat_map(|own| own.0)
            {
                bindings.set(name, value);
            }
        }
        bindings
    }

    fn show_state(&mut self, halted: Halted<'_>) -> ShownState {
        let program = self.program;
        let mut view = program.uses_memory.then(MemoryView::default);
        let calls = self.calls(halted);
        let globals = self.main_bindings(halted, &calls);
        let variables = self.show_bindings(globals, &mut view);
        let mut frames = Vec::new();

        for (calls, frame) in calls
            .iter()
            .flat_map(|calls| calls.followed.iter().map(move |frame| (calls, frame)))
        {
            let [parameters, locals] = self.frame_bindings(halted, calls, frame);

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
}

/// Los ámbitos en los que está una llamada, de fuera hacia dentro.
fn open_scopes(scopes: &[Scope], position: Position) -> impl Iterator<Item = &Scope> {
    // La instrucción en marcha es la anterior a la siguiente.
    let current = position.next - 1;

    scopes
        .iter()
        .filter(move |scope| (scope.start as usize..scope.end as usize).contains(&current))
}
