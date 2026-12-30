//! Las expresiones: cada una deja su valor en un registro, o ya estaba en uno.
//!
//! `scratch` es un registro que se puede usar mientras se calcula, porque nadie lo lee hasta el final. Pasarlo de una
//! expresión a la que lleva dentro evita gastar un registro por nivel.
//!
//! Un bloque de memoria con propiedad no se copia: si un valor puede ser uno, importa para qué se calcula. Ver `Purpose`.

use bytecode::{Constant, Count, FunctionId, Instruction, Label, Operand, Register};

use super::{Generated, Generator};
use crate::ast::{BinaryOperator, Expression, ExpressionKind};
use crate::location::Location;
use crate::semantics::symbols::SymbolId;
use crate::text::decode;

/// Cuántos valores seguidos se calculan sin guardarlos aparte.
const BATCH: usize = 16;

/// Los registros seguidos donde están unos valores.
#[derive(Clone, Copy)]
pub(super) struct Row {
    pub first: Register,
    pub count: Count,
}

/// El primer dato de una operación.
#[derive(Clone, Copy)]
pub(super) enum First<'a> {
    Value(&'a Expression),
    /// Lo que tiene los índices de una posición.
    Holder(&'a Expression),
}

/// Para qué se calcula un valor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Purpose {
    /// Para usarlo. Si lo da una llamada y nadie más lo guarda, termina con la instrucción.
    Use,
    /// Para guardarlo en una variable.
    Variable,
    /// Para guardarlo en una posición, o en un campo, de lo que tiene la variable cuyo nombre está en un lugar. Nada, si no
    /// es de una sola.
    Place(Option<Location>),
    /// Para guardarlo en un arreglo.
    Element,
    /// Para pasarlo a una función del programa.
    Parameter,
    /// Para devolverlo.
    Result,
    /// Para llegar con él a una estructura, y no por lo que vale: va antes del punto de un método.
    Structure,
}

impl Purpose {
    /// Unos valores, todos para lo mismo.
    pub fn of(self, values: &[Expression]) -> Vec<(&Expression, Self)> {
        values.iter().map(|value| (value, self)).collect()
    }
}

