//! El ciclo que ejecuta las instrucciones.

mod evaluation;
mod following;
mod guards;
mod memory;
mod operations;
mod windows;

use std::cmp::Ordering;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering as Order};

use bytecode::{
    Capture, Constant, Count, Function, Instruction, Line, Operand, Place, PointId, Program,
    Register, Slot, TextId,
};
use catalogo::values::explain_argument_count;
use catalogo::{find_function, is_space, number_text, read_number};

use crate::array::Array;
use crate::console::Console;
use crate::convert::{add, compare, is_equal, is_true, to_number};
use crate::error::{ErrorKind, Limit, RuntimeError};
use crate::following::{Follower, Following, TraceEvent};
use crate::gui::{Model, Screen};
use crate::heap::Heap;
use crate::library::gui::{Gui, Pause};
use crate::library::{Context, Native, Outside, find_used, is_memory, native_at};
use crate::memory::Name;
use crate::power::power;
use crate::show::{function_name, push_text, value_text};
use crate::testing::{PointCount, Testing, Values};
use crate::text::{TextBuilder, Units};
use crate::value::{CellRef, ClosureRef, Packed, Value};
use guards::{Callee, Failure, Guard};
use memory::{Call, note};
use windows::{Next, Schedule, Turn};

/// Qué función es el programa principal.
const MAIN: usize = 0;

/// Cuántos registros ve una llamada.
const WINDOW: usize = 256;

/// Cuántas llamadas puede haber a medias.
const MAXIMUM_CALLS: usize = 100_000;

/// Cuántas de ellas pueden esperar un error. En cada una hay que mirar qué tienen todas las que hay a medias.
const MAXIMUM_GUARDS: usize = 10_000;

/// Cuánta memoria puede usar un programa.
const MAXIMUM_MEMORY: usize = 4 << 30;

type Registers = [Packed; WINDOW];

/// Una función preparada para ejecutarse: sus constantes ya son valores.
struct Loaded<'a> {
    source: &'a Function,
    constants: Box<[Packed]>,
}

/// Por dónde va una llamada.
#[derive(Debug, Clone, Copy)]
struct Position {
    function: usize,
    /// La siguiente instrucción.
    next: usize,
    /// Su primer registro en la pila.
    base: usize,
    closure: Option<ClosureRef>,
}

/// Una llamada que espera a que termine otra.
struct Frame {
    position: Position,
    /// Dónde deja su resultado la que termina.
    target: Register,
}

/// Lo que un programa usa de fuera.
pub struct Environment<'a> {
    /// Por dónde lee y escribe.
    pub console: &'a mut dyn Console,
    /// La carpeta donde están sus archivos. Nada, si es la del proceso.
    pub folder: Option<PathBuf>,
    /// Con una semilla, los números al azar son siempre los mismos.
    pub seed: Option<u32>,
    /// Quien lo sigue paso a paso. Hace falta que el programa se compilara para eso.
    pub following: Option<Following<'a>>,
    /// Quien muestra sus ventanas. Sin nadie, un programa que las usa no puede esperar a la persona.
    pub screen: Option<&'a dyn Screen>,
    /// La fecha de hoy: año, mes y día.
    pub today: [i32; 3],
}

impl<'a> Environment<'a> {
    /// El de un programa normal, con esa consola.
    pub const fn new(console: &'a mut dyn Console) -> Self {
        Self {
            console,
            folder: None,
            seed: None,
            following: None,
            screen: None,
            today: [2000, 1, 1],
        }
    }
}

/// Lo que detiene a un programa desde fuera.
#[derive(Default, Clone, Copy)]
pub(crate) struct Stop<'a> {
    /// Se agotó su tiempo.
    pub expired: Option<&'a AtomicBool>,
    /// Alguien lo canceló.
    pub cancelled: Option<&'a AtomicBool>,
}

impl Stop<'_> {
    fn is_set(self) -> bool {
        [self.expired, self.cancelled]
            .into_iter()
            .flatten()
            .any(|signal| signal.load(Order::Relaxed))
    }

    const fn is_used(self) -> bool {
        self.expired.is_some() || self.cancelled.is_some()
    }
}

/// Ejecuta un programa hasta que termina. Si queda memoria sin liberar, da el aviso.
pub fn run(
    program: &Program,
    environment: Environment<'_>,
) -> Result<Option<String>, RuntimeError> {
    let program = Linked::new(program)?;
    // La consola y quien lo sigue pueden durar más que este programa.
    let environment = Environment {
        console: environment.console,
        following: environment.following.map(Following::shortened),
        ..environment
    };
    let mut machine = Machine::new(&program, environment, Stop::default())?;

    machine.run_main()?;
    Ok(machine.heap.memory.describe_unreleased())
}

/// Un programa completo, con las funciones de biblioteca que usa.
pub(crate) struct Linked<'a> {
    program: &'a Program,
    /// El número de cada una.
    library: Vec<u32>,
}

impl<'a> Linked<'a> {
    pub fn new(program: &'a Program) -> Result<Self, RuntimeError> {
        match check(program) {
            Ok(library) => Ok(Self { program, library }),
            Err(message) => Err(RuntimeError {
                message,
                place: None,
                kind: ErrorKind::Error,
            }),
        }
    }

    pub const fn program(&self) -> &'a Program {
        self.program
    }

    pub fn text(&self, id: TextId) -> &'a str {
        &self.program.texts[id.0 as usize]
    }
}

/// Comprueba que un programa esté completo y busca las funciones de biblioteca que usa.
fn check(program: &Program) -> Result<Vec<u32>, String> {
    if !program.is_valid() {
        return Err(DAMAGED.to_owned());
    }

    let library = find_used(program)?;
    let has_all_arguments = program
        .functions
        .iter()
        .flat_map(|function| &function.code)
        .all(|instruction| match instruction {
            Instruction::CallLibrary {
                function, count, ..
            }
            | Instruction::CallLibraryFrom {
                function, count, ..
            } => library_problem(library[usize::from(function.0)], *count).is_none(),
            _ => true,
        });

    if has_all_arguments {
        Ok(library)
    } else {
        Err(DAMAGED.to_owned())
    }
}

/// Cómo se llama una función de biblioteca, y cuántos argumentos admite como mínimo y como máximo.
fn library_arity(function: u32) -> (&'static str, usize, usize) {
    let name = native_at(function).name;
    let function = find_function(name).expect("está en el catálogo");

    (name, function.minimum(), function.parameters.len())
}

/// Por qué no se puede llamar a una función de biblioteca con esa cantidad de argumentos.
fn library_problem(function: u32, count: Count) -> Option<String> {
    let (name, minimum, maximum) = library_arity(function);
    let received = usize::from(count.0);

    (!(minimum..=maximum).contains(&received))
        .then(|| explain_argument_count(name, minimum, maximum, received, HERE))
}

