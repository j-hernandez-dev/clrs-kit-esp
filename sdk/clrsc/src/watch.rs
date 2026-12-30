//! Lo que se escribe en un punto de interrupción: su condición, en cuáles de las veces cuenta y su mensaje de registro.
//!
//! Son expresiones de CLRS que no cambian nada del programa. Qué variables hay sólo se sabe donde se detiene.

use bytecode::{Comparison, Expression, HitCondition, Operator, Segment, Watch};
use catalogo::is_pure;

use crate::ast::{self, BinaryOperator, ExpressionKind, StatementKind};
use crate::read_file;
use crate::semantics::explain_library_arguments;
use crate::text::decode;

/// El nombre al que se asigna una expresión para leerla.
const TARGET: &str = "__CLRS_DEBUG_EXPRESSION__";

/// Lo que se escribe en un punto de interrupción. Lo que está en blanco no cuenta.
#[derive(Debug, Default, Clone, Copy)]
pub struct WatchSource<'a> {
    /// Sólo se detiene si se cumple.
    pub condition: Option<&'a str>,
    /// En cuáles de las veces que se alcanza: `3`, `> 2`, `% 10`…
    pub hits: Option<&'a str>,
    /// Lo que escribe en lugar de detenerse, con las expresiones entre llaves.
    pub message: Option<&'a str>,
}

/// Lee lo que se escribió en un punto de interrupción. `is_own` dice si una función es del programa: no se pueden llamar,
/// tampoco si se llaman igual que una de una biblioteca.
pub fn read_watch(source: WatchSource<'_>, is_own: &dyn Fn(&str) -> bool) -> Result<Watch, String> {
    let reader = Reader { is_own };

    Ok(Watch {
        condition: filled(source.condition)
            .map(|text| reader.read(text, "La condición"))
            .transpose()?,
        hits: filled(source.hits).map(read_hits).transpose()?,
        message: source
            .message
            .filter(|text| !text.is_empty())
            .map(|text| reader.read_message(text))
            .transpose()?,
    })
}

/// Lo que no está en blanco.
fn filled(text: Option<&str>) -> Option<&str> {
    text.filter(|text| !text.trim().is_empty())
}

struct Reader<'a> {
    is_own: &'a dyn Fn(&str) -> bool,
}

/// `3`, `= 3`, `> 3`, `% 3`…
fn read_hits(source: &str) -> Result<HitCondition, String> {
    const OPERATORS: [(&str, Comparison); 8] = [
        (">=", Comparison::GreaterOrEqual),
        ("<=", Comparison::LessOrEqual),
        (">", Comparison::Greater),
        ("<", Comparison::Less),
        ("===", Comparison::Equal),
        ("==", Comparison::Equal),
        ("=", Comparison::Equal),
        ("%", Comparison::MultipleOf),
    ];
    /// El mayor entero que un número de CLRS guarda sin perder cifras.
    const MAXIMUM: u64 = (1 << 53) - 1;

    let source = source.trim();
    let (comparison, digits) = OPERATORS
        .iter()
        .find_map(|(text, comparison)| Some((*comparison, source.strip_prefix(text)?.trim_start())))
        .unwrap_or((Comparison::Equal, source));

    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(
            "El conteo de impactos debe usar N, = N, > N, >= N, < N, <= N o % N.".to_owned(),
        );
    }

    let value = digits
        .parse()
        .ok()
        .filter(|value| *value <= MAXIMUM)
        .ok_or("El conteo de impactos está fuera del rango admitido.")?;

    if comparison == Comparison::MultipleOf && value == 0 {
        return Err("El divisor del conteo de impactos debe ser mayor que cero.".to_owned());
    }
    Ok(HitCondition { comparison, value })
}