impl Generator<'_> {
    /// El valor de una expresión. Una variable o una constante no suelen necesitar ninguna instrucción.
    pub(super) fn operand(
        &mut self,
        value: &Expression,
        scratch: Option<Register>,
    ) -> Generated<Operand> {
        Ok(match &value.kind {
            ExpressionKind::Group(inside) => self.operand(inside, scratch)?,
            ExpressionKind::Number { value, .. } => self.constant_operand(Constant::Number(*value)),
            ExpressionKind::Boolean(value) => self.constant_operand(Constant::Boolean(*value)),
            ExpressionKind::Null => self.constant_operand(Constant::Null),
            ExpressionKind::Text(literal) => {
                let text = self.text(&decode(literal));

                self.constant_operand(Constant::Text(text))
            }
            ExpressionKind::Variable(name) => {
                let source = self.name(value.location, scratch)?;

                // Una que ya no tiene su bloque no se puede usar, tampoco para compararla.
                if self.owners.is_transferred(self.symbol_at(value.location)) {
                    let name = self.text(name);

                    self.emit(Instruction::CheckOwner { source, name });
                }
                source
            }
            _ => {
                let target = scratch.unwrap_or_else(|| self.temporary());

                self.into(value, target, true)?;
                Operand::register(target)
            }
        })
    }

    /// Un valor que se guarda en alguna parte.
    pub(super) fn stored(
        &mut self,
        value: &Expression,
        purpose: Purpose,
        scratch: Option<Register>,
    ) -> Generated<Operand> {
        if purpose == Purpose::Structure {
            return self.structure(value, scratch);
        }
        if purpose == Purpose::Use || !self.owners.may_own(value) {
            return self.operand(value, scratch);
        }

        let target = scratch.unwrap_or_else(|| self.temporary());

        self.stored_into(value, purpose, target, true)?;
        Ok(Operand::register(target))
    }

    /// Lo mismo, en un registro. Ver `into`.
    pub(super) fn stored_into(
        &mut self,
        value: &Expression,
        purpose: Purpose,
        target: Register,
        is_scratch: bool,
    ) -> Generated<()> {
        if purpose == Purpose::Structure {
            let source = self.structure(value, is_scratch.then_some(target))?;

            self.copy(target, source);
            return Ok(());
        }
        if purpose == Purpose::Use || !self.owners.may_own(value) {
            return self.into(value, target, is_scratch);
        }
        if purpose == Purpose::Element {
            self.into(value, target, is_scratch)?;
            self.emit(Instruction::CheckElement {
                source: Operand::register(target),
            });
            return Ok(());
        }

        let level = self.level();
        let scratch = is_scratch.then_some(target);

        match &value.kind {
            // Lo que da una llamada no tiene dueño todavía: lo será quien lo guarda.
            ExpressionKind::Call { .. } | ExpressionKind::MethodCall { .. } => {
                self.call(value, target, scratch)?;
            }
            ExpressionKind::Group(inside) => {
                self.stored_into(inside, purpose, target, is_scratch)?;
            }
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                // Con `o` puede quedar cualquiera de los dos; con `y`, un bloque sólo si es el segundo.
                let first = if *operator == BinaryOperator::Or {
                    purpose
                } else {
                    Purpose::Use
                };

                self.logical(*operator, (left, first), (right, purpose), target, scratch)?;
            }
            _ => self.copy_owner(value, purpose, target, scratch)?,
        }

        self.release(level);
        Ok(())
    }

    /// Lo que hay en una variable, en un campo o en una posición, que puede ser el dueño de un bloque o un préstamo.
    fn copy_owner(
        &mut self,
        value: &Expression,
        purpose: Purpose,
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let source = self.pointer(value, scratch)?;
        let written = value.to_string();

        if purpose == Purpose::Result && self.is_local(value) {
            let note = self.note(&written, "", Some(value.location));

            self.emit(Instruction::HandOver {
                target,
                source,
                note,
            });
            return Ok(());
        }

        let name = self.text(&written);
        let instruction = match purpose {
            Purpose::Parameter => Instruction::CopyToParameter {
                target,
                source,
                name,
            },
            Purpose::Place(holder) => {
                let holder = match holder {
                    Some(place) => self.name(place, None)?,
                    None => self.constant_operand(Constant::Null),
                };

                Instruction::CopyToPlace {
                    target,
                    source,
                    holder,
                    name,
                }
            }
            _ => Instruction::CopyToVariable {
                target,
                source,
                name,
            },
        };

        self.emit(instruction);
        Ok(())
    }

    /// Si es una variable de la función en curso, que termina al retornar.
    fn is_local(&mut self, value: &Expression) -> bool {
        matches!(value.kind, ExpressionKind::Variable(_))
            && self.is_own(self.symbol_at(value.location))
    }

    /// Deja el valor de una expresión en un registro. `is_scratch`: si se puede escribir en él antes de terminar. No,
    /// si es el de una variable, que la expresión puede usar.
    pub(super) fn into(
        &mut self,
        value: &Expression,
        target: Register,
        is_scratch: bool,
    ) -> Generated<()> {
        let level = self.level();
        let scratch = is_scratch.then_some(target);

        match &value.kind {
            ExpressionKind::Group(inside) => self.into(inside, target, is_scratch)?,
            ExpressionKind::Number { .. }
            | ExpressionKind::Boolean(_)
            | ExpressionKind::Null
            | ExpressionKind::Text(_)
            | ExpressionKind::Variable(_) => {
                let source = self.operand(value, scratch)?;

                self.copy(target, source);
            }
            ExpressionKind::Array(elements) => {
                self.array(elements, Purpose::Element, target, scratch)?;
            }
            ExpressionKind::Index { .. } => self.read_position(value, target, scratch)?,
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => {
                if indexes.is_empty() {
                    self.read_field(object, field, target, scratch)?;
                } else {
                    self.read_position(value, target, scratch)?;
                }
            }
            ExpressionKind::Dereference(pointer) => {
                self.read_pointer(pointer, value, target, scratch)?;
            }
            ExpressionKind::Call { .. } | ExpressionKind::MethodCall { .. } => {
                self.call(value, target, scratch)?;
                if self.owners.may_own(value) {
                    self.keep(target);
                }
            }
            ExpressionKind::Not(operand) => {
                let source = self.operand(operand, scratch)?;

                self.emit(Instruction::Not { target, source });
            }
            ExpressionKind::Sign {
                is_negative,
                operand,
            } => self.sign(*is_negative, operand, target, scratch)?,
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } if operator.is_logical() => {
                let [left, right] = [left, right].map(|side| (&**side, Purpose::Use));

                self.logical(*operator, left, right, target, scratch)?;
            }
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                let (left, right) = self.both(First::Value(left), right, scratch)?;

                self.emit(operation(*operator, target, left, right));
            }
        }

        self.release(level);
        Ok(())
    }

    pub(super) fn copy(&mut self, target: Register, source: Operand) {
        if source != Operand::register(target) {
            self.emit(Instruction::Copy { target, source });
        }
    }

    /// Lo que nombra el nombre que está en un lugar.
    pub(super) fn name(
        &mut self,
        place: Location,
        scratch: Option<Register>,
    ) -> Generated<Operand> {
        let id = self.symbol_at(place);

        if let Some(kind) = self.type_of(id) {
            return Ok(self.constant_operand(Constant::Type(kind)));
        }
        if self.is_assert_error(id) {
            let function = self.assert_error.expect("el programa la usa");

            return Ok(self.constant_operand(Constant::Function(function)));
        }
        if let Some(function) = self.library_function(id)? {
            return Ok(self.constant_operand(Constant::Library(function)));
        }

        Ok(match self.direct_function(id) {
            Some(function) => self.constant_operand(Constant::Function(function)),
            None => self.read_variable(id, scratch),
        })
    }

    /// La función que nombra un símbolo, si siempre es la misma y no usa variables de otra.
    pub(super) fn direct_function(&self, id: SymbolId) -> Option<FunctionId> {
        self.names
            .symbol(id)
            .is_only_function()
            .then(|| self.functions.get(&id).copied())
            .flatten()
            .filter(|function| !self.closures.contains(function))
    }

    fn sign(
        &mut self,
        is_negative: bool,
        operand: &Expression,
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        // `-3` es una constante.
        if let ExpressionKind::Number { value, .. } = operand.without_groups().kind {
            let number = if is_negative { -value } else { value };
            let source = self.constant_operand(Constant::Number(number));

            self.copy(target, source);
            return Ok(());
        }

        let source = self.operand(operand, scratch)?;

        self.emit(if is_negative {
            Instruction::Negate { target, source }
        } else {
            Instruction::ToNumber { target, source }
        });
        Ok(())
    }

    /// `y` y `o` dan uno de sus lados. El segundo sólo se calcula si el primero no decide.
    fn logical(
        &mut self,
        operator: BinaryOperator,
        left: (&Expression, Purpose),
        right: (&Expression, Purpose),
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let result = scratch.unwrap_or_else(|| self.temporary());
        let condition = Operand::register(result);
        let end = self.label();

        self.stored_into(left.0, left.1, result, true)?;
        self.emit(if operator == BinaryOperator::And {
            Instruction::JumpIfFalse { condition, to: end }
        } else {
            Instruction::JumpIfTrue { condition, to: end }
        });
        self.stored_into(right.0, right.1, result, true)?;
        self.place_label(end);
        self.copy(target, condition);
        Ok(())
    }

    /// Dos datos, de izquierda a derecha.
    pub(super) fn both(
        &mut self,
        first: First<'_>,
        second: &Expression,
        scratch: Option<Register>,
    ) -> Generated<(Operand, Operand)> {
        let level = self.level();
        let first = match first {
            First::Value(value) => self.operand(value, scratch)?,
            First::Holder(place) => self.holder(place, scratch)?,
        };
        let (held, scratch) = self.hold(first, level, scratch);
        let second = self.operand(second, scratch)?;

        Ok((self.recall(held), second))
    }

    /// Salta a una etiqueta si una condición se cumple, o si no se cumple. Si no salta, sigue.
    pub(super) fn jump_if(
        &mut self,
        condition: &Expression,
        when: bool,
        to: Label,
    ) -> Generated<()> {
        let level = self.level();

        match &condition.kind {
            ExpressionKind::Group(inside) => self.jump_if(inside, when, to)?,
            ExpressionKind::Not(inside) => self.jump_if(inside, !when, to)?,
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } if operator.is_logical() => {
                // Con `y` basta que falle un lado, y con `o`, que se cumpla uno.
                let decides = *operator == BinaryOperator::Or;

                if when == decides {
                    self.jump_if(left, when, to)?;
                    self.jump_if(right, when, to)?;
                } else {
                    let skip = self.label();

                    self.jump_if(left, decides, skip)?;
                    self.jump_if(right, when, to)?;
                    self.place_label(skip);
                }
            }
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } if operator.is_comparison() => {
                let (left, right) = self.both(First::Value(left), right, None)?;

                self.emit(comparison_jump(*operator, left, right, when, to));
            }
            _ => {
                let condition = self.operand(condition, None)?;

                self.emit(if when {
                    Instruction::JumpIfTrue { condition, to }
                } else {
                    Instruction::JumpIfFalse { condition, to }
                });
            }
        }

        self.release(level);
        Ok(())
    }

    // ---- Arreglos

    pub(super) fn array(
        &mut self,
        elements: &[Expression],
        purpose: Purpose,
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let level = self.level();
        let mut batches = elements.chunks(BATCH).map(|batch| purpose.of(batch));
        let Row { first, count } = self.row(&batches.next().unwrap_or_default(), scratch)?;

        if elements.len() <= BATCH {
            self.emit(Instruction::NewArray {
                target,
                first,
                count,
            });
            return Ok(());
        }

        // Los demás elementos pueden usar la variable donde se guardará: se llena en otro registro.
        self.release_registers(level);

        let array = scratch.unwrap_or_else(|| self.temporary());

        self.emit(Instruction::NewArray {
            target: array,
            first,
            count,
        });
        let (held, scratch) = self.hold(Operand::register(array), level, scratch);

        for batch in batches {
            let level = self.level();
            let Row { first, count } = self.row(&batch, scratch)?;
            let array = self.recall(held).as_register();

            self.emit(Instruction::Extend {
                array,
                first,
                count,
            });
            self.release(level);
        }

        let source = self.recall(held);

        self.copy(target, source);
        Ok(())
    }

    /// Calcula unos valores en registros seguidos. Con pocos registros libres, los guarda aparte y los junta al final.
    pub(super) fn row(
        &mut self,
        values: &[(&Expression, Purpose)],
        scratch: Option<Register>,
    ) -> Generated<Row> {
        let count = Count(u8::try_from(values.len()).expect("ya se comprobó cuántos son"));

        if values.len() <= BATCH && !self.is_deep() {
            let first = self.next_register();

            for &(value, purpose) in values {
                let register = self.temporary();

                self.stored_into(value, purpose, register, true)?;
            }
            return Ok(Row { first, count });
        }

        let level = self.level();
        let scratch = scratch.unwrap_or_else(|| self.temporary());
        let mut held = Vec::with_capacity(values.len());

        for &(value, purpose) in values {
            let source = self.stored(value, purpose, Some(scratch))?;

            held.push(self.set_aside(source));
        }
        self.release_registers(level);

        let first = self.next_register();

        for held in held {
            self.recall(held);
        }
        Ok(Row { first, count })
    }
}