/// Un programa en marcha.
pub(crate) struct Machine<'a> {
    program: &'a Program,
    functions: Vec<Loaded<'a>>,
    /// Los registros y las casillas de las llamadas, una detrás de otra.
    stack: Vec<Packed>,
    /// Lo que siempre está en uso: los textos del programa, y lo que guarda quien lo ejecuta.
    kept: Vec<Value>,
    pub heap: Heap,
    frames: Vec<Frame>,
    /// Las llamadas que pueden fallar.
    guards: Vec<Guard>,
    /// Dónde terminó el programa principal. Sus variables se siguen usando mientras se ejecutan sus pruebas.
    main_end: Option<Position>,
    /// Las funciones de biblioteca que usa el programa.
    library: &'a [u32],
    console: &'a mut dyn Console,
    outside: Outside,
    pub testing: Testing,
    /// Cuántas veces se pasó por cada punto. De una condición, cuántas se cumplió y cuántas no.
    counts: Vec<[u64; 2]>,
    stop: Stop<'a>,
    /// Quien sigue el programa.
    pub follower: Option<Follower<'a>>,
    /// Sus ventanas, si las usa.
    gui: Option<Gui<'a>>,
    /// Lo que falta atender de ellas.
    schedule: Schedule,
    /// Lo que dio el programa principal, mientras se atienden sus ventanas.
    main_value: Option<Value>,
}

/// Dónde están los argumentos de una llamada, al explicar que faltan o sobran.
const HERE: &str = "aquí";

const DAMAGED: &str = "El programa compilado está dañado. Vuelve a compilarlo.";
const TOO_MANY_CALLS: &str = "Una función se llamó a sí misma demasiadas veces. \
    Revisa si la recursión tiene un caso que la termine.";
pub(crate) const TOO_MUCH_MEMORY: &str = "El programa necesita más de 4 GB de memoria. \
    Revisa si algún ciclo guarda datos sin terminar nunca.";
const TOO_MUCH_TIME: &str = "El programa superó su tiempo y se detuvo.";
const END_OF_INPUT: &str = "El programa pide un valor con «leer», pero la entrada ya terminó.";

/// Los registros de una llamada.
fn window(stack: &mut [Packed], base: usize) -> &mut Registers {
    (&mut stack[base..base + WINDOW])
        .try_into()
        .expect("mide lo que una ventana")
}

/// Unos registros seguidos.
fn row(registers: &Registers, first: Register, count: Count) -> &[Packed] {
    let first = usize::from(first.0);

    &registers[first..first + usize::from(count.0)]
}

impl<'a> Machine<'a> {
    /// Prepara un programa. Falla si tiene ventanas y no hay dónde mostrarlas.
    pub fn new(
        program: &'a Linked<'a>,
        environment: Environment<'a>,
        stop: Stop<'a>,
    ) -> Result<Self, RuntimeError> {
        let Linked { program, library } = program;
        let gui = if Gui::is_used(program) {
            let model = Model::new(
                environment.folder.clone(),
                environment.today,
                environment.screen.is_some(),
            );

            Some(
                Gui::open(model, environment.screen, program.is_test).map_err(|message| {
                    RuntimeError {
                        message,
                        place: None,
                        kind: ErrorKind::Error,
                    }
                })?,
            )
        } else {
            None
        };
        let mut heap = Heap::new();

        if program.uses_memory {
            heap.memory.load(program);
        }

        let texts: Vec<_> = program
            .texts
            .iter()
            .map(|text| heap.text_value(text))
            .collect();
        let functions = program
            .functions
            .iter()
            .map(|function| Loaded {
                source: function,
                constants: function
                    .constants
                    .iter()
                    .map(|constant| {
                        Packed::from(match constant {
                            Constant::Null => Value::Null,
                            Constant::Boolean(value) => Value::Boolean(*value),
                            Constant::Number(number) => Value::Number(*number),
                            Constant::Text(id) => texts[id.0 as usize],
                            Constant::Function(id) => Value::Function(id.0),
                            Constant::Library(id) => Value::Library(library[usize::from(id.0)]),
                            Constant::Type(id) => Value::Type(id.0),
                        })
                    })
                    .collect(),
            })
            .collect();

        Ok(Self {
            program,
            functions,
            stack: vec![Packed::UNSET; main_base(program) + WINDOW * 4],
            kept: texts,
            heap,
            frames: Vec::new(),
            guards: Vec::new(),
            main_end: None,
            library,
            console: environment.console,
            outside: Outside::new(environment.folder, environment.seed),
            testing: Testing::new(program.is_test, &program.library),
            counts: vec![[0; 2]; program.points.len()],
            stop,
            follower: environment
                .following
                .map(|following| Follower::new(following, program.is_test)),
            gui,
            schedule: Schedule::default(),
            main_value: None,
        })
    }

    // ---- Ejecutar

    /// Ejecuta el programa principal. Da lo que devuelve, que sólo es algo si se compiló para probarlo.
    pub fn run_main(&mut self) -> Result<Value, RuntimeError> {
        self.run_from(Position {
            function: MAIN,
            next: 0,
            base: main_base(self.program),
            closure: None,
        })
    }

    /// Llama a una función del programa, que ya terminó. `name` es cómo se llama. El parámetro que no recibe nada vale NULO.
    pub fn call(
        &mut self,
        name: TextId,
        callee: Value,
        arguments: &[Value],
    ) -> Result<Value, RuntimeError> {
        let stopped = |message, kind| RuntimeError {
            message,
            place: None,
            kind,
        };
        let mut arguments: Vec<_> = arguments.iter().copied().map(Packed::from).collect();
        let (function, closure) = match callee {
            Value::Function(function) => (function as usize, None),
            Value::Closure(own) => (self.heap.closure(own).function as usize, Some(own)),
            // Una variable con el nombre de la función puede tener una de biblioteca.
            Value::Library(function) => {
                arguments.resize(library_arity(function).2, Packed::NULL);
                return self
                    .call_library(native_at(function), &arguments, None)
                    .map_err(|message| stopped(message, std::mem::take(&mut self.testing.kind)));
            }
            _ => {
                let message = explain_not_callable(self.name(name));

                return Err(stopped(message, ErrorKind::Error));
            }
        };
        let source = self.functions[function].source;
        let base = main_base(self.program) + WINDOW + source.far_slots as usize;

        if self.stack.len() < base + WINDOW {
            self.stack.resize(base + WINDOW, Packed::UNSET);
        }
        arguments.resize(usize::from(source.parameters), Packed::NULL);
        self.stack[base..base + arguments.len()].copy_from_slice(&arguments);
        self.run_from(Position {
            function,
            next: 0,
            base,
            closure,
        })
    }

    /// Ejecuta desde una instrucción hasta que termina la llamada que la contiene. Con ventanas, hasta que no quede nada que
    /// atender.
    fn run_from(&mut self, start: Position) -> Result<Value, RuntimeError> {
        let functions = std::mem::take(&mut self.functions);
        let mut stack = std::mem::take(&mut self.stack);
        let result = self.run_turns(&functions, &mut stack, start);

        // De un programa que se detuvo no se sabe más. Si falló, sus funciones terminaron.
        if let Err(error) = &result
            && !matches!(error.kind, ErrorKind::Exhausted(_) | ErrorKind::Cancelled)
        {
            self.follow_unwinding(None);
        }
        self.functions = functions;
        self.stack = stack;
        self.frames.clear();
        self.guards.clear();
        self.schedule = Schedule::default();
        result
    }

