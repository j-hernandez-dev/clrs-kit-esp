//! Las llamadas a la biblioteca gráfica: los datos que se conocen sin ejecutar y las funciones que atienden
//! eventos.

use std::collections::{HashMap, HashSet};

use catalogo::gui::{CONNECT, Event, SET_THEME, SET_THEME_MODE};
use catalogo::{Accepts, Constant, Library, find_function};

use super::is_function;
use crate::ast::{Expression, ExpressionKind, Function};
use crate::errors::{Code, Error};
use crate::location::{FileId, Location};
use crate::semantics::symbols::{Names, SymbolId};
use crate::semantics::usages::{Parent, Usages};
use crate::text::decode;

pub(crate) fn check(names: &Names<'_>, usages: &Usages<'_>, errors: &mut Vec<Error>) {
    // Sin la biblioteca, ningún nombre del programa puede ser una de sus funciones.
    if !names.program.uses(FileId::MAIN, Library::Gui) {
        return;
    }

    let is_gui = |place: Location| {
        names
            .symbol_at(place)
            .is_some_and(|symbol| symbol.library == Some(Library::Gui))
    };

    for usage in &usages.variables {
        // De lo que recibe `Conectar` se avisa abajo.
        let is_callback = matches!(
            usage.parent,
            Parent::Argument { function, position: 2 } if is_function(names, function, CONNECT)
        );

        if is_gui(usage.expression.location) && !is_callback {
            errors.push(Error::new(
                Code::GuiFunctionValue,
                "Las funciones GUI deben invocarse directamente; no pueden almacenarse ni pasarse \
                 como valores.",
                usage.expression.location,
            ));
        }
    }

    let mut callbacks = Vec::new();

    for usage in &usages.calls {
        if let ExpressionKind::Call {
            function,
            arguments,
        } = &usage.expression.kind
            && is_gui(function.location)
            && let Some(known) = find_function(&function.text)
            // De los argumentos que faltan o sobran avisa `calls`.
            && arguments.len() == known.parameters.len()
        {
            check_arguments(known, arguments, usage.expression.location, errors);
            if known.name == CONNECT {
                callbacks.extend(check_callback(names, usages, arguments, errors));
            }
        }
    }

    check_immediate_callbacks(names, usages, &callbacks, errors);
}

fn check_arguments(
    function: &catalogo::Function,
    arguments: &[Expression],
    place: Location,
    errors: &mut Vec<Error>,
) {
    let constants: Vec<_> = arguments.iter().map(constant).collect();

    for ((parameter, argument), value) in function.parameters.iter().zip(arguments).zip(&constants)
    {
        let is_wrong = parameter.accepts != Accepts::Function
            && value
                .as_ref()
                .is_some_and(|value| !parameter.accepts.admits(value));

        if is_wrong {
            let code = match (parameter.accepts, function.name) {
                (Accepts::Component, _) => Code::GuiIdentifier,
                (_, SET_THEME) => Code::GuiThemeName,
                (_, SET_THEME_MODE) => Code::GuiThemeMode,
                _ => Code::GuiArgument,
            };

            errors.push(Error::new(
                code,
                format!(
                    "El argumento «{}» no es válido para {}.",
                    parameter.name, function.name
                ),
                argument.location,
            ));
        }
    }

    // El rango de un campo numérico o de un deslizador.
    let number = |name: &str| {
        let position = function
            .parameters
            .iter()
            .position(|parameter| parameter.name == name)?;

        match constants.get(position)? {
            Some(Constant::Number(number)) => Some(*number),
            _ => None,
        }
    };

    if let (Some(minimum), Some(maximum)) = (number("minimo"), number("maximo"))
        && minimum > maximum
    {
        errors.push(Error::new(
            Code::GuiArgument,
            "El mínimo no puede superar al máximo del rango GUI.",
            place,
        ));
    }
}

/// Una función que atiende un evento.
struct Callback {
    symbol: SymbolId,
    place: Location,
    /// El evento, si se conoce sin ejecutar.
    event: Option<&'static Event>,
}

fn check_callback(
    names: &Names<'_>,
    usages: &Usages<'_>,
    arguments: &[Expression],
    errors: &mut Vec<Error>,
) -> Option<Callback> {
    let [_, event, function] = arguments else {
        return None;
    };
    let place = function.location;
    let symbol = matches!(function.kind, ExpressionKind::Variable(_))
        .then(|| names.at(place))
        .flatten()
        .filter(|&symbol| names.symbol(symbol).is_only_function());
    let Some(symbol) = symbol else {
        errors.push(Error::new(
            Code::GuiCallback,
            format!(
                "{CONNECT} requiere un identificador de función CLRS, no una cadena, llamada ni \
                 variable."
            ),
            place,
        ));
        return None;
    };
    let event = match constant(event) {
        Some(Constant::Text(name)) => Event::from_name(&name),
        _ => None,
    };

    // De una repetida, la última es la que cuenta.
    let declaration = usages
        .functions
        .iter()
        .rfind(|declared| names.at(declared.name.location) == Some(symbol));

    if let (Some(event), Some(declaration)) = (event, declaration)
        && let Some(problem) = explain_parameters(declaration, event)
    {
        errors.push(Error::new(Code::GuiCallbackParameters, problem, place));
    }

    Some(Callback {
        symbol,
        place,
        event,
    })
}

