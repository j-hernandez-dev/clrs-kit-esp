//! El ciclo que ejecuta las instrucciones.

use std::cmp::Ordering;
use std::io;
use std::path::PathBuf;

use bytecode::{
    Capture, Constant, Count, Function, Instruction, Operand, Program, Register, Slot, TextId,
};
use catalogo::values::{
    explain_argument_count, explain_index_kind, explain_not_indexable, explain_number_index,
    is_index,
};
use catalogo::{find_function, is_space, number_text, read_number};

use crate::array::Array;
use crate::console::Console;
use crate::convert::{add, compare, is_equal, is_true, to_number};
use crate::error::RuntimeError;
use crate::heap::Heap;
use crate::library::{Context, Native, Outside, TOO_LONG, find_used, native_at};
use crate::power::power;
use crate::show::{push_text, value_text};
use crate::value::{CellRef, ClosureRef, Packed, Value};

/// Cuántos registros ve una llamada.
const WINDOW: usize = 256;

/// Cuántas llamadas puede haber a medias.
const MAXIMUM_CALLS: usize = 100_000;

/// Cuánta memoria puede usar un programa.
const MAXIMUM_MEMORY: usize = 4 << 30;

type Registers = [Packed; WINDOW];

/// Una función preparada para ejecutarse: sus constantes ya son valores.
struct Loaded<'a> {
    source: &'a Function,
    constants: Box<[Packed]>,
}

/// Una llamada que espera a que termine otra.
struct Frame {
    function: usize,
    /// La siguiente instrucción.
    next: usize,
    /// Su primer registro en la pila.
    base: usize,
    closure: Option<ClosureRef>,
    /// Dónde deja su resultado la llamada que espera.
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
}

impl<'a> Environment<'a> {
    /// El de un programa normal, con esa consola.
    pub const fn new(console: &'a mut dyn Console) -> Self {
        Self {
            console,
            folder: None,
            seed: None,
        }
    }
}

/// Ejecuta un programa hasta que termina.
pub fn run(program: &Program, environment: Environment<'_>) -> Result<(), RuntimeError> {
    let library = check(program).map_err(|message| RuntimeError {
        message,
        place: None,
    })?;

    let mut heap = Heap::new();
    let texts: Vec<_> = program
        .texts
        .iter()
        .map(|text| heap.text_value(text))
        .collect();
    let functions: Vec<_> = program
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
                    })
                })
                .collect(),
        })
        .collect();

    Machine {
        program,
        texts,
        heap,
        frames: Vec::new(),
        library,
        console: environment.console,
        outside: Outside::new(environment.folder, environment.seed),
    }
    .execute(&functions)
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
            } => library_problem(library[usize::from(function.0)], *count).is_none(),
            _ => true,
        });

    if has_all_arguments {
        Ok(library)
    } else {
        Err(DAMAGED.to_owned())
    }
}

/// Por qué no se puede llamar a una función de biblioteca con esa cantidad de argumentos.
fn library_problem(function: u32, count: Count) -> Option<String> {
    let name = native_at(function).name;
    let function = find_function(name).expect("está en el catálogo");
    let (minimum, maximum) = (function.minimum(), function.parameters.len());
    let received = usize::from(count.0);

    (!(minimum..=maximum).contains(&received))
        .then(|| explain_argument_count(name, minimum, maximum, received))
}

struct Machine<'a> {
    program: &'a Program,
    /// Los textos del programa: siempre están en uso.
    texts: Vec<Value>,
    heap: Heap,
    frames: Vec<Frame>,
    /// Las funciones de biblioteca que usa el programa.
    library: Vec<u32>,
    console: &'a mut dyn Console,
    outside: Outside,
}

const DAMAGED: &str = "El programa compilado está dañado. Vuelve a compilarlo.";
const TOO_MANY_CALLS: &str = "Una función se llamó a sí misma demasiadas veces. \
    Revisa si la recursión tiene un caso que la termine.";
pub(crate) const TOO_MUCH_MEMORY: &str = "El programa necesita más de 4 GB de memoria. \
    Revisa si algún ciclo guarda datos sin terminar nunca.";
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