    fn run_turns(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &mut Vec<Packed>,
        start: Position,
    ) -> Result<Value, RuntimeError> {
        let mut turn = Turn::Main;
        let mut position = start;

        self.main_value = None;
        self.schedule.start();
        loop {
            let next = match self.execute(functions, stack, position) {
                Ok(value) => match turn {
                    // Sin ventanas no hay nada más que hacer.
                    Turn::Main if self.gui.is_none() => return Ok(value.value()),
                    Turn::Main => {
                        self.main_value = Some(value.value());
                        if self.waits_for_events() {
                            self.finish_activity(functions, stack)?;
                        }
                        None
                    }
                    Turn::Event { reserves } => {
                        if reserves {
                            self.release_turn();
                        }
                        self.finish_activity(functions, stack)?;
                        None
                    }
                    Turn::Question(question) => {
                        self.decide(functions, stack, question, value.value())?
                    }
                },
                Err(failure) => {
                    let paused = match self.take_pause() {
                        Some(pause) => self.pause(stack, failure.at, turn, pause),
                        None => {
                            position = self.recover(functions, stack, *failure)?;
                            continue;
                        }
                    };

                    paused
                        .map_err(|message| RuntimeError {
                            message,
                            place: self.place_of(functions, failure.at),
                            kind: ErrorKind::Error,
                        })?
                        .map(|question| self.ask(stack, question))
                }
            };
            let next = match next {
                Some(next) => next,
                None => self.next_turn(functions, stack, self.main_value.is_some())?,
            };

            match next {
                Next::Run(next, place) => (turn, position) = (next, place),
                Next::Nothing => return Ok(self.main_value.take().unwrap_or(Value::Null)),
            }
        }
    }

    /// Por qué quedó a medias la función que se acaba de detener. Nada, si fue por un error.
    fn take_pause(&mut self) -> Option<Pause> {
        self.gui.as_mut()?.pause.take()
    }

    fn explain_stop(&mut self) -> RuntimeError {
        RuntimeError {
            message: TOO_MUCH_TIME.to_owned(),
            place: None,
            kind: ErrorKind::Exhausted(Limit::Time),
        }
    }

    /// Conserva un valor hasta el final.
    pub fn keep(&mut self, value: Value) {
        self.kept.push(value);
    }

    /// Los puntos por los que se pasó.
    pub fn coverage(&self) -> Vec<PointCount> {
        (0..)
            .zip(&self.counts)
            .filter(|(_, counts)| **counts != [0; 2])
            .map(|(point, &[count, unmet])| PointCount {
                point: PointId(point),
                count,
                unmet,
            })
            .collect()
    }

