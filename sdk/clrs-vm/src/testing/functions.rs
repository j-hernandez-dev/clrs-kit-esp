//! Lo que hace cada función de `clrs.lib.tst`.

use std::collections::VecDeque;

use catalogo::number_text;
use catalogo::testing::{
    ASSERT_CLOSE, ASSERT_CONTAINS, ASSERT_EQUAL, ASSERT_FALSE, ASSERT_NOT_EQUAL, ASSERT_TRUE,
    FAIL_TEST, GET_OUTPUT, SET_INPUT, SKIP_TEST,
};
use catalogo::values::Kind;

use super::values::Values;
use crate::error::ErrorKind;
use crate::library::texts::trimmed;
use crate::library::{Answer, Context, Native, native};
use crate::text::Units;
use crate::value::{Packed, Value};

/// Todas menos `AfirmarError`, en el orden del catálogo.
pub(crate) const FUNCTIONS: [Native; 10] = [
    native(ASSERT_EQUAL, &[], assert_equal),
    native(ASSERT_NOT_EQUAL, &[], assert_not_equal),
    native(ASSERT_TRUE, &[], |context, arguments| {
        assert_condition(context, ASSERT_TRUE, true, arguments)
    }),
    native(ASSERT_FALSE, &[], |context, arguments| {
        assert_condition(context, ASSERT_FALSE, false, arguments)
    }),
    native(ASSERT_CLOSE, &[], assert_close),
    native(ASSERT_CONTAINS, &[], assert_contains),
    native(FAIL_TEST, &[], |context, arguments| {
        let reason = describe_reason(context, arguments);

        context.testing.kind = ErrorKind::Failed(None);
        Err(if reason.is_empty() {
            format!("Se llamó a {FAIL_TEST} sin un mensaje.")
        } else {
            reason
        })
    }),
    native(SKIP_TEST, &[], |context, arguments| {
        let reason = describe_reason(context, arguments);

        context.testing.kind = ErrorKind::Skipped;
        Err(reason)
    }),
    native(SET_INPUT, &[], set_input),
    native(GET_OUTPUT, &[], |context, _| {
        let lines = context
            .testing
            .output
            .iter()
            .map(|&line| Value::Text(line).into())
            .collect();

        Ok(Value::Array(context.heap.add_array(lines)))
    }),
];

/// No se cumplió una afirmación.
fn failed(context: &mut Context<'_, '_>, name: &'static str, lines: &[String]) -> Answer {
    context.testing.kind = ErrorKind::Failed(Some(name));
    Err(lines.join("\n"))
}

fn expectation(expected: &str, actual: &str) -> Vec<String> {
    vec![
        format!("Se esperaba  {expected}"),
        format!("Se obtuvo    {actual}"),
    ]
}

fn assert_equal(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let [expected, actual] = [0, 1].map(|index| arguments[index].value());
    let mut values = context.values();
    let Some(difference) = values.find_difference(expected, actual) else {
        return Ok(Value::Null);
    };
    let mut lines = expectation(&values.describe(expected), &values.describe(actual));

    lines.extend(values.explain(&difference));
    failed(context, ASSERT_EQUAL, &lines)
}

fn assert_not_equal(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let [unexpected, actual] = [0, 1].map(|index| arguments[index].value());
    let mut values = context.values();

    if values.find_difference(unexpected, actual).is_some() {
        return Ok(Value::Null);
    }

    let line = format!(
        "Se esperaba un valor distinto de {}, y se obtuvo ese mismo.",
        values.describe(unexpected)
    );

    failed(context, ASSERT_NOT_EQUAL, &[line])
}

fn assert_condition(
    context: &mut Context<'_, '_>,
    name: &'static str,
    expected: bool,
    arguments: &[Packed],
) -> Answer {
    let expected = Value::Boolean(expected);
    let condition = arguments[0].value();

    if condition == expected {
        return Ok(Value::Null);
    }

    let mut values = context.values();
    let mut lines = expectation(&values.describe(expected), &values.describe(condition));

    if !matches!(condition.kind(), Kind::Boolean | Kind::Null) {
        lines.push(format!(
            "La condición debe ser un valor lógico, y es {}.",
            condition.kind().describe()
        ));
    }
    failed(context, name, &lines)
}

fn assert_close(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let [expected, actual, tolerance] = [0, 1, 2].map(|index| arguments[index].value());
    let read = |name: &str, value: Value| match value {
        Value::Number(number) if !number.is_nan() => Ok(number),
        _ => Err(format!(
            "En {ASSERT_CLOSE}, «{name}» debe ser un número, y es {}.{}",
            value.kind().describe(),
            if matches!(value, Value::Array(_)) {
                " Compara los elementos uno por uno."
            } else {
                ""
            }
        )),
    };
    let center = read("esperado", expected)?;
    let tolerance = read("tolerancia", tolerance)?;

    if tolerance < 0.0 {
        return Err(format!(
            "En {ASSERT_CLOSE}, «tolerancia» no puede ser negativa, y es {}.",
            number_text(tolerance)
        ));
    }

    let mut values = context.values();
    let mut lines = expectation(
        &format!(
            "{}, con una tolerancia de {}",
            values.describe(expected),
            number_text(tolerance)
        ),
        &values.describe(actual),
    );
    let Value::Number(number) = actual else {
        lines.push(format!(
            "Se esperaba un número y se obtuvo {}.",
            actual.kind().describe()
        ));
        return failed(context, ASSERT_CLOSE, &lines);
    };
    let distance = (center - number).abs();
    // La propia resta pierde decimales: 1.1 - 1 es un poco más que 0.1.
    let margin = 2.0 * f64::EPSILON * center.abs().max(number.abs());
    let margin = if margin.is_finite() { margin } else { 0.0 };

    // Un infinito sólo se aproxima a sí mismo.
    #[allow(clippy::float_cmp, reason = "se busca si son el mismo número")]
    if center == number || distance <= tolerance + margin {
        return Ok(Value::Null);
    }
    if distance.is_finite() {
        let rounded = rounded(distance);

        #[allow(clippy::float_cmp, reason = "se busca si se escriben igual")]
        lines.push(format!(
            "La diferencia es {}.",
            number_text(if rounded == tolerance {
                distance
            } else {
                rounded
            })
        ));
    }
    failed(context, ASSERT_CLOSE, &lines)
}

