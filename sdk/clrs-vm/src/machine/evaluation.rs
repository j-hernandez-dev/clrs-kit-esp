//! Calcular una expresión con el programa detenido: la condición de un punto de interrupción, o lo que escribe uno de registro.
//!
//! Las operaciones son las mismas que hace el programa, con los mismos errores. Ninguna cambia nada.

use std::cmp::Ordering;

use bytecode::{Count, Expression, Operator, Segment};
use catalogo::is_pure;

use super::following::Bindings;
use super::{Machine, library_problem, modulo};
use crate::convert::{compare, is_equal, is_true, to_number};
use crate::library::{find_function_index, is_memory, native_at};
use crate::memory::Name;
use crate::power::power;
use crate::show::push_text;
use crate::value::{Packed, Value};

const NOT_ALLOWED: &str = "La expresión contiene una construcción no admitida.";

impl Machine<'_> {
    /// Si se cumple una condición.
    pub(super) fn is_met(
        &mut self,
        condition: &Expression,
        bindings: &Bindings,
    ) -> Result<bool, String> {
        let value = self.evaluate(condition, bindings)?;

        Ok(is_true(&self.heap, value))
    }

    /// Lo que escribe un punto de registro.
    pub(super) fn render(&mut self, segments: &[Segment], bindings: &Bindings) -> String {
        let mut text = String::new();

        for segment in segments {
            match segment {
                Segment::Text(fixed) => text.push_str(fixed),
                Segment::Value(expression) => match self.evaluate(expression, bindings) {
                    Ok(value) => push_text(&mut self.heap, self.program, value, &mut text),
                    Err(problem) => {
                        text.push_str("<error: ");
                        text.push_str(&problem);
                        text.push('>');
                    }
                },
            }
        }
        text
    }

    fn evaluate(&mut self, expression: &Expression, bindings: &Bindings) -> Result<Value, String> {
        Ok(match expression {
            Expression::Number(number) => Value::Number(*number),
            Expression::Text(text) => self.heap.text_value(text),
            Expression::Boolean(value) => Value::Boolean(*value),
            Expression::Null => Value::Null,
            Expression::Array(elements) => {
                let items = self.evaluate_all(elements, bindings)?;

                Value::Array(self.heap.add_array(items))
            }
            Expression::Variable(name) => self.binding(name, bindings)?,
            Expression::Item { name, indexes } => {
                let array = self.binding(name, bindings)?;
                let indexes = self.evaluate_all(indexes, bindings)?;

                self.read_cell_of(array.into(), &indexes, name)?.value()
            }
            Expression::Dereference {
                pointer,
                name,
                label,
            } if self.program.uses_memory => {
                let pointer = self.evaluate(pointer, bindings)?;

                self.read_behind(pointer, name, label)?
            }
            Expression::Field {
                object,
                name,
                field,
                indexes,
            } if self.program.uses_memory => {
                let owner = self.evaluate_owner(object, bindings)?;
                let member = self.heap.memory.member_named(field);
                let value = self.heap.read_field(owner, member, Name::Text(name))?;

                if indexes.is_empty() {
                    value
                } else {
                    let indexes = self.evaluate_all(indexes, bindings)?;

                    self.read_cell_of(value.into(), &indexes, &format!("{name}.{field}"))?
                        .value()
                }
            }
            Expression::Dereference { .. } | Expression::Field { .. } => {
                return Err(NOT_ALLOWED.to_owned());
            }
            Expression::Not(operand) => Value::Boolean(!self.is_met(operand, bindings)?),
            Expression::Sign {
                is_negative,
                operand,
            } => {
                let value = self.evaluate(operand, bindings)?;
                let number = to_number(&mut self.heap, value)?;

                Value::Number(if *is_negative { -number } else { number })
            }
            Expression::And(left, right) => {
                let left = self.evaluate(left, bindings)?;

                if is_true(&self.heap, left) {
                    self.evaluate(right, bindings)?
                } else {
                    left
                }
            }
            Expression::Or(left, right) => {
                let left = self.evaluate(left, bindings)?;

                if is_true(&self.heap, left) {
                    left
                } else {
                    self.evaluate(right, bindings)?
                }
            }
            Expression::Operation {
                operator,
                left,
                right,
            } => {
                let left = self.evaluate(left, bindings)?;
                let right = self.evaluate(right, bindings)?;

                self.operate(*operator, left, right)?
            }
            Expression::Call {
                function,
                arguments,
            } => {
                let arguments = self.evaluate_all(arguments, bindings)?;

                self.call_pure(function, &arguments)?
            }
        })
    }

    fn evaluate_all(
        &mut self,
        expressions: &[Expression],
        bindings: &Bindings,
    ) -> Result<Vec<Packed>, String> {
        expressions
            .iter()
            .map(|expression| self.evaluate(expression, bindings).map(Packed::from))
            .collect()
    }

    fn binding(&self, name: &str, bindings: &Bindings) -> Result<Value, String> {
        bindings
            .get(&self.program.texts, name)
            .ok_or_else(|| format!("El identificador «{name}» no está disponible en este ámbito."))
    }

    /// Lo que va antes del punto. Un elemento de un bloque no es un valor, sino un puntero a él.
    fn evaluate_owner(
        &mut self,
        object: &Expression,
        bindings: &Bindings,
    ) -> Result<Value, String> {
        let (array, indexes, name) = match object {
            Expression::Dereference {
                pointer,
                name,
                label,
            } => {
                let pointer = self.evaluate(pointer, bindings)?;

                return self.point_behind(pointer, name, label);
            }
            Expression::Item { name, indexes } => {
                (self.binding(name, bindings)?, indexes, name.clone())
            }
            Expression::Field {
                object,
                name,
                field,
                indexes,
            } if !indexes.is_empty() => {
                let whole = Expression::Field {
                    object: object.clone(),
                    name: name.clone(),
                    field: field.clone(),
                    indexes: Vec::new(),
                };

                (
                    self.evaluate(&whole, bindings)?,
                    indexes,
                    format!("{name}.{field}"),
                )
            }
            _ => return self.evaluate(object, bindings),
        };
        let indexes = self.evaluate_all(indexes, bindings)?;
        let (value, index, row) = self.read_row(array.into(), &indexes, &name)?;

        self.point_to_item(value, index, row)
    }

    fn operate(&mut self, operator: Operator, left: Value, right: Value) -> Result<Value, String> {
        let is_ordered = |machine: &mut Self, accepted: &[Ordering]| {
            compare(&mut machine.heap, left, right)
                .map(|order| Value::Boolean(order.is_some_and(|order| accepted.contains(&order))))
        };

        Ok(match operator {
            Operator::Add => self.add(left, right)?,
            Operator::Subtract => self.subtract(left.into(), right.into())?,
            Operator::Multiply | Operator::Divide | Operator::Modulo | Operator::Power => {
                let left = to_number(&mut self.heap, left)?;
                let right = to_number(&mut self.heap, right)?;

                Value::Number(match operator {
                    Operator::Multiply => left * right,
                    Operator::Divide => left / right,
                    Operator::Modulo => modulo(left, right),
                    _ => power(left, right),
                })
            }
            Operator::Equal => Value::Boolean(is_equal(&mut self.heap, left, right)),
            Operator::NotEqual => Value::Boolean(!is_equal(&mut self.heap, left, right)),
            Operator::Less => is_ordered(self, &[Ordering::Less])?,
            Operator::LessOrEqual => is_ordered(self, &[Ordering::Less, Ordering::Equal])?,
            Operator::Greater => is_ordered(self, &[Ordering::Greater])?,
            Operator::GreaterOrEqual => is_ordered(self, &[Ordering::Greater, Ordering::Equal])?,
        })
    }

    /// Llama a una función de biblioteca, la use o no el programa. Sólo a una que no cambie nada, y a las de la memoria si
    /// el programa tiene una.
    fn call_pure(&mut self, name: &str, arguments: &[Packed]) -> Result<Value, String> {
        let index = find_function_index(name)
            .filter(|&index| is_pure(name) && (self.program.uses_memory || !is_memory(index)))
            .ok_or_else(|| {
                format!("La función «{name}» no está disponible en expresiones de depuración.")
            })?;
        let count = Count(u8::try_from(arguments.len()).unwrap_or(u8::MAX));

        match library_problem(index, count) {
            Some(problem) => Err(problem),
            None => self.call_library(native_at(index), arguments, None),
        }
    }
}