    /// Los valores del programa, para mostrarlos.
    pub fn values(&mut self) -> Values<'_> {
        Values {
            heap: &mut self.heap,
            program: self.program,
        }
    }

    #[allow(
        clippy::too_many_lines,
        reason = "es un caso por instrucción; separarlos haría más lenta la ejecución"
    )]
    fn execute(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &mut Vec<Packed>,
        start: Position,
    ) -> Result<Packed, Box<Failure>> {
        let main_base = main_base(self.program);
        let Position {
            function: mut current,
            mut next,
            mut base,
            mut closure,
        } = start;
        let mut code = functions[current].source.code.as_slice();
        let mut constants = &*functions[current].constants;
        let mut registers = window(stack, base);

        // El valor de un operando.
        macro_rules! get {
            ($operand:expr) => {{
                let operand: Operand = $operand;

                if operand.is_constant() {
                    constants[operand.index()]
                } else {
                    registers[usize::from(operand.as_register().0)]
                }
            }};
        }
        macro_rules! set {
            ($register:expr, $value:expr) => {{
                let value = Packed::from($value);

                registers[usize::from($register.0)] = value;
            }};
        }
        // Dónde seguir.
        macro_rules! here {
            () => {
                Position {
                    function: current,
                    next,
                    base,
                    closure,
                }
            };
        }
        macro_rules! fail {
            ($message:expr) => {
                return Err(self.failure(functions, here!(), $message.into()))
            };
        }
        macro_rules! attempt {
            ($result:expr) => {
                match $result {
                    Ok(value) => value,
                    Err(message) => fail!(message),
                }
            };
        }
        // Antes de ocupar más memoria, por si conviene quitar lo que ya no se usa.
        macro_rules! make_room {
            () => {
                if self.heap.is_full() {
                    if !self.collect(&stack[..base + WINDOW], closure) {
                        self.testing.kind = ErrorKind::Exhausted(Limit::Memory);
                        fail!(TOO_MUCH_MEMORY);
                    }
                    registers = window(stack, base);
                }
            };
        }
        // Los dos datos de una operación, si son números.
        macro_rules! numbers {
            ($left:expr, $right:expr) => {
                (get!($left).as_number(), get!($right).as_number())
            };
        }
        // Una operación con dos números, y lo que se hace con lo demás.
        macro_rules! arithmetic {
            ($target:expr, $left:expr, $right:expr, $operation:expr) => {{
                let operation = $operation;

                if let (Some(left), Some(right)) = numbers!($left, $right) {
                    set!($target, Packed::number(operation(left, right)));
                } else {
                    let left = attempt!(to_number(&mut self.heap, get!($left).value()));
                    let right = attempt!(to_number(&mut self.heap, get!($right).value()));

                    set!($target, Packed::number(operation(left, right)));
                }
            }};
        }
        macro_rules! is_less {
            ($left:expr, $right:expr) => {
                if let (Some(left), Some(right)) = numbers!($left, $right) {
                    left < right
                } else {
                    make_room!();
                    let (left, right) = (get!($left).value(), get!($right).value());

                    attempt!(compare(&mut self.heap, left, right)) == Some(Ordering::Less)
                }
            };
        }
        macro_rules! is_at_most {
            ($left:expr, $right:expr) => {
                if let (Some(left), Some(right)) = numbers!($left, $right) {
                    left <= right
                } else {
                    make_room!();
                    let (left, right) = (get!($left).value(), get!($right).value());

                    matches!(
                        attempt!(compare(&mut self.heap, left, right)),
                        Some(Ordering::Less | Ordering::Equal)
                    )
                }
            };
        }
        macro_rules! are_equal {
            ($left:expr, $right:expr) => {{
                let (left, right) = (get!($left), get!($right));

                if let (Some(left), Some(right)) = (left.as_number(), right.as_number()) {
                    left == right
                } else if left == right {
                    true
                } else if right == Packed::NULL && left.is_pointer() {
                    false
                } else {
                    is_equal(&mut self.heap, left.value(), right.value())
                }
            }};
        }
        macro_rules! jump_if {
            ($condition:expr, $to:expr) => {
                if $condition {
                    next = $to.0 as usize;
                }
            };
        }
        // La variable de un ciclo, si es un puntero.
        macro_rules! loop_pointer {
            ($variable:expr) => {
                self.heap
                    .memory
                    .view(registers[usize::from($variable.0)].value())
            };
        }
        // Avanza la variable de un ciclo.
        macro_rules! step_up {
            ($variable:expr, $step:expr) => {
                if let (Some(variable), Some(step)) = numbers!(Operand::register($variable), $step)
                {
                    set!($variable, Packed::number(variable + step));
                } else if let Some(count) = get!($step).as_number()
                    && let Some(value) = self
                        .heap
                        .memory
                        .quick_advance(registers[usize::from($variable.0)], count)
                {
                    set!($variable, value);
                } else {
                    make_room!();
                    let step = get!($step);
                    let value = if let Some(pointer) = loop_pointer!($variable) {
                        attempt!(self.advance(&pointer, step, false))
                    } else {
                        let variable = registers[usize::from($variable.0)].value();

                        attempt!(add(&mut self.heap, variable, step.value()))
                    };

                    set!($variable, value);
                }
            };
        }
        // Retrocede la variable de un ciclo.
        macro_rules! step_down {
            ($variable:expr, $step:expr) => {
                if let (Some(variable), Some(step)) = numbers!(Operand::register($variable), $step)
                {
                    set!($variable, Packed::number(variable - step));
                } else if let Some(count) = get!($step).as_number()
                    && let Some(value) = self
                        .heap
                        .memory
                        .quick_advance(registers[usize::from($variable.0)], -count)
                {
                    set!($variable, value);
                } else if let Some(pointer) = loop_pointer!($variable) {
                    make_room!();
                    let value = attempt!(self.advance(&pointer, get!($step), true));

                    set!($variable, value);
                } else {
                    let variable = registers[usize::from($variable.0)].value();
                    let variable = attempt!(to_number(&mut self.heap, variable));
                    let step = attempt!(to_number(&mut self.heap, get!($step).value()));

                    set!($variable, Packed::number(variable - step));
                }
            };
        }
        // Empieza una llamada a una función con los argumentos en unos registros seguidos.
        macro_rules! call {
            ($target:expr, $function:expr, $closure:expr, $first:expr) => {{
                let first: usize = $first;
                let function = &functions[$function];

                if self.frames.len() >= MAXIMUM_CALLS {
                    fail!(TOO_MANY_CALLS);
                }
                self.frames.push(Frame {
                    position: here!(),
                    target: $target,
                });

                let arguments = base + first;
                let far = function.source.far_slots as usize;

                current = $function;
                base = arguments + far;
                closure = $closure;
                next = 0;
                code = function.source.code.as_slice();
                constants = &*function.constants;
                if stack.len() < base + WINDOW {
                    stack.resize((base + WINDOW) * 2, Packed::UNSET);
                }
                if far > 0 {
                    let count = usize::from(function.source.parameters);

                    stack.copy_within(arguments..arguments + count, base);
                }
                registers = window(stack, base);
            }};
        }

        // La línea que se ejecuta.
        macro_rules! current_line {
            () => {
                functions[current]
                    .source
                    .place_of(next - 1)
                    .map(|place| Line {
                        file: place.file,
                        line: place.start_line,
                    })
            };
        }
        // `line` es la de la llamada, si se conoce. Si no, vale la de la instrucción.
        macro_rules! call_library {
            ($target:expr, $function:expr, $first:expr, $count:expr, $line:expr) => {{
                let index = $function;
                let function = native_at(index);

                if let Some(value) = function.answer(&mut self.heap, row(registers, $first, $count))
                {
                    set!($target, value);
                } else {
                    make_room!();

                    let line =
                        $line.or_else(|| is_memory(index).then(|| current_line!()).flatten());
                    let arguments = row(registers, $first, $count);
                    let value = attempt!(self.call_library(function, arguments, line));

                    self.place_callback(functions, here!());

                    set!($target, value);
                }
            }};
        }

        loop {
            let instruction = code[next];

            next += 1;
            match instruction {
                Instruction::Copy { target, source } => set!(target, get!(source)),
                Instruction::LoadConstant { target, constant } => {
                    set!(target, constants[constant.0 as usize]);
                }
                Instruction::LoadFar { target, slot } => {
                    let value =
                        stack[far_index(base, functions[current].source.far_slots as usize, slot)];

                    registers = window(stack, base);
                    set!(target, value);
                }
                Instruction::StoreFar { slot, source } => {
                    let value = get!(source);

                    stack[far_index(base, functions[current].source.far_slots as usize, slot)] =
                        value;
                    registers = window(stack, base);
                }
                Instruction::LoadOuter { target, slot, name } => {
                    let value = stack[outer_index(main_base, slot)];

                    if value == Packed::UNSET {
                        fail!(self.explain_unset(name));
                    }
                    registers = window(stack, base);
                    set!(target, value);
                }

                Instruction::StoreOuter { slot, source, name } => {
                    let value = get!(source);
                    let index = outer_index(main_base, slot);

                    if stack[index] == Packed::UNSET {
                        fail!(self.explain_unset(name));
                    }
                    stack[index] = value;
                    registers = window(stack, base);
                }

                Instruction::NewCell { cell } => {
                    make_room!();
                    set!(cell, Value::Cell(self.heap.add_cell(Value::Unset)));
                }
                Instruction::BoxCell { cell } => {
                    make_room!();
                    let value = registers[usize::from(cell.0)].value();

                    set!(cell, Value::Cell(self.heap.add_cell(value)));
                }
                Instruction::RenewCell { cell } => {
                    make_room!();
                    let known = attempt!(as_cell(registers[usize::from(cell.0)]));
                    let value = self.heap.cell(known);

                    set!(cell, Value::Cell(self.heap.add_cell(value)));
                }
                Instruction::LoadCell { target, cell, name } => {
                    let cell = attempt!(as_cell(registers[usize::from(cell.0)]));
                    let value = self.heap.cell(cell);

                    if value == Value::Unset {
                        fail!(self.explain_unset(name));
                    }
                    set!(target, value);
                }
                Instruction::StoreCell { cell, source } => {
                    let cell = attempt!(as_cell(registers[usize::from(cell.0)]));

                    self.heap.set_cell(cell, get!(source).value());
                }
                Instruction::LoadCaptured {
                    target,
                    capture,
                    name,
                } => {
                    let Some(own) = closure else { fail!(DAMAGED) };
                    let cell = self.heap.closure(own).cells[usize::from(capture.0)];
                    let value = self.heap.cell(cell);

                    if value == Value::Unset {
                        fail!(self.explain_unset(name));
                    }
                    set!(target, value);
                }
                Instruction::StoreCaptured {
                    capture,
                    source,
                    name,
                } => {
                    let Some(own) = closure else { fail!(DAMAGED) };
                    let cell = self.heap.closure(own).cells[usize::from(capture.0)];

                    if self.heap.cell(cell) == Value::Unset {
                        fail!(self.explain_unset(name));
                    }
                    self.heap.set_cell(cell, get!(source).value());
                }
                Instruction::NewClosure { target, function } => {
                    make_room!();

                    let mut cells = Vec::new();

                    for capture in &functions[function.0 as usize].source.captures {
                        let cell = match capture {
                            Capture::Register(register) => {
                                as_cell(registers[usize::from(register.0)])
                            }
                            Capture::Far(slot) => {
                                let value = stack[far_index(
                                    base,
                                    functions[current].source.far_slots as usize,
                                    *slot,
                                )];

                                registers = window(stack, base);
                                as_cell(value)
                            }
                            Capture::Captured(id) => closure
                                .map(|own| self.heap.closure(own).cells[usize::from(id.0)])
                                .ok_or(DAMAGED),
                        };

                        cells.push(attempt!(cell));
                    }
                    set!(
                        target,
                        Value::Closure(self.heap.add_closure(function.0, cells.into()))
                    );
                }

                Instruction::Add {
                    target,
                    left,
                    right,
                } => {
                    let (left, right) = (get!(left), get!(right));

                    if let (Some(left), Some(right)) = (left.as_number(), right.as_number()) {
                        set!(target, Packed::number(left + right));
                    } else if let Some(count) = right.as_number()
                        && let Some(value) = self.heap.memory.quick_advance(left, count)
                    {
                        set!(target, value);
                    } else {
                        make_room!();
                        set!(target, attempt!(self.add(left.value(), right.value())));
                    }
                }
                Instruction::Subtract {
                    target,
                    left,
                    right,
                } => {
                    let (left, right) = (get!(left), get!(right));

                    if let (Some(left), Some(right)) = (left.as_number(), right.as_number()) {
                        set!(target, Packed::number(left - right));
                    } else if let Some(count) = right.as_number()
                        && let Some(value) = self.heap.memory.quick_advance(left, -count)
                    {
                        set!(target, value);
                    } else if let Some(count) = self.heap.memory.quick_distance(left, right) {
                        set!(target, Packed::number(count));
                    } else {
                        make_room!();
                        set!(target, attempt!(self.subtract(left, right)));
                    }
                }
                Instruction::Multiply {
                    target,
                    left,
                    right,
                } => arithmetic!(target, left, right, |left, right| left * right),
                Instruction::Divide {
                    target,
                    left,
                    right,
                } => arithmetic!(target, left, right, |left, right| left / right),
                Instruction::Modulo {
                    target,
                    left,
                    right,
                } => arithmetic!(target, left, right, modulo),
                Instruction::Power {
                    target,
                    left,
                    right,
                } => arithmetic!(target, left, right, power),
                Instruction::Negate { target, source } => {
                    let number = attempt!(to_number(&mut self.heap, get!(source).value()));

                    set!(target, Value::Number(-number));
                }
                Instruction::ToNumber { target, source } => {
                    let number = attempt!(to_number(&mut self.heap, get!(source).value()));

                    set!(target, Value::Number(number));
                }
                Instruction::Not { target, source } => {
                    set!(
                        target,
                        Packed::boolean(!is_true(&self.heap, get!(source).value()))
                    );
                }
                Instruction::Equal {
                    target,
                    left,
                    right,
                } => set!(target, Packed::boolean(are_equal!(left, right))),
                Instruction::NotEqual {
                    target,
                    left,
                    right,
                } => set!(target, Packed::boolean(!are_equal!(left, right))),
                Instruction::Less {
                    target,
                    left,
                    right,
                } => set!(target, Packed::boolean(is_less!(left, right))),
                Instruction::LessOrEqual {
                    target,
                    left,
                    right,
                } => set!(target, Packed::boolean(is_at_most!(left, right))),

                Instruction::Jump { to } => next = to.0 as usize,
                Instruction::JumpIfTrue { condition, to } => {
                    jump_if!(is_true(&self.heap, get!(condition).value()), to);
                }
                Instruction::JumpIfFalse { condition, to } => {
                    jump_if!(!is_true(&self.heap, get!(condition).value()), to);
                }
                Instruction::JumpIfEqual { left, right, to } => {
                    jump_if!(are_equal!(left, right), to);
                }
                Instruction::JumpIfNotEqual { left, right, to } => {
                    jump_if!(!are_equal!(left, right), to);
                }
                Instruction::JumpIfLess { left, right, to } => {
                    jump_if!(is_less!(left, right), to);
                }
                Instruction::JumpIfNotLess { left, right, to } => {
                    jump_if!(!is_less!(left, right), to);
                }
                Instruction::JumpIfLessOrEqual { left, right, to } => {
                    jump_if!(is_at_most!(left, right), to);
                }
                Instruction::JumpIfNotLessOrEqual { left, right, to } => {
                    jump_if!(!is_at_most!(left, right), to);
                }

                Instruction::CheckStep { step } => {
                    let step = get!(step).value();

                    if !matches!(step, Value::Number(number) if number > 0.0) {
                        fail!(explain_step(step));
                    }
                }
                Instruction::StepUp { variable, step } => step_up!(variable, step),
                Instruction::StepDown { variable, step } => step_down!(variable, step),
                Instruction::LoopUp {
                    variable,
                    step,
                    limit,
                    to,
                } => {
                    step_up!(variable, step);
                    jump_if!(is_at_most!(Operand::register(variable), limit), to);
                }
                Instruction::LoopDown {
                    variable,
                    step,
                    limit,
                    to,
                } => {
                    step_down!(variable, step);
                    jump_if!(is_at_most!(limit, Operand::register(variable)), to);
                }

                Instruction::NewArray {
                    target,
                    first,
                    count,
                } => {
                    make_room!();
                    let items = row(registers, first, count).to_vec();

                    set!(target, Value::Array(self.heap.add_array(items)));
                }
                Instruction::Extend {
                    array,
                    first,
                    count,
                } => {
                    let Some(array) = registers[usize::from(array.0)].as_array() else {
                        fail!(DAMAGED)
                    };

                    self.heap.extend_array(array, row(registers, first, count));
                }
                Instruction::ReadItem {
                    target,
                    array,
                    index,
                    name,
                } => {
                    let (array, index) = (get!(array), get!(index));

                    if let (Some(items), Some(number)) = (array.as_array(), index.as_number())
                        && let Array::Dense(items) = self.heap.array(items)
                        && let Some(&item) = items.get(whole(number))
                    {
                        set!(target, item.or_null());
                    } else if array.is_pointer()
                        && let Some(number) = index.as_number()
                        && let Some(value) = self.heap.memory.quick_element(array, number)
                    {
                        set!(target, value);
                    } else {
                        make_room!();
                        let name = Name::Text(self.name(name));

                        set!(
                            target,
                            attempt!(self.read_item(array.value(), index.value(), name))
                        );
                    }
                }
                Instruction::WriteItem {
                    array,
                    index,
                    value,
                    name,
                } => {
                    let (array, index, value) = (get!(array), get!(index), get!(value));

                    if let (Some(items), Some(number)) = (array.as_array(), index.as_number())
                        && !value.is_pointer()
                        && let Array::Dense(items) = self.heap.array_mut(items)
                        && let Some(item) = items.get_mut(whole(number))
                    {
                        *item = value;
                    } else if let (Some(items), Some(number)) =
                        (array.as_array(), index.as_number())
                        && !value.is_pointer()
                        && self.heap.append_item(items, whole(number), value)
                    {
                        // Un arreglo que se llena por orden.
                    } else if array.is_pointer()
                        && let Some(number) = index.as_number()
                        && self.heap.memory.quick_element_store(array, number, value)
                    {
                        // Ya está guardado.
                    } else {
                        // Un arreglo que crece también ocupa cada vez más.
                        make_room!();
                        let name = Name::Text(self.name(name));

                        attempt!(self.write_item(array.value(), index.value(), value, name));
                    }
                }
                Instruction::ReadCell {
                    target,
                    array,
                    first,
                    count,
                    name,
                } => {
                    make_room!();
                    let array = get!(array);
                    let indexes = row(registers, first, count);
                    let value = attempt!(self.read_cell(array, indexes, name));

                    set!(target, value);
                }
                Instruction::WriteCell {
                    array,
                    first,
                    count,
                    value,
                    name,
                } => {
                    make_room!();
                    let (array, value) = (get!(array), get!(value));
                    let indexes = row(registers, first, count);

                    attempt!(self.write_cell(array, indexes, value, name));
                }

                Instruction::Call {
                    target,
                    function,
                    first,
                } => call!(target, function.0 as usize, None, usize::from(first.0)),
                Instruction::CheckCallable {
                    callee,
                    count,
                    name,
                } => attempt!(self.check_callable(get!(callee).value(), count, name)),
                Instruction::CallValue {
                    target,
                    callee,
                    first,
                    count,
                } => match get!(callee).value() {
                    Value::Function(function) => {
                        call!(target, function as usize, None, usize::from(first.0));
                    }
                    Value::Closure(own) => {
                        let function = self.heap.closure(own).function as usize;

                        call!(target, function, Some(own), usize::from(first.0));
                    }
                    Value::Library(function) => {
                        if library_problem(function, count).is_some() {
                            fail!(DAMAGED);
                        }
                        call_library!(target, function, first, count, None);
                    }
                    _ => fail!(DAMAGED),
                },
                Instruction::CallLibrary {
                    target,
                    function,
                    first,
                    count,
                } => {
                    let function = self.library[usize::from(function.0)];

                    call_library!(target, function, first, count, None);
                }
                Instruction::CallLibraryFrom {
                    target,
                    function,
                    first,
                    count,
                    note: id,
                } => {
                    let function = self.library[usize::from(function.0)];
                    let line = note(self.program, id).line;

                    call_library!(target, function, first, count, Some(line));
                }
                Instruction::CallMethod {
                    target,
                    method,
                    first,
                    count,
                    note: id,
                } => {
                    let object = registers[usize::from(first.0)];
                    let function =
                        if let Some(function) = self.heap.memory.quick_method(object, method) {
                            function as usize
                        } else {
                            make_room!();
                            let note = note(self.program, id);
                            let name = Name::Text(note.name);
                            let object = object.value();
                            let function = attempt!(self.heap.find_method(object, method, name));

                            attempt!(self.check_method(function, count));

                            let received =
                                attempt!(self.heap.memory.receive(object, name, Some(note.line)));

                            set!(first, received);
                            function as usize
                        };

                    // `este` es el primero.
                    if functions[function].source.parameters != count.0 {
                        attempt!(self.check_method(
                            u32::try_from(function).expect("cabe en un número"),
                            count
                        ));
                    }
                    call!(target, function, None, usize::from(first.0));
                }
                Instruction::Return { value } => {
                    let value = get!(value);
                    let Some(frame) = self.frames.pop() else {
                        // Con ventanas, la respuesta a un evento puede terminar antes.
                        if current == MAIN {
                            self.main_end = Some(here!());
                        }
                        return Ok(value);
                    };

                    Position {
                        function: current,
                        next,
                        base,
                        closure,
                    } = frame.position;
                    code = functions[current].source.code.as_slice();
                    constants = &*functions[current].constants;
                    registers = window(stack, base);
                    set!(frame.target, value);
                }

                Instruction::ReadPointer {
                    target,
                    pointer,
                    note,
                } => {
                    let pointer = get!(pointer);

                    if let Some(value) = self.heap.memory.quick_element(pointer, 0.0) {
                        set!(target, value);
                    } else {
                        make_room!();
                        set!(target, attempt!(self.read_pointer(pointer.value(), note)));
                    }
                }
                Instruction::WritePointer {
                    pointer,
                    value,
                    note,
                } => {
                    let (pointer, value) = (get!(pointer), get!(value));

                    if !self.heap.memory.quick_element_store(pointer, 0.0, value) {
                        make_room!();
                        attempt!(self.write_pointer(pointer.value(), value, note));
                    }
                }
                Instruction::ReadField {
                    target,
                    object,
                    field,
                    note: id,
                } => {
                    let object = get!(object);

                    if let Some(value) = self.heap.memory.quick_field(object, field) {
                        set!(target, value);
                    } else {
                        make_room!();
                        let name = Name::Text(note(self.program, id).name);

                        set!(
                            target,
                            attempt!(self.heap.read_field(object.value(), field, name))
                        );
                    }
                }
                Instruction::WriteField {
                    object,
                    field,
                    value,
                    note: id,
                } => {
                    let (object, value) = (get!(object), get!(value));

                    if !self.heap.memory.quick_field_store(object, field, value) {
                        make_room!();
                        let name = Name::Text(note(self.program, id).name);

                        attempt!(self.heap.write_field(object.value(), field, value, name));
                    }
                }
                Instruction::ReadItemField {
                    target,
                    array,
                    index,
                    field,
                    note: id,
                } => {
                    let (array, index) = (get!(array), get!(index));

                    if let Some(number) = index.as_number()
                        && let Some(value) =
                            self.heap.memory.quick_element_field(array, number, field)
                    {
                        set!(target, value);
                    } else {
                        make_room!();
                        let note = note(self.program, id);
                        let element = attempt!(self.point_to_item(
                            array.value(),
                            index,
                            Name::Text(note.name)
                        ));

                        set!(
                            target,
                            attempt!(self.heap.read_field(element, field, Name::Text(note.label)))
                        );
                    }
                }

                Instruction::PointToItem {
                    target,
                    array,
                    index,
                    ..
                } if let Some(number) = get!(index).as_number()
                    && let Some(value) = self.heap.memory.quick_point(get!(array), number) =>
                {
                    set!(target, value);
                }
                Instruction::AddressOfItem {
                    target,
                    array,
                    index,
                    ..
                } if let Some(number) = get!(index).as_number()
                    && let Some(value) = self.heap.memory.quick_advance(get!(array), number) =>
                {
                    set!(target, value);
                }

                Instruction::OpenOwners { owners } => {
                    let function = functions[current].source;

                    Self::clear_variables(
                        stack,
                        base,
                        function.far_slots as usize,
                        &function.owners[owners.0 as usize],
                    );
                    registers = window(stack, base);
                }
                Instruction::CloseOwners { owners } => {
                    let function = functions[current].source;

                    attempt!(self.close_owners(
                        stack,
                        base,
                        function.far_slots as usize,
                        &function.owners[owners.0 as usize],
                    ));
                    registers = window(stack, base);
                }
                Instruction::AbandonOwners { owners } => {
                    let function = functions[current].source;

                    self.abandon_owners(
                        stack,
                        base,
                        function.far_slots as usize,
                        &function.owners[owners.0 as usize],
                    );
                    registers = window(stack, base);
                }
                Instruction::ClearSlots { first, last } => {
                    let start =
                        far_index(base, functions[current].source.far_slots as usize, first);
                    let end = start + (last.0 - first.0) as usize;

                    stack[start..end].fill(Packed::UNSET);
                    registers = window(stack, base);
                }
                Instruction::SettleSlots { first, last } => {
                    let start =
                        far_index(base, functions[current].source.far_slots as usize, first);
                    let end = start + (last.0 - first.0) as usize;

                    attempt!(self.settle(&mut stack[start..end]));
                    registers = window(stack, base);
                }

                Instruction::Write { first, count } => {
                    // Puede guardar lo que escribe.
                    make_room!();
                    attempt!(self.write(row(registers, first, count)));
                }
                Instruction::WriteItems { array } => {
                    make_room!();
                    let Some(array) = registers[usize::from(array.0)].as_array() else {
                        fail!(DAMAGED)
                    };
                    let items: Vec<_> = self.heap.array(array).iter().collect();

                    attempt!(self.write(&items));
                }
                Instruction::Read { target } => {
                    make_room!();
                    if let Some(line) = attempt!(self.next_line()) {
                        set!(target, self.read_value(line));
                    } else {
                        if let Some(gui) = &mut self.gui {
                            gui.pause = Some(Pause::Line);
                        }
                        fail!("");
                    }
                }
                Instruction::CallGuarded {
                    target,
                    callee,
                    arguments,
                    to,
                } => {
                    make_room!();
                    if self.guards.len() >= MAXIMUM_GUARDS {
                        fail!(TOO_MANY_CALLS);
                    }

                    let (callee, arguments) =
                        attempt!(self.check_guarded(get!(callee).value(), get!(arguments).value()));
                    let resume = Position {
                        next: to.0 as usize,
                        ..here!()
                    };
                    let items: Vec<_> = self
                        .heap
                        .array(arguments)
                        .iter()
                        .map(Packed::or_null)
                        .collect();

                    self.guard(functions, stack, resume, target);
                    match callee {
                        Callee::Own(function, own) => {
                            // Los argumentos van después del resultado.
                            let first = usize::from(target.0) + 1;
                            let start = base + first;

                            if stack.len() < start + WINDOW {
                                stack.resize((start + WINDOW) * 2, Packed::UNSET);
                            }
                            stack[start..start + items.len()].copy_from_slice(&items);
                            call!(target, function, own, first);
                        }
                        Callee::Library(index) => {
                            registers = window(stack, base);

                            let line = is_memory(index)
                                .then(|| self.place_of(functions, here!()))
                                .flatten()
                                .map(|place| Line {
                                    file: place.file,
                                    line: place.start_line,
                                });

                            set!(
                                target,
                                attempt!(self.call_library(native_at(index), &items, line))
                            );
                        }
                    }
                }
                Instruction::RejectSuccess { callee, result } => {
                    let (callee, result) = (get!(callee).value(), get!(result).value());

                    let message = self.explain_success(callee, result);

                    fail!(message);
                }
                Instruction::Attend {} => {
                    if self.must_attend() {
                        fail!("");
                    }
                }
                Instruction::CheckStop {} => {
                    if self.stop.is_set() {
                        self.testing.kind = ErrorKind::Exhausted(Limit::Time);
                        fail!(TOO_MUCH_TIME);
                    }
                }
                Instruction::CountPoint { point } => self.counts[point.0 as usize][0] += 1,
                Instruction::CountCondition { condition, point } => {
                    let is_met = is_true(&self.heap, get!(condition).value());

                    self.counts[point.0 as usize][usize::from(!is_met)] += 1;
                }

                Instruction::Step { step } => {
                    let result = self.follow(functions, stack, here!(), step);

                    attempt!(result);
                    registers = window(stack, base);
                }
                Instruction::Enter {} => self.follow_enter(current),
                Instruction::Leave {} => self.follow_leave(),
                Instruction::ClearVariables { scope } => {
                    let function = functions[current].source;

                    Self::clear_variables(
                        stack,
                        base,
                        function.far_slots as usize,
                        &function.scopes()[scope.0 as usize].variables,
                    );
                    registers = window(stack, base);
                }

                // Lo demás es de la memoria.
                other => {
                    make_room!();
                    attempt!(self.memory_step(
                        other,
                        &mut Call {
                            registers: &mut *registers,
                            constants,
                        }
                    ));
                }
            }
        }
    }

    /// Un error en la instrucción anterior a una posición.
    #[cold]
    fn failure(&mut self, functions: &[Loaded<'_>], at: Position, message: String) -> Box<Failure> {
        Box::new(Failure {
            error: RuntimeError {
                message,
                place: self.place_of(functions, at),
                kind: std::mem::take(&mut self.testing.kind),
            },
            at,
        })
    }

    /// El lugar de la instrucción anterior a una posición. Lo que ocurre al empezar una función es de quien la llamó.
    #[cold]
    fn place_of(&self, functions: &[Loaded<'_>], at: Position) -> Option<Place> {
        let callers = self.frames.iter().rev().map(|frame| frame.position);

        std::iter::once(at).chain(callers).find_map(|position| {
            functions[position.function]
                .source
                .place_of(position.next - 1)
        })
    }

    /// Quita del almacén lo que no alcanza ningún registro ni ninguna llamada. Dice si el programa puede seguir.
    fn collect(&mut self, stack: &[Packed], closure: Option<ClosureRef>) -> bool {
        let mut pending = self.heap.start_collection();
        let closures = self
            .frames
            .iter()
            .map(|frame| frame.position.closure)
            .chain([closure])
            .flatten()
            .map(Value::Closure);

        let windows = self.gui.iter().flat_map(|gui| &gui.callbacks).copied();
        let paused = self.schedule.values();
        let used = self
            .kept
            .iter()
            .copied()
            .chain(windows)
            .chain(paused)
            .chain(self.main_value)
            .chain(self.testing.output.iter().copied().map(Value::Text))
            .chain(stack.iter().map(|value| value.value()));

        for value in closures.chain(used) {
            self.heap.mark(value, &mut pending);
        }
        self.heap.finish_collection(pending) <= MAXIMUM_MEMORY
    }

    fn name(&self, name: TextId) -> &'a str {
        let program: &'a Program = self.program;

        &program.texts[name.0 as usize]
    }

    fn show(&mut self, value: Value) -> String {
        let program = self.program;

        value_text(&mut self.heap, program, value)
    }

    #[cold]
    fn explain_unset(&self, name: TextId) -> String {
        format!(
            "La variable «{}» se usó antes de asignarle un valor.",
            self.name(name)
        )
    }

    // ---- Funciones

    /// Si lo que tiene una variable es una función que admite esa cantidad de argumentos.
    fn check_callable(&self, callee: Value, count: Count, label: TextId) -> Result<(), String> {
        let label = self.name(label);
        let own = |id: u32| {
            let expected = usize::from(self.program.functions[id as usize].parameters);
            let received = usize::from(count.0);
            let name = function_name(self.program, id);

            (expected != received).then(|| {
                (
                    name,
                    explain_argument_count(name, expected, expected, received, HERE),
                )
            })
        };
        let problem = match callee {
            Value::Function(id) => own(id),
            Value::Closure(closure) => own(self.heap.closure(closure).function),
            Value::Library(id) => {
                library_problem(id, count).map(|problem| (native_at(id).name, problem))
            }
            _ => {
                return Err(explain_not_callable(label));
            }
        };
        let Some((name, problem)) = problem else {
            return Ok(());
        };

        Err(if name == label {
            problem
        } else {
            format!("«{label}» contiene «{name}». {problem}")
        })
    }

    /// Que un método admita esa cantidad de argumentos, contando la estructura con la que se le llama.
    #[cold]
    fn check_method(&self, function: u32, count: Count) -> Result<(), String> {
        let expected = usize::from(self.program.functions[function as usize].parameters);
        let received = usize::from(count.0);

        if expected == received {
            return Ok(());
        }
        Err(explain_argument_count(
            function_name(self.program, function),
            expected - 1,
            expected - 1,
            received - 1,
            HERE,
        ))
    }

    /// Si se acaba de conectar una función con un evento, apunta dónde, por si después falla.
    fn place_callback(&mut self, functions: &[Loaded<'_>], at: Position) {
        if let Some(gui) = &mut self.gui
            && gui.places.len() < gui.callbacks.len()
        {
            // La función es el último argumento, que se prepara justo antes de la llamada.
            let argument = at.next.checked_sub(2);

            gui.places
                .push(argument.and_then(|index| functions[at.function].source.place_of(index)));
        }
    }

    /// Llama a una función de biblioteca, que no usa registros.
    fn call_library(
        &mut self,
        function: &Native,
        arguments: &[Packed],
        line: Option<Line>,
    ) -> Result<Value, String> {
        let program = self.program;

        function.call(
            &mut Context {
                function: function.name,
                heap: &mut self.heap,
                program,
                outside: &mut self.outside,
                testing: &mut self.testing,
                line,
                gui: self.gui.as_mut(),
            },
            arguments,
        )
    }

    // ---- Consola

    fn write(&mut self, values: &[Packed]) -> Result<(), String> {
        if self.testing.records() {
            self.record(values)?;
            if self.testing.is_test {
                return Ok(());
            }
        }

        let mut line = String::new();

        for (index, &value) in values.iter().enumerate() {
            if index > 0 {
                line.push(' ');
            }
            push_text(&mut self.heap, self.program, value.value(), &mut line);
        }
        self.console
            .write_line(&line)
            .map_err(|error| explain_console(&error))
    }

    /// Guarda lo que se escribe, para `ObtenerSalida`.
    fn record(&mut self, values: &[Packed]) -> Result<(), String> {
        let mut line = TextBuilder::default();

        for (index, &value) in values.iter().enumerate() {
            if index > 0 {
                line.push_str(" ");
            }
            if let Value::Text(text) = value.value() {
                let units = self.heap.units(text);

                line.push_units(units, 0..units.len());
            } else {
                line.push_str(&self.show(value.value()));
            }
        }

        let line = line.finish();

        self.testing.record(&line, &mut self.heap)?;
        if self.testing.echoes
            && let Some(follower) = &mut self.follower
        {
            let mut text = String::new();

            line.push_to(&mut text);
            follower.tell(TraceEvent::Output(text));
        }
        Ok(())
    }

    /// Lo que se escribió, con su clase: un número, un valor lógico o una cadena.
    fn read_value(&mut self, line: Units) -> Value {
        let mut text = String::new();

        line.push_to(&mut text);

        let word = text.trim_matches(is_space);

        match word {
            "VERDAD" => Value::Boolean(true),
            "FALSO" => Value::Boolean(false),
            "" => Value::Text(self.heap.add_text(line)),
            _ => match read_number(word) {
                Some(number) => Value::Number(number),
                None => Value::Text(self.heap.add_text(line)),
            },
        }
    }
}

/// Dónde empiezan los registros del programa principal. Las casillas lejanas de una llamada van justo antes.
fn main_base(program: &Program) -> usize {
    program.functions[0].far_slots as usize
}

/// Dónde está en la pila una casilla lejana de una llamada.
const fn far_index(base: usize, far_slots: usize, slot: Slot) -> usize {
    base - far_slots + slot.0 as usize
}

/// Dónde está en la pila una variable del programa principal.
const fn outer_index(main_base: usize, slot: Slot) -> usize {
    let slot = slot.0 as usize;

    if slot < WINDOW {
        main_base + slot
    } else {
        slot - WINDOW
    }
}

fn as_cell(value: Packed) -> Result<CellRef, &'static str> {
    match value.value() {
        Value::Cell(cell) => Ok(cell),
        _ => Err(DAMAGED),
    }
}

