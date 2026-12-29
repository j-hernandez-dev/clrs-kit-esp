//! Los usos de `*`, de `Direccion`, de `Transferir`, de los préstamos y de los bloques compartidos que fallarían
//! siempre.

use catalogo::Library;
use catalogo::memory::{self, ADDRESS, RESERVE_SHARED, TRANSFER};

use super::{is_function, missing_memory};
use crate::ast::{BinaryOperator, Expression, ExpressionKind, Name};
use crate::errors::{Code, Error};
use crate::semantics::symbols::Names;
use crate::semantics::usages::{Parent, Usage, Usages};
use crate::semantics::values::{Kinds, Values};

const LOANS: [&str; 3] = [memory::LEND, memory::LEND_MUTABLE, memory::END_LOAN];
const SHARING: [&str; 4] = [
    memory::SHARE,
    memory::COUNT_OWNERS,
    memory::WEAKEN,
    memory::IS_ALIVE,
];

pub(crate) fn check(
    names: &Names<'_>,
    usages: &Usages<'_>,
    values: &Values<'_>,
    errors: &mut Vec<Error>,
) {
    for usage in &usages.dereferences {
        errors.extend(explain_dereference(usage, names, values));
    }
    for usage in &usages.calls {
        if let ExpressionKind::Call {
            function,
            arguments,
        } = &usage.expression.kind
            // De un argumento que falta avisa `calls`.
            && let Some(place) = arguments.first()
        {
            errors.extend(explain_call(function, place, names, values));
        }
    }
}

fn explain_dereference(usage: &Usage<'_>, names: &Names<'_>, values: &Values<'_>) -> Option<Error> {
    let ExpressionKind::Dereference(pointer) = &usage.expression.kind else {
        return None;
    };
    let place = usage.expression.location;
    // Va detrás de otro `*`, como en `2 ** 3`.
    let is_power = match usage.parent {
        // En `**q` se explica una vez, desde fuera.
        Parent::Dereference => return None,
        Parent::Operand {
            operator: BinaryOperator::Multiply,
            is_right,
        } => is_right,
        _ => false,
    };
    let kinds = values.of(pointer);

    if !kinds.is_empty() && !kinds.may_be_pointer() {
        let hint = if is_power {
            " Una potencia se escribe con «^».".to_owned()
        } else if kinds == Kinds::ARRAY {
            format!(" El primer elemento de un arreglo es «{pointer}[0]».")
        } else {
            String::new()
        };

        return Some(Error::new(
            Code::PointerExpected,
            format!(
                "«*» necesita un puntero, y «{pointer}» es {}.{hint}",
                kinds.describe()
            ),
            place,
        ));
    }

    if names.program.uses(place.file, Library::Memory) {
        return None;
    }

    let hint = if is_power {
        " Si querías una potencia, se escribe con «^»."
    } else {
        ""
    };

    Some(missing_memory(
        place,
        "*",
        &format!(
            "«{}» accede a donde apunta un puntero, y es de «{}». Para usarlo",
            usage.expression,
            Library::Memory.name()
        ),
        hint,
    ))
}

fn explain_call(
    function: &Name,
    place: &Expression,
    names: &Names<'_>,
    values: &Values<'_>,
) -> Option<Error> {
    let is = |name| is_function(names, function, name);
    let kinds = values.of(place);
    // De `NULO` no hay nada que transferir ni que prestar, pero no es un error.
    let may_be_block = kinds.is_empty() || kinds.has(Kinds::NULL) || kinds.may_be_pointer();
    let fail = |code, message| Some(Error::new(code, message, place.location));

    if is(ADDRESS) && !is_position(place) {
        return fail(
            Code::PlaceExpected,
            if let ExpressionKind::Variable(name) = &place.kind {
                format!(
                    "«{name}» es una variable, y las variables no están en esta memoria. \
                     La dirección de un elemento es «{ADDRESS}({name}[0])»."
                )
            } else {
                format!(
                    "«{ADDRESS}» necesita una posición de un bloque, como en «{ADDRESS}(datos[0])»."
                )
            },
        );
    }

    if is(TRANSFER) {
        let result_of = match &place.kind {
            ExpressionKind::Variable(_) => None,
            _ if is_position(place) => None,
            ExpressionKind::Call { function: name, .. }
            | ExpressionKind::MethodCall { method: name, .. } => Some(Some(&name.text)),
            _ => Some(None),
        };

        return match result_of {
            Some(Some(name)) => fail(
                Code::OwnerExpected,
                format!(
                    "Lo que devuelve «{name}» todavía no tiene dueño: se guarda o se pasa sin \
                     «{TRANSFER}»."
                ),
            ),
            Some(None) => fail(
                Code::OwnerExpected,
                format!(
                    "«{TRANSFER}» necesita la variable, el campo o la posición que tiene el bloque, \
                     como en «{TRANSFER}(datos)»."
                ),
            ),
            None if may_be_block => None,
            None => fail(
                Code::OwnerExpected,
                format!(
                    "«{place}» es {} y no tiene ningún bloque que transferir.",
                    kinds.describe()
                ),
            ),
        };
    }

    if may_be_block {
        return None;
    }

    let what = if SHARING.into_iter().any(is) {
        format!("se comparten los bloques de «{RESERVE_SHARED}»")
    } else if LOANS.into_iter().any(is) {
        "se prestan los bloques con propiedad".to_owned()
    } else {
        return None;
    };

    fail(
        Code::OwnerExpected,
        format!("«{place}» es {}, y sólo {what}.", kinds.describe()),
    )
}

/// Lo que nombra un sitio de la memoria.
const fn is_position(value: &Expression) -> bool {
    matches!(
        value.kind,
        ExpressionKind::Index { .. }
            | ExpressionKind::Dereference(_)
            | ExpressionKind::Field { .. }
    )
}