impl Reader<'_> {
    /// Una expresión. `label` es lo que es, para explicar un error.
    fn read(&self, source: &str, label: &str) -> Result<Expression, String> {
        let file = read_file(&format!("{TARGET} = {source}")).map_err(|error| {
            let words: Vec<_> = error.message.split_whitespace().collect();

            format!(
                "{label} no es una expresión CLRS válida: {}",
                words.join(" ")
            )
        })?;

        match file.statements.as_slice() {
            [statement] if file.includes.is_empty() && file.structures.is_empty() => {
                match &statement.kind {
                    StatementKind::Assignment { value, .. } => self.convert(value, label),
                    _ => Err(not_supported(label)),
                }
            }
            _ => Err(format!("{label} debe ser una sola expresión.")),
        }
    }

    /// El texto y las expresiones entre llaves. Dos llaves seguidas son una.
    fn read_message(&self, source: &str) -> Result<Vec<Segment>, String> {
        let mut segments = Vec::new();
        let mut text = String::new();
        let mut rest = source;

        while let Some(place) = rest.find(['{', '}']) {
            let (before, after) = rest.split_at(place);
            let brace = &after[..1];

            text.push_str(before);
            if after[1..].starts_with(brace) {
                text.push_str(brace);
                rest = &after[2..];
                continue;
            }
            if brace == "}" {
                return Err(
                    "El logpoint contiene una llave de cierre sin apertura. Usa «}}» para escribir una llave literal."
                        .to_owned(),
                );
            }

            let end = closing_brace(&after[1..]).ok_or(
                "El logpoint contiene una expresión sin llave de cierre. Usa «{{» para escribir una llave literal.",
            )?;
            let expression = after[1..=end].trim();

            if expression.is_empty() {
                return Err("El logpoint contiene una expresión vacía.".to_owned());
            }
            if !text.is_empty() {
                segments.push(Segment::Text(std::mem::take(&mut text)));
            }
            segments.push(Segment::Value(
                self.read(expression, "La expresión del logpoint")?,
            ));
            rest = &after[end + 2..];
        }
        text.push_str(rest);
        if !text.is_empty() {
            segments.push(Segment::Text(text));
        }
        Ok(segments)
    }

    fn convert_all(
        &self,
        values: &[ast::Expression],
        label: &str,
    ) -> Result<Vec<Expression>, String> {
        values
            .iter()
            .map(|value| self.convert(value, label))
            .collect()
    }

    fn convert(&self, value: &ast::Expression, label: &str) -> Result<Expression, String> {
        let boxed = |value: &ast::Expression| self.convert(value, label).map(Box::new);

        Ok(match &value.kind {
            ExpressionKind::Number { value, .. } => Expression::Number(*value),
            ExpressionKind::Text(literal) => Expression::Text(decode(literal)),
            ExpressionKind::Boolean(value) => Expression::Boolean(*value),
            ExpressionKind::Null => Expression::Null,
            ExpressionKind::Variable(name) => Expression::Variable(name.clone()),
            ExpressionKind::Array(elements) => {
                Expression::Array(self.convert_all(elements, label)?)
            }
            ExpressionKind::Index { name, indexes } => Expression::Item {
                name: name.text.clone(),
                indexes: self.convert_all(indexes, label)?,
            },
            ExpressionKind::Dereference(pointer) => Expression::Dereference {
                pointer: boxed(pointer)?,
                name: pointer.without_groups().to_string(),
                label: value.to_string(),
            },
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => Expression::Field {
                object: boxed(object.without_groups())?,
                name: object.to_string(),
                field: field.text.clone(),
                indexes: self.convert_all(indexes, label)?,
            },
            ExpressionKind::MethodCall { method, .. } => {
                return Err(format!(
                    "{label} no puede llamar a «{}», porque es un método de tu programa: ejecutarlo podría cambiarlo.",
                    method.text
                ));
            }
            ExpressionKind::Call {
                function,
                arguments,
            } => {
                self.check_call(&function.text, arguments.len(), label)?;
                Expression::Call {
                    function: function.text.clone(),
                    arguments: self.convert_all(arguments, label)?,
                }
            }
            ExpressionKind::Group(inside) => self.convert(inside, label)?,
            ExpressionKind::Not(operand) => Expression::Not(boxed(operand)?),
            ExpressionKind::Sign {
                is_negative,
                operand,
            } => Expression::Sign {
                is_negative: *is_negative,
                operand: boxed(operand)?,
            },
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                let (left, right) = (boxed(left)?, boxed(right)?);

                match operator_of(*operator) {
                    Some(operator) => Expression::Operation {
                        operator,
                        left,
                        right,
                    },
                    None if *operator == BinaryOperator::And => Expression::And(left, right),
                    None => Expression::Or(left, right),
                }
            }
        })
    }

    /// Sólo se puede llamar a una función de biblioteca que no cambie nada.
    fn check_call(&self, name: &str, received: usize, label: &str) -> Result<(), String> {
        if (self.is_own)(name) {
            return Err(format!(
                "{label} no puede llamar a «{name}», porque es una función de tu programa: ejecutarla podría cambiarlo."
            ));
        }
        if !is_pure(name) {
            return Err(format!(
                "{label} sólo puede llamar funciones estándar sin efectos secundarios; «{name}» no está permitida."
            ));
        }
        match explain_library_arguments(name, received) {
            Some(problem) => Err(format!("{label} no se puede evaluar. {problem}")),
            None => Ok(()),
        }
    }
}

fn not_supported(label: &str) -> String {
    format!("{label} contiene una construcción que el depurador no puede evaluar.")
}