/// Un número como posición. Uno que no es entero da una que no existe.
#[inline]
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "se comprueba que sea el mismo número"
)]
fn whole(number: f64) -> usize {
    let index = number as u32;

    if f64::from(index) == number {
        index as usize
    } else {
        usize::MAX
    }
}

/// El resto de una división. Con dos enteros es mucho más rápido calcularlo con ellos.
#[inline]
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::float_cmp,
    reason = "se comprueba que sean los mismos números"
)]
fn modulo(left: f64, right: f64) -> f64 {
    let (dividend, divisor) = (left as u32, right as u32);

    if f64::from(dividend) != left || f64::from(divisor) != right || divisor == 0 {
        left % right
    } else if dividend < divisor {
        // También conserva el signo de un cero.
        left
    } else if divisor.is_power_of_two() {
        // Preguntar si un número es par es lo más común, y así no hace falta dividir.
        f64::from(dividend & (divisor - 1))
    } else {
        f64::from(dividend % divisor)
    }
}

fn explain_not_callable(name: &str) -> String {
    format!("«{name}» no es una función, así que no se puede llamar.")
}

fn explain_step(step: Value) -> String {
    let problem = match step {
        Value::Number(number) if number.is_nan() => "no fue un número".to_owned(),
        Value::Number(number) => format!("valió {}", number_text(number)),
        Value::Text(_) => "fue una cadena".to_owned(),
        Value::Boolean(_) => "fue un valor lógico".to_owned(),
        Value::Null | Value::Unset => "fue nulo".to_owned(),
        Value::Array(_) => "fue un arreglo".to_owned(),
        Value::Function(_)
        | Value::Library(_)
        | Value::Closure(_)
        | Value::Cell(_)
        | Value::Pointer(_)
        | Value::Tracked(_)
        | Value::Type(_) => "no fue un número".to_owned(),
    };

    format!("El paso del ciclo «para» debe ser un número mayor que cero; en esta vuelta {problem}.")
}

fn explain_console(error: &io::Error) -> String {
    format!("No se pudo usar la consola: {error}.")
}