impl Machine<'_> {
    #[allow(
        clippy::too_many_lines,
        reason = "es un caso por instrucción; separarlos haría más lenta la ejecución"
    )]
    fn execute(&mut self, functions: &[Loaded<'_>]) -> Result<(), RuntimeError> {
        // Las casillas lejanas de una llamada van justo antes de sus registros.
        let main_base = functions[0].source.far_slots as usize;
        let mut stack = vec![Packed::UNSET; main_base + WINDOW * 4];

        let mut current = 0;
        let mut code = functions[0].source.code.as_slice();
        let mut constants = &*functions[0].constants;
        let mut base = main_base;
        let mut closure: Option<ClosureRef> = None;
        let mut next = 0;
        let mut registers = window(&mut stack, base);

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
        macro_rules! fail {
            ($message:expr) => {
                return Err(RuntimeError {
                    message: $message.into(),
                    place: functions[current].source.place_of(next - 1),
                })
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
                        fail!(TOO_MUCH_MEMORY);
                    }
                    registers = window(&mut stack, base);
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
                    let left = to_number(&mut self.heap, get!($left).value());
                    let right = to_number(&mut self.heap, get!($right).value());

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

                    compare(&mut self.heap, left, right) == Some(Ordering::Less)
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
                        compare(&mut self.heap, left, right),
                        Some(Ordering::Less | Ordering::Equal)
                    )
                }
            };
        }
        macro_rules! are_equal {
            ($left:expr, $right:expr) => {
                if let (Some(left), Some(right)) = numbers!($left, $right) {
                    left == right
                } else {
                    let (left, right) = (get!($left).value(), get!($right).value());

                    is_equal(&mut self.heap, left, right)
                }
            };
        }
        macro_rules! jump_if {
            ($condition:expr, $to:expr) => {
                if $condition {
                    next = $to.0 as usize;
                }
            };
        }
        // Avanza la variable de un ciclo.
        macro_rules! step_up {
            ($variable:expr, $step:expr) => {
                if let (Some(variable), Some(step)) = numbers!(Operand::register($variable), $step)
                {
                    set!($variable, Packed::number(variable + step));
                } else {
                    make_room!();
                    let variable = registers[usize::from($variable.0)].value();
                    let step = get!($step).value();

                    match add(&mut self.heap, variable, step) {
                        Some(value) => set!($variable, value),
                        None => fail!(TOO_LONG),
                    }
                }
            };
        }
        // Empieza una llamada a una función con los argumentos en unos registros seguidos.
        macro_rules! call {
            ($target:expr, $function:expr, $closure:expr, $first:expr) => {{
                let function = &functions[$function];

                if self.frames.len() >= MAXIMUM_CALLS {
                    fail!(TOO_MANY_CALLS);
                }
                self.frames.push(Frame {
                    function: current,
                    next,
                    base,
                    closure,
                    target: $target,
                });

                let arguments = base + usize::from($first.0);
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
                registers = window(&mut stack, base);
            }};
        }

        macro_rules! call_library {
            ($target:expr, $function:expr, $first:expr, $count:expr) => {{
                let function = native_at($function);

                if let Some(value) = function.answer(&mut self.heap, row(registers, $first, $count))
                {
                    set!($target, value);
                } else {
                    make_room!();

                    let arguments = row(registers, $first, $count);
                    let value = attempt!(self.call_library(function, arguments));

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
                    let value = stack[far_index(&functions[current], base, slot)];

                    registers = window(&mut stack, base);
                    set!(target, value);
                }
                Instruction::StoreFar { slot, source } => {
                    let value = get!(source);

                    stack[far_index(&functions[current], base, slot)] = value;
                    registers = window(&mut stack, base);
                }
                Instruction::LoadOuter { target, slot, name } => {
                    let slot = slot.0 as usize;
                    let index = if slot < WINDOW {
                        main_base + slot
                    } else {
                        slot - WINDOW
                    };
                    let value = stack[index];

                    if value == Packed::UNSET {
                        fail!(self.explain_unset(name));
                    }
                    registers = window(&mut stack, base);
                    set!(target, value);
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
                Instruction::NewClosure { target, function } => {
                    make_room!();

                    let mut cells = Vec::new();

                    for capture in &functions[function.0 as usize].source.captures {
                        let cell = match capture {
                            Capture::Register(register) => {
                                as_cell(registers[usize::from(register.0)])
                            }
                            Capture::Far(slot) => {
                                let value = stack[far_index(&functions[current], base, *slot)];

                                registers = window(&mut stack, base);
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
                    if let (Some(left), Some(right)) = numbers!(left, right) {
                        set!(target, Packed::number(left + right));
                    } else {
                        make_room!();
                        set!(
                            target,
                            attempt!(self.add(get!(left).value(), get!(right).value()))
                        );
                    }
                }
                Instruction::Subtract {
                    target,
                    left,
                    right,
                } => arithmetic!(target, left, right, |left, right| left - right),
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
                    let number = to_number(&mut self.heap, get!(source).value());

                    set!(target, Value::Number(-number));
                }
                Instruction::ToNumber { target, source } => {
                    let number = to_number(&mut self.heap, get!(source).value());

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
                Instruction::StepDown { variable, step } => {
                    arithmetic!(
                        variable,
                        Operand::register(variable),
                        step,
                        |variable, step| variable - step
                    );
                }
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
                    arithmetic!(
                        variable,
                        Operand::register(variable),
                        step,
                        |variable, step| variable - step
                    );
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
                    } else {
                        set!(
                            target,
                            attempt!(self.read_item(array.value(), index.value(), &|machine| {
                                machine.name(name).to_owned()
                            }))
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
                        && let Array::Dense(items) = self.heap.array_mut(items)
                        && let Some(item) = items.get_mut(whole(number))
                    {
                        *item = value;
                    } else {
                        // Un arreglo que crece también ocupa cada vez más.
                        make_room!();
                        attempt!(self.write_item(
                            array.value(),
                            index.value(),
                            value,
                            &|machine| { machine.name(name).to_owned() }
                        ));
                    }
                }
                Instruction::ReadCell {
                    target,
                    array,
                    first,
                    count,
                    name,
                } => {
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
                } => call!(target, function.0 as usize, None, first),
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
                    Value::Function(function) => call!(target, function as usize, None, first),
                    Value::Closure(own) => {
                        let function = self.heap.closure(own).function as usize;

                        call!(target, function, Some(own), first);
                    }
                    Value::Library(function) => {
                        if library_problem(function, count).is_some() {
                            fail!(DAMAGED);
                        }
                        call_library!(target, function, first, count);
                    }
                    _ => fail!(DAMAGED),
                },
                Instruction::CallLibrary {
                    target,
                    function,
                    first,
                    count,
                } => {
                    call_library!(target, self.library[usize::from(function.0)], first, count);
                }
                Instruction::Return { value } => {
                    let value = get!(value);
                    let Some(frame) = self.frames.pop() else {
                        return Ok(());
                    };

                    current = frame.function;
                    next = frame.next;
                    base = frame.base;
                    closure = frame.closure;
                    code = functions[current].source.code.as_slice();
                    constants = &*functions[current].constants;
                    registers = window(&mut stack, base);
                    set!(frame.target, value);
                }

                Instruction::Write { first, count } => {
                    attempt!(self.write(row(registers, first, count)));
                }
                Instruction::WriteItems { array } => {
                    let Some(array) = registers[usize::from(array.0)].as_array() else {
                        fail!(DAMAGED)
                    };
                    let items: Vec<_> = self.heap.array(array).iter().collect();

                    attempt!(self.write(&items));
                }
                Instruction::Read { target } => {
                    make_room!();
                    set!(target, attempt!(self.read()));
                }
            }
        }
    }

    /// Quita del almacén lo que no alcanza ningún registro ni ninguna llamada. Dice si el programa puede seguir.
    fn collect(&mut self, stack: &[Packed], closure: Option<ClosureRef>) -> bool {
        let mut pending = self.heap.start_collection();
        let closures = self
            .frames
            .iter()
            .map(|frame| frame.closure)
            .chain([closure])
            .flatten()
            .map(Value::Closure);

        let used = self
            .texts
            .iter()
            .copied()
            .chain(stack.iter().map(|value| value.value()));

        for value in closures.chain(used) {
            self.heap.mark(value, &mut pending);
        }
        self.heap.finish_collection(pending) <= MAXIMUM_MEMORY
    }

    fn name(&self, name: TextId) -> &str {
        &self.program.texts[name.0 as usize]
    }

    fn show(&mut self, value: Value) -> String {
        let program = self.program;

        value_text(&mut self.heap, &|id| function_name(program, id), value)
    }

    #[cold]
    fn explain_unset(&self, name: TextId) -> String {
        format!(
            "La variable «{}» se usó antes de asignarle un valor.",
            self.name(name)
        )
    }

    /// `a + b`: suma números o une textos.
    #[inline(never)]
    fn add(&mut self, left: Value, right: Value) -> Result<Value, &'static str> {
        let is_scalar = |value| {
            matches!(
                value,
                Value::Number(_) | Value::Boolean(_) | Value::Null | Value::Unset
            )
        };

        if is_scalar(left) && is_scalar(right) {
            let left = to_number(&mut self.heap, left);

            return Ok(Value::Number(left + to_number(&mut self.heap, right)));
        }

        let [left, right] = [left, right].map(|value| match value {
            Value::Text(text) => text,
            value => {
                let text = self.show(value);

                self.heap.add_text(text.as_str().into())
            }
        });

        self.heap.join(left, right).map(Value::Text).ok_or(TOO_LONG)
    }

    // ---- Posiciones

    /// `nombre[índice]`. `label` es cómo se nombra lo que tiene las posiciones, si hay que explicar un error.
    #[inline(never)]
    fn read_item(
        &mut self,
        array: Value,
        index: Value,
        label: &dyn Fn(&mut Self) -> String,
    ) -> Result<Value, String> {
        match (array, index) {
            (Value::Array(items), Value::Number(number)) if is_index(number) => {
                Ok(self.heap.array(items).get(whole(number)).or_null().value())
            }
            (Value::Text(text), Value::Number(number)) if is_index(number) => {
                let unit = self.heap.units(text).at(whole(number));

                Ok(unit.map_or(Value::Null, |unit| Value::Text(self.heap.letter(unit))))
            }
            (Value::Array(_) | Value::Text(_), _) => {
                let label = label(self);

                Err(self.explain_index(&label, index))
            }
            _ => Err(explain_not_indexable(&label(self), &[array.kind()], false)),
        }
    }

    /// `nombre[índice] = valor`: sólo cambia un arreglo que ya existe.
    #[inline(never)]
    fn write_item(
        &mut self,
        array: Value,
        index: Value,
        value: Packed,
        label: &dyn Fn(&mut Self) -> String,
    ) -> Result<(), String> {
        match (array, index) {
            (Value::Array(items), Value::Number(number)) if is_index(number) => {
                self.heap.set_item(items, whole(number), value);
                Ok(())
            }
            (Value::Array(_), _) => {
                let label = label(self);

                Err(self.explain_index(&label, index))
            }
            _ => Err(explain_not_indexable(&label(self), &[array.kind()], true)),
        }
    }

    fn read_cell(
        &mut self,
        array: Packed,
        indexes: &[Packed],
        name: TextId,
    ) -> Result<Packed, String> {
        let mut value = array;

        for (depth, &index) in indexes.iter().enumerate() {
            value = if let (Some(items), Some(number)) = (value.as_array(), index.as_number())
                && let Array::Dense(items) = self.heap.array(items)
                && let Some(&item) = items.get(whole(number))
            {
                item.or_null()
            } else {
                self.read_item(value.value(), index.value(), &|machine| {
                    machine.name_row(name, &indexes[..depth])
                })?
                .into()
            };
        }
        Ok(value)
    }

    /// Cada fila debe ser ya un arreglo: tampoco se crea sola.
    fn write_cell(
        &mut self,
        array: Packed,
        indexes: &[Packed],
        value: Packed,
        name: TextId,
    ) -> Result<(), String> {
        let (last, path) = indexes.split_last().ok_or(DAMAGED)?;
        let mut row = array;

        for (depth, &index) in path.iter().enumerate() {
            row = match (row.as_array(), index.as_number()) {
                (Some(items), Some(number)) if is_index(number) => {
                    self.heap.array(items).get(whole(number))
                }
                _ => {
                    self.write_item(row.value(), index.value(), Packed::NULL, &|machine| {
                        machine.name_row(name, &indexes[..depth])
                    })?;
                    unreachable!("guardar ahí siempre falla")
                }
            };
        }
        self.write_item(row.value(), last.value(), value, &|machine| {
            machine.name_row(name, path)
        })
    }

    /// `nombre[fila]`, el arreglo al que llegan los primeros índices.
    fn name_row(&mut self, name: TextId, indexes: &[Packed]) -> String {
        let mut label = self.name(name).to_owned();

        for &index in indexes {
            label.push('[');
            label.push_str(&self.show(index.value()));
            label.push(']');
        }
        label
    }

    fn explain_index(&mut self, label: &str, index: Value) -> String {
        match index {
            Value::Number(number) => explain_number_index(label, number),
            Value::Text(text) => {
                let mut content = String::new();

                self.heap.units(text).push_to(&mut content);
                explain_index_kind(label, index.kind(), Some(&content))
            }
            _ => explain_index_kind(label, index.kind(), None),
        }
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
                    explain_argument_count(name, expected, expected, received),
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
                return Err(format!(
                    "«{label}» no es una función, así que no se puede llamar."
                ));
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

    /// Llama a una función de biblioteca, que no usa registros.
    fn call_library(&mut self, function: &Native, arguments: &[Packed]) -> Result<Value, String> {
        let program = self.program;

        function.call(
            &mut Context {
                heap: &mut self.heap,
                names: &|id| function_name(program, id),
                outside: &mut self.outside,
            },
            arguments,
        )
    }

    // ---- Consola

    fn write(&mut self, values: &[Packed]) -> Result<(), String> {
        let program = self.program;
        let mut line = String::new();

        for (index, &value) in values.iter().enumerate() {
            if index > 0 {
                line.push(' ');
            }
            push_text(
                &mut self.heap,
                &|id| function_name(program, id),
                value.value(),
                &mut line,
            );
        }
        self.console
            .write_line(&line)
            .map_err(|error| explain_console(&error))
    }

    /// Lo que se escribió, con su clase: un número, un valor lógico o una cadena.
    fn read(&mut self) -> Result<Value, String> {
        let line = self
            .console
            .read_line()
            .map_err(|error| explain_console(&error))?
            .ok_or(END_OF_INPUT)?;
        let word = line.trim_matches(is_space);

        Ok(match word {
            "VERDAD" => Value::Boolean(true),
            "FALSO" => Value::Boolean(false),
            "" => self.heap.text_value(&line),
            _ => match read_number(word) {
                Some(number) => Value::Number(number),
                None => self.heap.text_value(&line),
            },
        })
    }
}

fn function_name(program: &Program, id: u32) -> &str {
    let name = program.functions[id as usize].name;

    &program.texts[name.0 as usize]
}

/// Dónde está en la pila una casilla lejana de una llamada.
fn far_index(function: &Loaded<'_>, base: usize, slot: Slot) -> usize {
    base - function.source.far_slots as usize + slot.0 as usize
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

fn explain_step(step: Value) -> String {
    let problem = match step {
        Value::Number(number) if number.is_nan() => "no fue un número".to_owned(),
        Value::Number(number) => format!("valió {}", number_text(number)),
        Value::Text(_) => "fue una cadena".to_owned(),
        Value::Boolean(_) => "fue un valor lógico".to_owned(),
        Value::Null | Value::Unset => "fue nulo".to_owned(),
        Value::Array(_) => "fue un arreglo".to_owned(),
        Value::Function(_) | Value::Library(_) | Value::Closure(_) | Value::Cell(_) => {
            "no fue un número".to_owned()
        }
    };

    format!("El paso del ciclo «para» debe ser un número mayor que cero; en esta vuelta {problem}.")
}

fn explain_console(error: &io::Error) -> String {
    format!("No se pudo usar la consola: {error}.")
}
