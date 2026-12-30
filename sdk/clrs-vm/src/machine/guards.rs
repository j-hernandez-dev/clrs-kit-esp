//! `AfirmarError`: llamar a algo que puede fallar, y seguir si falla.
//!
//! Antes de la llamada se guarda dónde seguir. Un error quita las llamadas que quedaron a medias, termina lo que tenían sus
//! variables, que es lo que haría cada una al acabar, y libera lo que nadie llegó a guardar.

use bytecode::{Held, Register, Span};
use catalogo::testing::ASSERT_ERROR;
use catalogo::values::explain_argument_count;

use super::memory::owner_value;
use super::{Loaded, Machine, Position, WINDOW, far_index, main_base, native_at};
use crate::error::{ErrorKind, RuntimeError};
use crate::library::gui::without_code;
use crate::memory::Loose;
use crate::show::function_name;
use crate::value::{ArrayRef, ClosureRef, Packed, Value};

/// Una llamada que puede fallar.
pub(super) struct Guard {
    /// Cuántas llamadas había a medias.
    depth: usize,
    /// Dónde seguir si falla.
    resume: Position,
    /// Dónde dejar el mensaje.
    target: Register,
    /// Lo que no guardaba nadie. Es de quien espera el error.
    loose: Option<Loose>,
}

/// Un error, y la instrucción que falló.
pub(super) struct Failure {
    pub error: RuntimeError,
    pub at: Position,
}

/// Una función a la que se puede llamar con los elementos de un arreglo.
#[derive(Clone, Copy)]
pub(super) enum Callee {
    Own(usize, Option<ClosureRef>),
    Library(u32),
}

