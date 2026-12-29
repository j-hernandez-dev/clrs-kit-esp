//! Un tipo, como `Entero32` o una estructura, no es un valor: sólo se escribe donde una función lo pide, y ahí
//! no vale otra cosa.

use catalogo::{Accepts, find_function, memory};

use super::{is_function, variable_for};
use crate::ast::{Expression, ExpressionKind, Name};
use crate::errors::{Code, DeclaredKind, Error};
use crate::location::Location;
use crate::semantics::symbols::{Names, Symbol};
use crate::semantics::usages::{Parent, Usages};

pub(crate) fn check(names: &Names<'_>, usages: &Usages<'_>, errors: &mut Vec<Error>) {
    for usage in &usages.calls {
        let ExpressionKind::Call {
            function,
            arguments,
        } = &usage.expression.kind
        else {
            continue;
        };

        // De un argumento que falta avisa `calls`, y de un nombre que no existe ya se avisó.
        if let Some(argument) = arguments.first()
            && first_parameter(names, function) == Some(Accepts::Type)
            && !names_type(names, argument)
            && !is_undefined(names, argument)
        {
            errors.push(explain_expected(argument.location, &function.text));
        }
        check_name(names, function.location, errors);
    }
    for usage in &usages.indexed {
        if let ExpressionKind::Index { name, .. } = &usage.expression.kind {
            check_name(names, name.location, errors);
        }
    }
    for usage in &usages.variables {
        if !expects_type(names, usage.parent) {
            check_name(names, usage.expression.location, errors);
        }
    }
}

/// Un tipo donde sólo cabe un valor.
fn check_name(names: &Names<'_>, place: Location, errors: &mut Vec<Error>) {
    let Some(symbol) = names.symbol_at(place).filter(|symbol| is_type(symbol)) else {
        return;
    };
    let name = &symbol.name;

    if symbol.is_ambiguous_structure() {
        return;
    }

    let message = if symbol.is(DeclaredKind::Structure) {
        format!(
            "«{name}» es una estructura, no un valor. Para tener una se reserva, como en \
             «{} = {}({name})».",
            variable_for(name),
            memory::RESERVE
        )
    } else {
        format!(
            "«{name}» es un tipo, no un valor. Sólo se escribe donde una función lo pide, como en \
             «{}({name}, 10)».",
            memory::RESERVE
        )
    };

    errors.push(Error::new(Code::TypeMisused, message, place));
}

fn explain_expected(place: Location, function: &str) -> Error {
    let count = if function == memory::ALIGNMENT {
        ""
    } else {
        ", 10"
    };

    Error::new(
        Code::TypeExpected,
        format!(
            "«{function}» necesita un tipo en su primer argumento, como en «{function}({}{count})».",
            memory::Type::Integer32.name()
        ),
        place,
    )
}

/// Una estructura del programa o un tipo de la biblioteca, y no una variable que se llama igual.
fn is_type(symbol: &Symbol) -> bool {
    symbol.is(DeclaredKind::Structure)
        || (symbol.library.is_some() && memory::is_type(&symbol.name))
}

fn names_type(names: &Names<'_>, value: &Expression) -> bool {
    matches!(value.kind, ExpressionKind::Variable(_))
        && names.symbol_at(value.location).is_some_and(is_type)
}

fn is_undefined(names: &Names<'_>, value: &Expression) -> bool {
    matches!(value.kind, ExpressionKind::Variable(_)) && names.at(value.location).is_none()
}

/// Lo que va antes de un punto, y el campo de `Desplazamiento`, lo revisa `fields`.
fn expects_type(names: &Names<'_>, parent: Parent<'_>) -> bool {
    match parent {
        Parent::FieldOwner | Parent::FieldIndex | Parent::MethodOwner => true,
        Parent::Argument {
            function,
            position: 0,
        } => {
            matches!(
                first_parameter(names, function),
                Some(Accepts::Type | Accepts::TypeOrValue)
            ) || is_function(names, function, memory::OFFSET)
        }
        _ => false,
    }
}

/// Qué admite el primer parámetro de una función de biblioteca.
fn first_parameter(names: &Names<'_>, function: &Name) -> Option<Accepts> {
    names
        .is_library(function.location)
        .then(|| find_function(&function.text)?.parameters.first())
        .flatten()
        .map(|parameter| parameter.accepts)
}