/// Dónde está la llave que cierra una expresión, sin contar las de sus cadenas.
fn closing_brace(source: &str) -> Option<usize> {
    let mut is_text = false;
    let mut is_escaped = false;

    for (index, character) in source.char_indices() {
        match character {
            _ if is_escaped => is_escaped = false,
            '\\' if is_text => is_escaped = true,
            // Una comilla que no se cierra no empieza una cadena.
            '"' if is_text || has_closing_quote(&source[index + 1..]) => is_text = !is_text,
            '}' if !is_text => return Some(index),
            _ => {}
        }
    }
    None
}

fn has_closing_quote(source: &str) -> bool {
    let mut is_escaped = false;

    source.chars().any(|character| {
        let is_quote = character == '"' && !is_escaped;

        is_escaped = character == '\\' && !is_escaped;
        is_quote
    })
}

/// La operación de un símbolo. Nada, si es `y` u `o`.
const fn operator_of(operator: BinaryOperator) -> Option<Operator> {
    Some(match operator {
        BinaryOperator::Add => Operator::Add,
        BinaryOperator::Subtract => Operator::Subtract,
        BinaryOperator::Multiply => Operator::Multiply,
        BinaryOperator::Divide => Operator::Divide,
        BinaryOperator::Modulo => Operator::Modulo,
        BinaryOperator::Power => Operator::Power,
        BinaryOperator::Equal => Operator::Equal,
        BinaryOperator::NotEqual => Operator::NotEqual,
        BinaryOperator::LessThan => Operator::Less,
        BinaryOperator::LessOrEqual => Operator::LessOrEqual,
        BinaryOperator::GreaterThan => Operator::Greater,
        BinaryOperator::GreaterOrEqual => Operator::GreaterOrEqual,
        BinaryOperator::And | BinaryOperator::Or => return None,
    })
}

#[cfg(test)]
mod tests {
    use bytecode::{Comparison, Expression, Segment, Watch};

    use super::{WatchSource, read_watch};

    fn read(source: WatchSource<'_>) -> Result<Watch, String> {
        read_watch(source, &|name| name == "Mia")
    }

    fn problem(condition: &str) -> String {
        read(WatchSource {
            condition: Some(condition),
            ..WatchSource::default()
        })
        .unwrap_err()
    }

    #[test]
    fn an_empty_breakpoint_has_nothing_to_check() {
        let blank = WatchSource {
            condition: Some("  "),
            hits: Some(""),
            message: Some(""),
        };

        assert_eq!(read(blank), Ok(Watch::default()));
    }

    #[test]
    fn a_count_can_be_compared_in_several_ways() {
        let read = |hits| {
            read(WatchSource {
                hits: Some(hits),
                ..WatchSource::default()
            })
            .map(|watch| watch.hits.map(|hits| (hits.comparison, hits.value)))
        };

        for (source, expected) in [
            ("3", (Comparison::Equal, 3)),
            (" == 3 ", (Comparison::Equal, 3)),
            (">=10", (Comparison::GreaterOrEqual, 10)),
            ("% 2", (Comparison::MultipleOf, 2)),
        ] {
            assert_eq!(read(source), Ok(Some(expected)), "{source}");
        }
        for source in ["x", "> ", "3.5", "-1", "% 0", "99999999999999999999"] {
            assert!(read(source).is_err(), "{source}");
        }
    }

    #[test]
    fn a_message_keeps_its_text_and_its_expressions() {
        let read = |message| {
            read(WatchSource {
                message: Some(message),
                ..WatchSource::default()
            })
            .map(|watch| watch.message.unwrap())
        };

        assert_eq!(
            read("i = {i}, {{ñ}} {\"}\"}"),
            Ok(vec![
                Segment::Text("i = ".into()),
                Segment::Value(Expression::Variable("i".into())),
                Segment::Text(", {ñ} ".into()),
                Segment::Value(Expression::Text("}".into())),
            ])
        );
        for broken in ["a } b", "a { b", "{ }", "{1 +}"] {
            assert!(read(broken).is_err(), "{broken}");
        }
    }

    #[test]
    fn an_expression_cannot_change_the_program() {
        for (source, part) in [
            ("Mia(1)", "es una función de tu programa"),
            ("Ordenar(A)", "«Ordenar» no está permitida"),
            ("p.Cambiar()", "es un método de tu programa"),
            ("Longitud()", "Falta «estructura»"),
            ("x = 1", "no es una expresión CLRS válida"),
        ] {
            assert!(
                problem(source).contains(part),
                "{source}: {}",
                problem(source)
            );
        }
    }
}
