//! Las llamadas a la biblioteca gráfica: los datos que se conocen sin ejecutar y las funciones que atienden
//! eventos.

use std::collections::HashSet;

use catalogo::gui::{CONNECT, Event, METER, Moment, SET_THEME, events_named};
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
                (_, SET_THEME) => Code::GuiTheme,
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

    // El rango de un campo numérico, de un deslizador o de un medidor.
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

    if let (Some(minimum), Some(maximum)) = (number("minimo"), number("maximo")) {
        // Un medidor sin rango no puede mostrar ningún nivel.
        let problem = if function.name == METER && minimum >= maximum {
            Some("El mínimo de un Medidor debe ser menor que su máximo.")
        } else if minimum > maximum {
            Some("El mínimo no puede superar al máximo del rango GUI.")
        } else {
            None
        };

        if let Some(problem) = problem {
            errors.push(Error::new(Code::GuiArgument, problem, place));
        }
    }
}

/// Una función que atiende un evento.
struct Callback {
    symbol: SymbolId,
    place: Location,
    /// Los eventos con ese nombre, si se conoce sin ejecutar. Lo que dan depende del componente.
    events: Vec<&'static Event>,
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
    let events = match constant(event) {
        Some(Constant::Text(name)) => events_named(&name),
        _ => Vec::new(),
    };

    // De una repetida, la última es la que cuenta.
    let declaration = usages
        .functions
        .iter()
        .rfind(|declared| names.at(declared.name.location) == Some(symbol));

    if let Some(declaration) = declaration
        && let Some(problem) = explain_parameters(declaration, &events)
    {
        errors.push(Error::new(Code::GuiCallbackParameters, problem, place));
    }

    Some(Callback {
        symbol,
        place,
        events,
    })
}

/// Una función puede declarar menos parámetros, si no le interesa todo lo que da el evento; con más, los
/// últimos no tendrían ningún valor.
fn explain_parameters(function: &Function, events: &[&Event]) -> Option<String> {
    let count = function.parameters.len();
    // Además de lo suyo, todos dan el identificador del componente.
    let given = events.iter().map(|event| event.gives.len() + 1).max()?;
    let first = events[0];

    if count <= given {
        return None;
    }

    let values = if given == 1 {
        "1 valor".to_owned()
    } else {
        format!("{given} valores")
    };
    let names = if events.iter().all(|event| event.gives == first.gives) {
        format!(": {}", [&["id"], first.gives].concat().join(", "))
    } else {
        String::new()
    };

    Some(format!(
        "«{}» tiene {count} parámetros, y el evento «{}» sólo da {values}{names}.",
        function.name.text, first.name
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
        .filter_map(|callback| Some((callback, *callback.events.first()?)))
        .filter(|(_, event)| event.moment == Moment::Response)
        .collect();

    if immediate.is_empty() {
        return;
    }

    let waiting = functions_that_wait(names, usages, false);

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

/// Cuándo deja un programa con ventanas que se atienda lo que ocurre en ellas.
///
/// Lo que hace en sus componentes puede provocar eventos. Se atienden después de cada llamada, menos dentro de una función que
/// responde a otro evento en el acto.
#[derive(Debug, Default)]
pub(crate) struct Pace {
    /// Las funciones que pueden tener que esperar a una persona o al disco.
    pub waiting: HashSet<SymbolId>,
    /// Las que responden en el acto, y las que llaman.
    immediate: HashSet<SymbolId>,
    /// Las que usan la biblioteca o esperan. En las demás no se atiende nada: sólo calculan.
    active: HashSet<SymbolId>,
}

impl Pace {
    /// El de un programa que usa la biblioteca.
    pub fn find(names: &Names<'_>, usages: &Usages<'_>) -> Self {
        let waiting = functions_that_wait(names, usages, false);
        let calls = own_calls(names, usages);
        let mut immediate = HashSet::new();
        let mut pending: Vec<_> = usages
            .calls
            .iter()
            .filter_map(|usage| match &usage.expression.kind {
                ExpressionKind::Call {
                    function,
                    arguments,
                } if is_function(names, function, CONNECT) => names.at(arguments.get(2)?.location),
                _ => None,
            })
            .filter(|symbol| !waiting.contains(symbol))
            .collect();

        while let Some(symbol) = pending.pop() {
            if immediate.insert(symbol) {
                pending.extend(
                    calls
                        .iter()
                        .filter(|(owner, _)| *owner == symbol)
                        .map(|(_, called)| *called),
                );
            }
        }
        Self {
            active: functions_that_wait(names, usages, true),
            waiting,
            immediate,
        }
    }

    /// Si en una función se atiende lo que ocurre después de cada llamada.
    pub fn attends(&self, function: SymbolId) -> bool {
        self.active.contains(&function) && !self.immediate.contains(&function)
    }

    /// Si después de llamar a una función del programa se atiende lo que ocurrió.
    pub fn follows(&self, called: SymbolId) -> bool {
        !self.immediate.contains(&called)
    }
}

/// Las funciones del programa a las que llama cada una. A un método, a cualquiera de los que se llaman así.
fn own_calls(names: &Names<'_>, usages: &Usages<'_>) -> Vec<(SymbolId, SymbolId)> {
    let symbol_of = |function: &Function| names.at(function.name.location);
    let mut calls = Vec::new();

    for usage in usages.calls.iter().chain(&usages.method_calls) {
        let Some(owner) = usage.owner.and_then(symbol_of) else {
            continue;
        };

        match &usage.expression.kind {
            ExpressionKind::MethodCall { method, .. } => calls.extend(
                names
                    .methods
                    .iter()
                    .filter(|own| own.name == method.text)
                    .map(|own| (owner, own.symbol)),
            ),
            ExpressionKind::Call { function, .. } => calls.extend(
                names
                    .at(function.location)
                    .filter(|&called| names.symbol(called).is_only_function())
                    .map(|called| (owner, called)),
            ),
            _ => {}
        }
    }
    calls
}

/// Las funciones del programa que pueden tener que esperar: leen de la consola, usan archivos o diálogos, o
/// llaman a otras que lo hacen o que no se sabe cuáles son. Con `or_uses_gui`, también las que usan la biblioteca gráfica.
fn functions_that_wait(
    names: &Names<'_>,
    usages: &Usages<'_>,
    or_uses_gui: bool,
) -> HashSet<SymbolId> {
    let symbol_of = |function: &Function| names.at(function.name.location);
    let mut waiting: HashSet<_> = usages
        .readers
        .iter()
        .filter_map(|function| symbol_of(function))
        .collect();
    let calls = own_calls(names, usages);

    for function in &usages.functions {
        let Some(symbol) = symbol_of(function) else {
            continue;
        };

        if !names.symbol(symbol).is_only_function() {
            waiting.insert(symbol);
        }
    }

    for usage in &usages.calls {
        let ExpressionKind::Call { function, .. } = &usage.expression.kind else {
            continue;
        };
        let symbol = names
            .at(function.location)
            .map(|called| names.symbol(called));
        let may_wait = match symbol {
            Some(symbol) if symbol.is_only_function() => false,
            Some(symbol) if symbol.library.is_some() => {
                (or_uses_gui && symbol.library == Some(Library::Gui))
                    || find_function(&symbol.name).is_none_or(|function| function.waits)
            }
            // Una variable puede tener cualquier función.
            _ => true,
        };

        if may_wait && let Some(owner) = usage.owner.and_then(symbol_of) {
            waiting.insert(owner);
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
