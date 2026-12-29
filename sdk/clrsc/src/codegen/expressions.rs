//! Las expresiones: cada una deja su valor en un registro, o ya estaba en uno.
//!
//! `scratch` es un registro que se puede usar mientras se calcula, porque nadie lo lee hasta el final. Pasarlo de una
//! expresión a la que lleva dentro evita gastar un registro por nivel.

use bytecode::{Constant, Count, FunctionId, Instruction, Label, Operand, Register};

use super::builder::Held;
use super::{Failure, Generated, Generator, MAXIMUM_PARTS, too_large};
use crate::ast::{BinaryOperator, Expression, ExpressionKind, Name};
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
enum First<'a> {
    Value(&'a Expression),
    /// Lo que nombra el nombre que está en un lugar.
    Name(Location),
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
            ExpressionKind::Variable(_) => self.name(value.location, scratch)?,
            _ => {
                let target = scratch.unwrap_or_else(|| self.temporary());

                self.into(value, target, true)?;
                Operand::register(target)
            }
        })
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
            ExpressionKind::Array(elements) => self.array(elements, target, scratch)?,
            ExpressionKind::Index { name, indexes } => {
                self.read_position(name, indexes, target, scratch)?;
            }
            ExpressionKind::Call {
                function,
                arguments,
            } => self.call(function, arguments, target, scratch)?,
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
            ExpressionKind::Dereference(_)
            | ExpressionKind::Field { .. }
            | ExpressionKind::MethodCall { .. } => {
                return Err(Box::new(Failure::NotYet("la memoria")));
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
        left: &Expression,
        right: &Expression,
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let result = scratch.unwrap_or_else(|| self.temporary());
        let condition = Operand::register(result);
        let end = self.label();

        self.into(left, result, true)?;
        self.emit(if operator == BinaryOperator::And {
            Instruction::JumpIfFalse { condition, to: end }
        } else {
            Instruction::JumpIfTrue { condition, to: end }
        });
        self.into(right, result, true)?;
        self.place_label(end);
        self.copy(target, condition);
        Ok(())
    }

    /// Dos datos, de izquierda a derecha.
    fn both(
        &mut self,
        first: First<'_>,
        second: &Expression,
        scratch: Option<Register>,
    ) -> Generated<(Operand, Operand)> {
        let level = self.level();
        let first = match first {
            First::Value(value) => self.operand(value, scratch)?,
            First::Name(place) => self.name(place, scratch)?,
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

    fn read_position(
        &mut self,
        name: &Name,
        indexes: &[Expression],
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let label = self.text(&name.text);

        if let [index] = indexes {
            let (array, index) = self.both(First::Name(name.location), index, scratch)?;

            self.emit(Instruction::ReadItem {
                target,
                array,
                index,
                name: label,
            });
            return Ok(());
        }

        let level = self.level();
        let array = self.name(name.location, scratch)?;
        let (held, scratch) = self.hold(array, level, scratch);
        let Row { first, count } = self.indexes(name, indexes, scratch)?;
        let array = self.recall(held);

        self.emit(Instruction::ReadCell {
            target,
            array,
            first,
            count,
            name: label,
        });
        Ok(())
    }

    /// Los índices de una posición, en registros seguidos.
    pub(super) fn indexes(
        &mut self,
        name: &Name,
        indexes: &[Expression],
        scratch: Option<Register>,
    ) -> Generated<Row> {
        if indexes.len() > MAXIMUM_PARTS {
            return Err(too_large(
                name.location,
                &format!(
                    "«{}» lleva {} índices seguidos, y se admiten hasta {MAXIMUM_PARTS}.",
                    name.text,
                    indexes.len()
                ),
            ));
        }
        self.row(indexes, scratch)
    }

    pub(super) fn array(
        &mut self,
        elements: &[Expression],
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let level = self.level();
        let mut batches = elements.chunks(BATCH);
        let Row { first, count } = self.row(batches.next().unwrap_or_default(), scratch)?;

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
            let Row { first, count } = self.row(batch, scratch)?;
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
        values: &[Expression],
        scratch: Option<Register>,
    ) -> Generated<Row> {
        let count = Count(u8::try_from(values.len()).expect("ya se comprobó cuántos son"));

        if values.len() <= BATCH && !self.is_deep() {
            let first = self.next_register();

            for value in values {
                let register = self.temporary();

                self.into(value, register, true)?;
            }
            return Ok(Row { first, count });
        }

        let level = self.level();
        let scratch = scratch.unwrap_or_else(|| self.temporary());
        let mut held = Vec::with_capacity(values.len());

        for value in values {
            let source = self.operand(value, Some(scratch))?;

            held.push(self.set_aside(source));
        }
        self.release_registers(level);

        let first = self.next_register();

        for held in held {
            self.recall(held);
        }
        Ok(Row { first, count })
    }

    // ---- Llamadas

    pub(super) fn call(
        &mut self,
        function: &Name,
        arguments: &[Expression],
        target: Register,
        scratch: Option<Register>,
    ) -> Generated<()> {
        let id = self.symbol_at(function.location);

        if let Some(function) = self.direct_function(id) {
            let Row { first, .. } = self.row(arguments, scratch)?;

            self.emit(Instruction::Call {
                target,
                function,
                first,
            });
            return Ok(());
        }
        if let Some(function) = self.library_function(id)? {
            let Row { first, count } = self.row(arguments, scratch)?;

            self.emit(Instruction::CallLibrary {
                target,
                function,
                first,
                count,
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
        if arguments.len() > MAXIMUM_PARTS {
            return Err(too_large(
                function.location,
                &format!(
                    "La llamada a «{}» tiene {} argumentos, y una función admite hasta \
                     {MAXIMUM_PARTS}.",
                    function.text,
                    arguments.len()
                ),
            ));
        }

        let (held, scratch) = self.hold(callee, level, scratch);
        let Row { first, .. } = self.row(arguments, scratch)?;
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