/// Un número con seis cifras. El que está justo a la mitad entre dos se redondea al mayor.
fn rounded(number: f64) -> f64 {
    const DIGITS: usize = 6;

    // Ningún número necesita más cifras para escribirse exacto.
    let exact = format!("{number:.770e}");
    let round = || {
        let (digits, exponent) = exact.split_once('e')?;
        let digits = digits.replace('.', "");
        let kept: u32 = digits.get(..DIGITS)?.parse().ok()?;
        let is_up = digits.as_bytes().get(DIGITS)? >= &b'5';
        let exponent: i32 = exponent.parse().ok()?;

        format!("{}e{}", kept + u32::from(is_up), exponent - 5)
            .parse()
            .ok()
    };

    round().unwrap_or(number)
}

fn assert_contains(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let [element, collection] = [0, 1].map(|index| arguments[index].value());
    let mut values = context.values();
    let hint = match collection {
        Value::Text(text) => match element {
            Value::Text(part) => {
                let (text, part) = values.heap.both_units(text, part);

                if text.find(part, 0).is_some() {
                    return Ok(Value::Null);
                }
                None
            }
            _ => Some(format!(
                "En una cadena se busca otra cadena, y se buscaba {}.",
                element.kind().describe()
            )),
        },
        Value::Array(array) => {
            let mut partial = None;

            for index in 0..values.heap.array(array).len() {
                let item = values.item(array, index);

                if values.find_difference(element, item).is_none() {
                    return Ok(Value::Null);
                }
                if partial.is_none()
                    && let (Value::Text(part), Value::Text(text)) = (element, item)
                {
                    let (text, part) = values.heap.both_units(text, part);

                    if part.len() > 0 && text.find(part, 0).is_some() {
                        partial = Some((index, item));
                    }
                }
            }
            partial.map(|(index, item)| {
                format!(
                    "La posición {index} contiene ese texto, pero no es igual: es {}.",
                    values.describe(item)
                )
            })
        }
        _ => Some("Sólo se puede buscar en un arreglo o en una cadena.".to_owned()),
    };
    let mut lines = vec![
        format!("Se buscaba  {}", values.describe(element)),
        format!("En          {}", values.describe(collection)),
    ];

    lines.extend(hint);
    failed(context, ASSERT_CONTAINS, &lines)
}

/// Por qué falla o se omite una prueba. El argumento se puede omitir.
fn describe_reason(context: &mut Context<'_, '_>, arguments: &[Packed]) -> String {
    match arguments.first().map(|reason| reason.or_null().value()) {
        None | Some(Value::Null) => String::new(),
        Some(Value::Text(text)) => {
            let mut reason = String::new();

            trimmed(context.heap.units(text)).push_to(&mut reason);
            reason
        }
        Some(value) => context.values().describe(value),
    }
}

fn set_input(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let lines = arguments[0].value();
    let Value::Array(array) = lines else {
        return Err(format!(
            "{SET_INPUT} recibe un arreglo con una línea por cada dato, como {SET_INPUT}([\"Ana\", 30]). Se recibió {}.",
            lines.kind().describe()
        ));
    };
    let mut values = context.values();
    let lines = (0..values.heap.array(array).len())
        .map(|index| {
            let line = values.item(array, index);

            match line {
                Value::Text(text) => Ok(values.heap.units(text).clone()),
                Value::Number(number) => Ok(Units::from(number_text(number).as_str())),
                // Los valores lógicos se leen como se escriben en CLRS.
                Value::Boolean(_) => Ok(Units::from(values.describe(line).as_str())),
                _ => Err(format!(
                    "La posición {index} de {SET_INPUT} debe ser una cadena, un número o un valor lógico, y es {}.",
                    line.kind().describe()
                )),
            }
        })
        .collect::<Result<VecDeque<_>, _>>()?;

    context.testing.prepare(lines);
    Ok(Value::Null)
}

impl Context<'_, '_> {
    pub(super) fn values(&mut self) -> Values<'_> {
        Values {
            heap: &mut *self.heap,
            program: self.program,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::rounded;

    #[test]
    fn a_difference_is_rounded_to_six_digits() {
        for (number, expected) in [
            (0.1, 0.1),
            (0.123_456_789, 0.123_457),
            (1_000_005.0, 1_000_010.0),
            (999_999.5, 1_000_000.0),
            (1.5e-300, 1.5e-300),
            (0.300_000_000_000_000_04, 0.3),
            (0.0, 0.0),
        ] {
            assert_eq!(rounded(number), expected, "{number}");
        }
    }
}