/// Una función puede declarar menos parámetros, si no le interesa todo lo que da el evento; con más, los
/// últimos no tendrían ningún valor.
fn explain_parameters(function: &Function, event: &Event) -> Option<String> {
    let count = function.parameters.len();
    let given = event
        .signatures
        .iter()
        .map(|signature| signature.len())
        .max()?;

    if count <= given {
        return None;
    }

    let values = if given == 1 {
        "1 valor".to_owned()
    } else {
        format!("{given} valores")
    };
    let names = match event.signatures {
        [only] => format!(": {}", only.join(", ")),
        _ => String::new(),
    };

    Some(format!(
        "«{}» tiene {count} parámetros, y el evento «{}» sólo da {values}{names}.",
        function.name.text, event.name
    ))
}

/// Un evento que necesita respuesta inmediata no admite una función que pueda tener que esperar.
fn check_immediate_callbacks(
    names: &Names<'_>,
    usages: &Usages<'_>,
    callbacks: &[Callback],
    errors: &mut Vec<Error>,
) {
    let immediate: Vec<_> = callbacks
        .iter()
        .filter_map(|callback| Some((callback, callback.event?)))
        .filter(|(_, event)| event.is_immediate)
        .collect();

    if immediate.is_empty() {
        return;
    }

    let waiting = functions_that_wait(names, usages);

    for (callback, event) in immediate {
        if waiting.contains(&callback.symbol) {
            errors.push(Error::new(
                Code::GuiCallbackWaits,
                format!(
                    "El evento «{}» requiere respuesta inmediata. Su callback no puede leer entrada, \
                     esperar archivos/diálogos ni realizar llamadas potencialmente asíncronas.",
                    event.name
                ),
                callback.place,
            ));
        }
    }
}

/// Las funciones del programa que pueden tener que esperar: leen de la consola, usan archivos o diálogos, o
/// llaman a otras que lo hacen o que no se sabe cuáles son.
fn functions_that_wait(names: &Names<'_>, usages: &Usages<'_>) -> HashSet<SymbolId> {
    let symbol_of = |function: &Function| names.at(function.name.location);
    let mut waiting: HashSet<_> = usages
        .readers
        .iter()
        .filter_map(|function| symbol_of(function))
        .collect();
    let mut calls: Vec<(SymbolId, SymbolId)> = Vec::new();
    let mut methods: HashMap<&str, Vec<SymbolId>> = HashMap::new();

    for function in &usages.functions {
        let Some(symbol) = symbol_of(function) else {
            continue;
        };

        if !names.symbol(symbol).is_only_function() {
            waiting.insert(symbol);
        }
        if function.structure.is_some() {
            methods.entry(&function.name.text).or_default().push(symbol);
        }
    }

    for usage in usages.calls.iter().chain(&usages.method_calls) {
        let Some(owner) = usage.owner.and_then(symbol_of) else {
            continue;
        };

        match &usage.expression.kind {
            // Podría ser cualquiera de los que se llaman así.
            ExpressionKind::MethodCall { method, .. } => calls.extend(
                methods
                    .get(method.text.as_str())
                    .into_iter()
                    .flatten()
                    .map(|&called| (owner, called)),
            ),
            ExpressionKind::Call { function, .. } => {
                let called = names.at(function.location);
                let symbol = called.map(|called| names.symbol(called));

                match (called, symbol) {
                    (Some(called), Some(symbol)) if symbol.is_only_function() => {
                        calls.push((owner, called));
                    }
                    (_, Some(symbol)) if symbol.library.is_some() => {
                        if find_function(&symbol.name).is_none_or(|function| function.waits) {
                            waiting.insert(owner);
                        }
                    }
                    // Una variable puede tener cualquier función.
                    _ => {
                        waiting.insert(owner);
                    }
                }
            }
            _ => {}
        }
    }

    // Quien llama a una función que espera también espera.
    let mut has_changed = true;

    while has_changed {
        has_changed = false;
        for (owner, called) in &calls {
            if waiting.contains(called) {
                has_changed |= waiting.insert(*owner);
            }
        }
    }
    waiting
}

/// El valor de una expresión, si se conoce sin ejecutar.
fn constant(value: &Expression) -> Option<Constant> {
    match &value.kind {
        ExpressionKind::Text(text) => Some(Constant::Text(decode(text))),
        ExpressionKind::Number { value, .. } => Some(Constant::Number(*value)),
        ExpressionKind::Boolean(value) => Some(Constant::Boolean(*value)),
        ExpressionKind::Null => Some(Constant::Null),
        ExpressionKind::Group(inside) => constant(inside),
        ExpressionKind::Sign {
            is_negative,
            operand,
        } => match constant(operand)? {
            Constant::Number(number) => Some(Constant::Number(if *is_negative {
                -number
            } else {
                number
            })),
            _ => None,
        },
        ExpressionKind::Array(elements) => elements
            .iter()
            .map(constant)
            .collect::<Option<Vec<_>>>()
            .map(Constant::Array),
        _ => None,
    }
}
