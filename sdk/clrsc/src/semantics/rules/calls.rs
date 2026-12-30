//! Cada llamada da un argumento por parámetro. Las de una variable que contiene una función se comprueban al
//! ejecutar.

use catalogo::{ENTRY_FUNCTION, find_function, testing};

use super::is_function;
use crate::ast::{Expression, ExpressionKind, Function, Name};
use crate::errors::{Code, Error};
use crate::location::Location;
use crate::semantics::symbols::Names;
use crate::semantics::usages::Usages;

/// Una función, con lo que hace falta para llamarla.
pub(super) struct Callable {
    name: String,
    /// Como se declaran: `n`, o `datos[]` si recibe un arreglo.
    parameters: Vec<String>,
    /// Cuántos argumentos necesita, si los últimos se pueden omitir.
    minimum: usize,
}

pub(crate) fn check(names: &Names<'_>, usages: &Usages<'_>, errors: &mut Vec<Error>) {
    let declared = usages.declarations(names);
    // La función que nombra un nombre. Nada, si no es siempre la misma o no se conoce.
    let resolve = |name: &Name| -> Option<Callable> {
        let id = names.at(name.location)?;
        let symbol = names.symbol(id);

        if symbol.library.is_some() {
            return Callable::from_library(&name.text);
        }
        if !symbol.is_only_function() {
            return None;
        }
        match declared.get(&id)?.as_slice() {
            [only] => Some(Callable::from_program(only)),
            // De un nombre repetido ya se avisó.
            _ => None,
        }
    };

    for usage in &usages.calls {
        let ExpressionKind::Call {
            function,
            arguments,
        } = &usage.expression.kind
        else {
            continue;
        };
        let Some(callable) = resolve(function) else {
            continue;
        };

        if let Some(problem) = callable.explain(arguments.len(), "aquí") {
            let place = callable.locate(usage.expression.location, arguments);

            errors.push(Error::new(Code::ArgumentCount, problem, place));
        } else if is_function(names, function, testing::ASSERT_ERROR) {
            errors.extend(check_error_assertion(arguments, resolve));
        }
    }

    for function in &usages.functions {
        if function.structure.is_none()
            && function.name.text == ENTRY_FUNCTION
            && let Some(first) = function.parameters.first()
        {
            errors.push(Error::new(
                Code::ArgumentCount,
                format!(
                    "«{ENTRY_FUNCTION}» no puede tener parámetros: se llama sola al ejecutar el \
                     programa, y nadie les daría un valor."
                ),
                first.location,
            ));
        }
    }
}

/// `AfirmarError(Retirar, [100])`: los argumentos de la función van en el arreglo.
fn check_error_assertion(
    arguments: &[Expression],
    resolve: impl Fn(&Name) -> Option<Callable>,
) -> Option<Error> {
    let [target, list] = arguments else {
        return None;
    };
    let ExpressionKind::Variable(name) = &target.kind else {
        return None;
    };
    let list = list.without_groups();
    let ExpressionKind::Array(elements) = &list.kind else {
        return None;
    };
    let callable = resolve(&Name {
        location: target.location,
        text: name.clone(),
    })?;

    callable
        .explain(elements.len(), "en el arreglo")
        .map(|problem| Error::new(Code::ArgumentCount, problem, list.location))
}

/// Por qué no se puede llamar a una función de biblioteca con esa cantidad de argumentos.
pub(crate) fn explain_library_arguments(name: &str, received: usize) -> Option<String> {
    Callable::from_library(name)?.explain(received, "aquí")
}

/// Lo mismo de `x.F(…)`. A cuál de los métodos con ese nombre se llama lo dice, al ejecutar, la estructura a la
/// que apunte: aquí basta con que alguno admita los argumentos.
pub(super) fn explain_method_arguments(
    place: Location,
    method: &Name,
    arguments: &[Expression],
    declarations: &[&Function],
) -> Option<Error> {
    let received = arguments.len();
    let callables: Vec<_> = declarations
        .iter()
        .map(|function| Callable::from_program(function))
        .collect();

    if callables.iter().any(|callable| callable.accepts(received)) {
        return None;
    }

    let (message, place) = match callables.as_slice() {
        [] => return None,
        [only] => (
            only.explain(received, "aquí")?,
            only.locate(place, arguments),
        ),
        _ => {
            let accepted = match received {
                0 => "se llama sin argumentos".to_owned(),
                1 => "recibe 1 argumento".to_owned(),
                _ => format!("recibe {received} argumentos"),
            };
            let methods: Vec<_> = callables.iter().map(Callable::describe).collect();

            (
                format!(
                    "Ningún método «{}» {accepted}: están {}.",
                    method.text,
                    crate::text::list_names(methods.iter().map(String::as_str))
                ),
                place,
            )
        }
    };

    Some(Error::new(Code::ArgumentCount, message, place))
}

impl Callable {
    fn from_library(name: &str) -> Option<Self> {
        find_function(name).map(|function| Self {
            name: name.to_owned(),
            parameters: function
                .parameters
                .iter()
                .map(|parameter| parameter.name.to_owned())
                .collect(),
            minimum: function.minimum(),
        })
    }

    fn from_program(function: &Function) -> Self {
        Self {
            name: function.full_name(),
            parameters: function
                .parameters
                .iter()
                .map(|parameter| parameter.name.text.clone() + &"[]".repeat(parameter.dimensions))
                .collect(),
            minimum: function.parameters.len(),
        }
    }

    /// `Sumar(a, b)`
    fn describe(&self) -> String {
        format!("{}({})", self.name, self.parameters.join(", "))
    }

    fn accepts(&self, received: usize) -> bool {
        (self.minimum..=self.parameters.len()).contains(&received)
    }

    /// Los argumentos que sobran o, si faltan, la llamada.
    fn locate(&self, call: Location, arguments: &[Expression]) -> Location {
        match arguments.get(self.parameters.len()..) {
            Some([first, .., last]) => first.location.to(last.location),
            Some([only]) => only.location,
            _ => call,
        }
    }

    /// Por qué no se puede llamar con esa cantidad de argumentos. `place` dice dónde están.
    fn explain(&self, received: usize, place: &str) -> Option<String> {
        if self.accepts(received) {
            return None;
        }

        let count = self.parameters.len();
        let accepted = match count {
            0 => "no recibe argumentos".to_owned(),
            _ if self.minimum < count => format!("recibe {} o {count} argumentos", self.minimum),
            1 => "recibe 1 argumento".to_owned(),
            _ => format!("recibe {count} argumentos"),
        };
        let given = if received == 0 {
            "no hay ninguno".to_owned()
        } else {
            format!("hay {received}")
        };
        let missing: Vec<_> = self
            .parameters
            .get(received..self.minimum)
            .unwrap_or_default()
            .iter()
            .map(|name| name.replace("[]", ""))
            .collect();
        let hint = match (missing.as_slice(), received.saturating_sub(count)) {
            // Si no recibe ninguno, ya está dicho.
            ([], _) if count == 0 => String::new(),
            ([], 1) => " Sobra el último.".to_owned(),
            ([], extra) => format!(" Sobran los {extra} últimos."),
            ([only], _) => format!(" Falta «{only}»."),
            (several, _) => format!(
                " Faltan {}.",
                crate::text::list_names(several.iter().map(String::as_str))
            ),
        };

        Some(format!(
            "«{}» {accepted}, y {place} {given}.{hint}",
            self.describe()
        ))
    }
}