impl Machine<'_> {
    /// Comprueba lo que recibe `AfirmarError`. Si no se puede llamar, el error es de la prueba y no de la función.
    pub(super) fn check_guarded(
        &self,
        callee: Value,
        arguments: Value,
    ) -> Result<(Callee, ArrayRef), String> {
        let (target, name, minimum, maximum) = match callee {
            Value::Function(id) => self.own_callee(id, Callee::Own(id as usize, None)),
            Value::Closure(closure) => {
                let id = self.heap.closure(closure).function;

                self.own_callee(id, Callee::Own(id as usize, Some(closure)))
            }
            Value::Library(id) => {
                let (name, minimum, maximum) = super::library_arity(id);

                (Callee::Library(id), name, minimum, maximum)
            }
            _ => {
                return Err(format!(
                    "El primer argumento de {ASSERT_ERROR} es el nombre de una función, sin paréntesis: \
                     {ASSERT_ERROR}(Retirar, [100, 500]). Se recibió {}.",
                    callee.kind().describe()
                ));
            }
        };
        let Value::Array(arguments) = arguments else {
            return Err(format!(
                "El segundo argumento de {ASSERT_ERROR} es un arreglo con los argumentos de la función, \
                 o [] si no recibe ninguno: {ASSERT_ERROR}(Retirar, [100, 500])."
            ));
        };
        let received = self.heap.array(arguments).len();

        if (minimum..=maximum).contains(&received) {
            Ok((target, arguments))
        } else {
            Err(explain_argument_count(
                name,
                minimum,
                maximum,
                received,
                "en el arreglo",
            ))
        }
    }

    fn own_callee(&self, id: u32, callee: Callee) -> (Callee, &str, usize, usize) {
        let count = usize::from(self.program.functions[id as usize].parameters);

        (callee, function_name(self.program, id), count, count)
    }

    /// Prepara una llamada que puede fallar.
    pub(super) fn guard(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
        resume: Position,
        target: Register,
    ) {
        let loose = self
            .program
            .uses_memory
            .then(|| self.find_loose(functions, stack, resume));

        self.guards.push(Guard {
            depth: self.frames.len(),
            resume,
            target,
            loose,
        });
    }

    /// La función que debía fallar terminó.
    pub(super) fn explain_success(&mut self, callee: Value, result: Value) -> String {
        let program = self.program;
        let name = match callee {
            Value::Function(id) => function_name(program, id),
            Value::Closure(closure) => function_name(program, self.heap.closure(closure).function),
            Value::Library(id) => native_at(id).name,
            _ => "",
        };
        let mut message =
            format!("Se esperaba un error al llamar a «{name}», y terminó sin ninguno.");

        if !matches!(result, Value::Null | Value::Unset) {
            message.push_str("\nDevolvió ");
            message.push_str(&self.values().describe(result));
            message.push('.');
        }
        self.guards.pop();
        self.testing.kind = ErrorKind::Failed(Some(ASSERT_ERROR));
        message
    }

    /// Dónde sigue el programa después de un error, o el mismo error si nadie lo espera.
    #[cold]
    pub(super) fn recover(
        &mut self,
        functions: &[Loaded<'_>],
        stack: &mut [Packed],
        failure: Failure,
    ) -> Result<Position, RuntimeError> {
        // Una afirmación que no se cumple dentro de esa función no es el error que se espera.
        if failure.error.kind != ErrorKind::Error {
            return Err(failure.error);
        }

        let Some(guard) = self.guards.pop() else {
            return Err(failure.error);
        };

        // La primera llamada que quedó a medias es la que espera el error.
        if self.frames.len() > guard.depth {
            let open: Vec<_> = self.frames[guard.depth + 1..]
                .iter()
                .map(|frame| frame.position)
                .chain([failure.at])
                .collect();

            for position in open.into_iter().rev() {
                self.abandon(functions, stack, position);
            }
            self.frames.truncate(guard.depth);
        }
        self.follow_unwinding(Some(guard.depth));
        if let Some(before) = &guard.loose {
            let now = self.find_loose(functions, stack, guard.resume);

            self.heap.memory.end_loose(&now, before);
        }

        let message = self.heap.text_value(without_code(&failure.error.message));

        stack[guard.resume.base + usize::from(guard.target.0)] = message.into();
        Ok(guard.resume)
    }

    /// Termina lo que tiene una llamada que no va a seguir. Primero, lo de más adentro.
    fn abandon(&mut self, functions: &[Loaded<'_>], stack: &[Packed], position: Position) {
        let function = functions[position.function].source;
        let far = function.far_slots as usize;

        for span in open_spans(&function.spans, position).rev() {
            match span.held {
                Held::Owners(owners) => {
                    let owners = &function.owners[owners.0 as usize];

                    self.abandon_owners(stack, position.base, far, owners);
                }
                Held::Slots(first, last) => {
                    let start = far_index(position.base, far, first);

                    for slot in &stack[start..start + (last.0 - first.0) as usize] {
                        self.heap.memory.end_value(slot.value());
                    }
                }
            }
        }
    }

    /// Lo que no guarda nadie. `current` es por dónde va la última llamada.
    fn find_loose(&self, functions: &[Loaded<'_>], stack: &[Packed], current: Position) -> Loose {
        self.heap
            .memory
            .find_loose(|| self.held_values(functions, stack, current))
    }

    /// Lo que guardan las variables y las instrucciones sin terminar de las llamadas en marcha.
    fn held_values(
        &self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
        current: Position,
    ) -> Vec<Value> {
        let positions = self.frames.iter().map(|frame| frame.position);
        let mut values = self.values_at(
            functions,
            stack,
            positions.chain([current]).chain(self.main_end),
        );

        // Las funciones que esperan a una persona también guardan lo suyo.
        for (registers, positions) in self.schedule.calls() {
            let mut own = stack[..main_base(self.program) + WINDOW].to_vec();

            own.extend_from_slice(registers);
            values.extend(self.values_at(functions, &own, positions));
        }
        values
    }

    /// Lo que guardan unas llamadas en unos registros.
    fn values_at(
        &self,
        functions: &[Loaded<'_>],
        stack: &[Packed],
        positions: impl Iterator<Item = Position>,
    ) -> Vec<Value> {
        let mut values = Vec::new();

        for position in positions {
            let function = functions[position.function].source;
            let far = function.far_slots as usize;

            for span in open_spans(&function.spans, position) {
                match span.held {
                    Held::Owners(owners) => {
                        for variable in &function.owners[owners.0 as usize] {
                            let value = owner_value(stack, position.base, far, variable.place);

                            values.push(self.unboxed(value));
                        }
                    }
                    Held::Slots(first, last) => {
                        let start = far_index(position.base, far, first);
                        let slots = &stack[start..start + (last.0 - first.0) as usize];

                        values.extend(slots.iter().map(|slot| slot.value()));
                    }
                }
            }
        }
        values
    }
}

/// Lo que hay a medias en una llamada, de fuera hacia dentro.
fn open_spans(spans: &[Span], position: Position) -> impl DoubleEndedIterator<Item = &Span> {
    // La instrucción en marcha es la anterior a la siguiente.
    let current = position.next - 1;

    spans
        .iter()
        .filter(move |span| (span.start as usize..span.end as usize).contains(&current))
}
