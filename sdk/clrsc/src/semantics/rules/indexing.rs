//! Los usos de `nombre[índice]` que fallarían siempre: algo que nunca es un arreglo, o un índice que nunca es
//! válido.

use catalogo::number_text;
use catalogo::values::{
    Kind, explain_index_kind, explain_not_indexable, explain_number_index, is_index,
};

use crate::ast::{Expression, ExpressionKind, Name};
use crate::errors::{Code, Data, Error};
use crate::semantics::symbols::Names;
use crate::semantics::usages::{Parent, Usages};
use crate::semantics::values::{Kinds, Values};

pub(crate) fn check(
    names: &Names<'_>,
    usages: &Usages<'_>,
    values: &Values<'_>,
    errors: &mut Vec<Error>,
) {
    for usage in &usages.indexed {
        let ExpressionKind::Index { name, indexes } = &usage.expression.kind else {
            continue;
        };

        if names.at(name.location).is_none() {
            continue;
        }

        // Sobre qué actúa cada índice: la variable, su fila y lo que haya más adentro.
        let targets: Vec<_> = (0..indexes.len())
            .map(|depth| match depth {
                0 => values.of_name(name.location),
                1 => values.of_items(name.location),
                _ => Kinds::UNKNOWN,
            })
            .collect();
        let is_write = matches!(usage.parent, Parent::Target | Parent::Read);
        let error = explain_target(name, indexes, &targets, is_write)
            .map(|message| (message, usage.expression.location, false))
            .or_else(|| {
                explain_indexes(name, indexes, &targets, values)
                    .map(|(message, index)| (message, index.location, true))
            });

        if let Some((message, place, is_index)) = error {
            errors.push(
                Error::new(Code::Indexing, message, place).with_data(Data::Indexing {
                    name: name.text.clone(),
                    is_index,
                }),
            );
        }
    }
}

fn explain_target(
    name: &Name,
    indexes: &[Expression],
    targets: &[Kinds],
    is_write: bool,
) -> Option<String> {
    targets.iter().enumerate().find_map(|(depth, &kinds)| {
        // Los caracteres de una cadena se leen, pero no se cambian.
        let is_last_write = is_write && depth + 1 == indexes.len();
        let readable = if is_last_write {
            Kinds::default()
        } else {
            Kinds::TEXT
        };

        if kinds.is_empty() || kinds.has(Kinds::ARRAY | readable) || kinds.may_be_pointer() {
            return None;
        }

        let mut named = kinds.named();

        // Una posición sin valor es NULO: si puede tener otra cosa, es de eso de lo que hay que hablar.
        if named.len() > 1 {
            named.retain(|&kind| kind != Kind::Null);
        }

        let target = if depth == 0 {
            name.text.clone()
        } else {
            format!("{}[{}]", name.text, describe_index(&indexes[0]))
        };

        Some(explain_not_indexable(&target, &named, is_write))
    })
}

fn explain_indexes<'a>(
    name: &Name,
    indexes: &'a [Expression],
    targets: &[Kinds],
    values: &Values<'_>,
) -> Option<(String, &'a Expression)> {
    indexes.iter().zip(targets).find_map(|(index, &target)| {
        let kinds = values.of(index);

        // De qué es lo que hay dentro de un parámetro sólo se sabe al ejecutar.
        if kinds == Kinds::TEXT && target.has(Kinds::UNKNOWN) {
            return None;
        }

        let message = if kinds.is_empty() || kinds.has(Kinds::NUMBER | Kinds::UNKNOWN) {
            let number = constant_number(index)?;

            // Un puntero que no está al principio del bloque también retrocede: `p[-1]`.
            if is_index(number) || (number.fract() == 0.0 && values.may_point(target)) {
                return None;
            }
            explain_number_index(&name.text, number)
        } else {
            let kind = if kinds.has(Kinds::ARRAY) {
                Kind::Array
            } else {
                kinds.named().first().copied()?
            };
            let text = match &index.kind {
                ExpressionKind::Text(text) => Some(text.as_str()),
                _ => None,
            };

            explain_index_kind(&name.text, kind, text)
        };

        Some((message, index))
    })
}

/// El número que se escribió, también con signos y paréntesis.
fn constant_number(value: &Expression) -> Option<f64> {
    match &value.kind {
        ExpressionKind::Number { value, .. } => Some(*value),
        ExpressionKind::Group(inside) => constant_number(inside),
        ExpressionKind::Sign {
            is_negative,
            operand,
        } => constant_number(operand).map(|number| if *is_negative { -number } else { number }),
        _ => None,
    }
}

fn describe_index(index: &Expression) -> String {
    match &index.kind {
        ExpressionKind::Variable(name) => name.clone(),
        _ => constant_number(index).map_or_else(|| "…".to_owned(), number_text),
    }
}
