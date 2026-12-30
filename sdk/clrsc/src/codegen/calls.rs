//! Las llamadas a funciones del programa, a las de las bibliotecas y a métodos.

use bytecode::{Count, Instruction, Register};
use catalogo::memory::{ADDRESS, OFFSET, TRANSFER};
use catalogo::standard::{APPEND, INSERT};
use catalogo::{Library, find_function};

use super::builder::Held;
use super::expressions::{Purpose, Row};
use super::{Generated, Generator, MAXIMUM_PARTS, too_large};
use crate::ast::{Expression, ExpressionKind, Name};
use crate::location::Location;
use crate::semantics::symbols::SymbolId;

impl Generator<'_> {
    /// Llama a una función o a un método.
    pub(super) fn call(
        &mut self,
        call: &Expression,
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        self.call_only(call, target, scratch)?;
        if self.builder().attends && self.may_provoke(call) {
            self.emit(Instruction::Attend {});
        }
        Ok(())
    }

    /// Si después de una llamada hay que atender lo que ocurrió en las ventanas.
    fn may_provoke(&self, call: &Expression) -> bool {
        let Some(pace) = &self.pace else {
            return false;
        };

        match &call.kind {
            ExpressionKind::Call { function, .. } => {
                let id = self.symbol_at(function.location);
                let symbol = self.names.symbol(id);

                match symbol.library {
                    Some(Library::Gui) => true,
                    Some(_) => find_function(&symbol.name).is_some_and(|function| function.waits),
                    None => !symbol.is_only_function() || pace.follows(id),
                }
            }
            // Podría ser cualquiera de los que se llaman así.
            ExpressionKind::MethodCall { method, .. } => self
                .names
                .methods
                .iter()
                .any(|own| own.name == method.text && pace.follows(own.symbol)),
            _ => false,
        }
    }

    fn call_only(
        &mut self,
        call: &Expression,
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        match &call.kind {
            ExpressionKind::Call {
                function,
                arguments,
            } => {
                let id = self.symbol_at(function.location);

                if let Some(library) = self.names.symbol(id).library {
                    self.call_library(library, id, call.location, arguments, target, scratch)
                } else {
                    self.call_function(function, arguments, target, scratch)
                }
            }
            ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } => {
                self.check_count(method, arguments)?;

                let mut values = vec![(&**object, Purpose::Structure)];

                values.extend(Purpose::Parameter.of(arguments));

                let Row { first, count } = self.row(&values, scratch)?;
                let method = self.member(&method.text);
                let note = self.note(&object.to_string(), "", Some(call.location));

                self.emit(Instruction::CallMethod {
                    target,
                    method,
                    first,
                    count,
                    note,
                });
                Ok(())
            }
            _ => unreachable!("sólo se llama a funciones y a métodos"),
        }
    }

    /// Llama a una función de biblioteca, que sólo usa lo que recibe.
    fn call_library(
        &mut self,
        library: Library,
        id: SymbolId,
        place: Location,
        arguments: &[Expression],
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let names = self.names;
        let name = names.symbol(id).name.as_str();

        if self.is_assert_error(id) {
            let row = self.row(&Purpose::Use.of(arguments), scratch)?;

            self.call_assert_error(place, target, row);
            return Ok(());
        }

        // Las que no reciben un valor, sino un sitio.
        if library == Library::Memory {
            match name {
                ADDRESS => return self.address_of(&arguments[0], target, scratch),
                TRANSFER => return self.transfer(&arguments[0], place, target, scratch),
                OFFSET => {
                    self.offset_of(&arguments[0], target);
                    return Ok(());
                }
                _ => {}
            }
        }

        let function = self
            .library_function(id)?
            .expect("es una función de biblioteca");
        // Las que guardan un valor en un arreglo, y cuál de sus argumentos es.
        let element = match name {
            APPEND => Some(1),
            INSERT => Some(2),
            _ => None,
        };
        let values: Vec<_> = arguments
            .iter()
            .enumerate()
            .map(|(index, argument)| {
                let purpose = if element == Some(index) {
                    Purpose::Element
                } else {
                    Purpose::Use
                };

                (argument, purpose)
            })
            .collect();
        let Row { first, count } = self.row(&values, scratch)?;

        if library == Library::Testing {
            self.emit_at(
                place,
                Instruction::CallLibrary {
                    target,
                    function,
                    first,
                    count,
                },
            );
            return Ok(());
        }

        // Las de memoria necesitan saber desde dónde se las llama, para sus mensajes.
        if library == Library::Memory {
            let note = self.note("", "", Some(place));

            self.emit(Instruction::CallLibraryFrom {
                target,
                function,
                first,
                count,
                note,
            });
        } else {
            self.emit(Instruction::CallLibrary {
                target,
                function,
                first,
                count,
            });
        }
        Ok(())
    }

    /// `Desplazamiento(Estructura.campo)`.
    fn offset_of(&mut self, place: &Expression, target: Register) {
        let ExpressionKind::Field { object, field, .. } = &place.kind else {
            unreachable!("el programa no tiene errores")
        };
        let structure = self
            .type_of(self.symbol_at(object.location))
            .expect("el programa no tiene errores");
        let field = self.member(&field.text);

        self.emit(Instruction::OffsetOf {
            target,
            structure,
            field,
        });
    }

    /// Llama a una función del programa, o a la que tenga una variable.
    pub(super) fn call_function(
        &mut self,
        function: &Name,
        arguments: &[Expression],
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let id = self.symbol_at(function.location);
        let values = Purpose::Parameter.of(arguments);

        if let Some(function) = self.direct_function(id) {
            let Row { first, .. } = self.row(&values, scratch)?;

            self.emit(Instruction::Call {
                target,
                function,
                first,
            });
            return Ok(());
        }

        let level = self.level();
        let callee = self.name(function.location, scratch)?;
        let count = Count(u8::try_from(arguments.len()).unwrap_or(u8::MAX));

        // Qué función contiene una variable sólo se sabe al llamarla, antes de calcular sus argumentos.
        if !self.names.symbol(id).is_only_function() {
            let name = self.text(&function.text);

            self.emit(Instruction::CheckCallable {
                callee,
                count,
                name,
            });
        }
        self.check_count(function, arguments)?;

        let (held, scratch) = self.hold(callee, level, scratch);
        let Row { first, .. } = self.row(&values, scratch)?;
        let callee = match held {
            Held::Near(callee) => callee,
            // La función se lee antes de que la llamada use los registros que siguen a los argumentos.
            Held::Far(_) => self.recall(held),
        };

        self.emit(Instruction::CallValue {
            target,
            callee,
            first,
            count,
        });
        Ok(())
    }

    /// Que los argumentos quepan en los registros de una llamada.
    fn check_count(&self, function: &Name, arguments: &[Expression]) -> Generated<()> {
        if arguments.len() <= MAXIMUM_PARTS {
            return Ok(());
        }
        Err(too_large(
            function.location,
            &format!(
                "La llamada a «{}» tiene {} argumentos, y una función admite hasta \
                 {MAXIMUM_PARTS}.",
                function.text,
                arguments.len()
            ),
        ))
    }
}