fn operation(
    operator: BinaryOperator,
    target: Register,
    left: Operand,
    right: Operand,
) -> Instruction {
    macro_rules! emit {
        ($name:ident, $left:expr, $right:expr) => {
            Instruction::$name {
                target,
                left: $left,
                right: $right,
            }
        };
    }

    match operator {
        BinaryOperator::Add => emit!(Add, left, right),
        BinaryOperator::Subtract => emit!(Subtract, left, right),
        BinaryOperator::Multiply => emit!(Multiply, left, right),
        BinaryOperator::Divide => emit!(Divide, left, right),
        BinaryOperator::Modulo => emit!(Modulo, left, right),
        BinaryOperator::Power => emit!(Power, left, right),
        BinaryOperator::Equal => emit!(Equal, left, right),
        BinaryOperator::NotEqual => emit!(NotEqual, left, right),
        BinaryOperator::LessThan => emit!(Less, left, right),
        BinaryOperator::LessOrEqual => emit!(LessOrEqual, left, right),
        // `a > b` es lo mismo que `b < a`.
        BinaryOperator::GreaterThan => emit!(Less, right, left),
        BinaryOperator::GreaterOrEqual => emit!(LessOrEqual, right, left),
        BinaryOperator::And | BinaryOperator::Or => {
            unreachable!("no son operaciones con dos valores")
        }
    }
}

/// El salto que hace una comparación. Con algo que no es un número, no ser menor no es lo mismo que ser mayor o igual.
pub(super) fn comparison_jump(
    operator: BinaryOperator,
    left: Operand,
    right: Operand,
    when: bool,
    to: Label,
) -> Instruction {
    let (left, right) = match operator {
        BinaryOperator::GreaterThan | BinaryOperator::GreaterOrEqual => (right, left),
        _ => (left, right),
    };

    match (operator, when) {
        (BinaryOperator::Equal, true) | (BinaryOperator::NotEqual, false) => {
            Instruction::JumpIfEqual { left, right, to }
        }
        (BinaryOperator::Equal | BinaryOperator::NotEqual, _) => {
            Instruction::JumpIfNotEqual { left, right, to }
        }
        (BinaryOperator::LessThan | BinaryOperator::GreaterThan, true) => {
            Instruction::JumpIfLess { left, right, to }
        }
        (BinaryOperator::LessThan | BinaryOperator::GreaterThan, false) => {
            Instruction::JumpIfNotLess { left, right, to }
        }
        (_, true) => Instruction::JumpIfLessOrEqual { left, right, to },
        (_, false) => Instruction::JumpIfNotLessOrEqual { left, right, to },
    }
}
