//! Repite operaciones de `clrs.lib.gui` que ya se hicieron con la 3.0.0 y GTK, y compara lo que da cada una.
//!
//! Cada línea del archivo es una sesión: una lista de operaciones, y cada operación, `[función, argumentos, resultado, avisos]`.

use clrs_vm::gui::{Callback, Datum, Model, Notice, Outcome, Problem, check_arguments};

use clrsc::CompileOptions;

use crate::Program;
use crate::execution::{compile_case, execute};
use crate::json::{Kind, Value, parse};

/// La fecha con la que empieza un `SelectorFecha`: la de cuando se guardaron las operaciones no se compara.
const TODAY: [i32; 3] = [2000, 1, 1];

/// Lo que se conectó a un evento.
struct Connected {
    event: String,
    parameters: usize,
    stops: bool,
}

/// Compara una sesión. Da cuántas operaciones tenía, o la primera distinta.
pub fn compare(line: &str) -> Result<usize, String> {
    let session = parse(line)?;
    let operations = items(&session);
    let mut model = Model::new(None, TODAY, true);
    let mut connected = Vec::new();

    for (at, operation) in operations.iter().enumerate() {
        let [name, arguments, expected, notices] = items(operation) else {
            return Err("una operación no tiene cuatro partes".to_owned());
        };
        let name = name.as_text().unwrap_or_default();
        let (result, told) = perform(&mut model, &mut connected, name, items(arguments));
        let shown = describe(&result);
        let wanted = match expected.get("e") {
            Some(code) => format!("error {}", code.as_text().unwrap_or_default()),
            None => write(&datum(expected.get("v").ok_or("falta el resultado")?)),
        };
        let wanted_notices: Vec<_> = items(notices)
            .iter()
            .map(|notice| write(&datum(notice)))
            .collect();
        let is_today = name == "Obtener" && shown.starts_with("[2000, 1, 1]");

        if (shown != wanted && !is_today) || told != wanted_notices {
            let recent: Vec<_> = operations[at.saturating_sub(12)..=at]
                .iter()
                .map(|operation| write(&datum(operation)))
                .collect();

            return Err(format!(
                "operación {at}\n  3.0.0: {wanted}  {wanted_notices:?}\n  SDK:   {shown}  {told:?}\n  {}",
                recent.join("\n  ")
            ));
        }
    }
    Ok(operations.len())
}

fn perform(
    model: &mut Model,
    connected: &mut Vec<Connected>,
    name: &str,
    arguments: &[Value<'_>],
) -> (Result<Datum, Problem>, Vec<String>) {
    let mut told = Vec::new();
    let result = if name == "Conectar" {
        connect(model, connected, arguments)
    } else {
        let arguments: Vec<_> = arguments.iter().map(datum).collect();

        match model.perform(name, &arguments) {
            Ok(Outcome::Value(value)) => Ok(value),
            Ok(Outcome::Wait(_)) => Ok(Datum::Null),
            Ok(Outcome::Ask(request)) => {
                let is_prevented = request.callbacks.iter().any(|(component, callback)| {
                    let connected = &connected[callback.id as usize];
                    let id = &model.at(*component).id;

                    told.push(notice(&connected.event, id, &request.values));
                    connected.stops
                });

                model.finish_request(&request, is_prevented);
                Ok(Datum::Null)
            }
            Err(problem) => Err(problem),
        }
    };

    for event in model.take_provoked() {
        if let Notice::Event {
            component,
            callback,
            values,
        } = event
            && model.at(component).is_alive
        {
            told.push(notice(
                &connected[callback.id as usize].event,
                &model.at(component).id,
                &values,
            ));
        }
    }
    (result, told)
}

fn connect(
    model: &mut Model,
    connected: &mut Vec<Connected>,
    arguments: &[Value<'_>],
) -> Result<Datum, Problem> {
    let [id, event, callback] = arguments else {
        return Err(Problem::InvalidArgument);
    };
    let (id, event) = (datum(id), datum(event));
    let flag = |at: usize| datum(&items(callback)[at]);
    let own = Connected {
        event: write(&event),
        parameters: match flag(0) {
            Datum::Number(count) => count as usize,
            _ => 0,
        },
        stops: flag(2) == Datum::Boolean(true),
    };

    check_arguments("Conectar", &[id.clone(), event.clone(), Datum::Null])?;
    model.connect(
        &id,
        &event,
        Callback {
            id: u32::try_from(connected.len()).expect("no hay tantas"),
            parameters: own.parameters,
            can_wait: flag(1) == Datum::Boolean(true),
        },
    )?;
    connected.push(own);
    Ok(Datum::Null)
}

/// Un aviso, como lo guarda la 3.0.0: el nombre del evento y todo lo que recibe la función.
fn notice(event: &str, id: &str, values: &[Datum]) -> String {
    let received: Vec<_> = std::iter::once(Datum::Text(id.to_owned()))
        .chain(values.iter().cloned())
        .collect();

    format!("[{event}, {}]", write(&Datum::Array(received)))
}

fn describe(result: &Result<Datum, Problem>) -> String {
    match result {
        Ok(value) => write(value),
        Err(problem) => format!("error {}", problem.code()),
    }
}

fn items<'v, 'a>(value: &'v Value<'a>) -> &'v [Value<'a>] {
    match &value.kind {
        Kind::List(items) => items,
        _ => &[],
    }
}

fn datum(value: &Value<'_>) -> Datum {
    match &value.kind {
        Kind::Plain => match value.raw {
            "null" => Datum::Null,
            "true" => Datum::Boolean(true),
            "false" => Datum::Boolean(false),
            number => Datum::Number(number.parse().unwrap_or(f64::NAN)),
        },
        Kind::Text(text) => Datum::Text(text.to_string()),
        Kind::List(items) => Datum::Array(items.iter().map(datum).collect()),
        // Un resultado, dentro de una operación que se enseña.
        Kind::Object(entries) => {
            Datum::Array(entries.iter().map(|(_, value)| datum(value)).collect())
        }
    }
}

fn write(value: &Datum) -> String {
    match value {
        Datum::Null => "null".to_owned(),
        Datum::Boolean(value) => value.to_string(),
        Datum::Number(number) => number.to_string(),
        Datum::Text(text) => {
            let short: String = text.chars().take(40).collect();

            format!(
                "{short:?}{}",
                if short.len() < text.len() {
                    format!("…{}", text.len())
                } else {
                    String::new()
                }
            )
        }
        Datum::Array(items) => format!(
            "[{}]",
            items.iter().map(write).collect::<Vec<_>>().join(", ")
        ),
    }
}

/// Ejecuta un programa guardado y compara lo que hace con lo que hizo la 3.0.0 con GTK.
pub fn compare_program(line: &str) -> Result<(), String> {
    let saved = parse(line)?;
    let text = |name| {
        saved
            .get(name)
            .and_then(Value::as_text)
            .ok_or_else(|| format!("falta «{name}»"))
    };
    let program = Program {
        files: vec![("/programa.clrs".into(), text("source")?.into())],
        is_fragment: false,
        input: "".into(),
        session: None,
    };
    let compiled = compile_case(&program, CompileOptions::default()).ok_or("no compila")?;
    let result = execute(&program, &compiled, None);
    let status = saved.get("status").map(|status| write(&datum(status)));
    let got = [
        result.status.to_string(),
        // Al grabarlo se quitaron los saltos de los extremos.
        result.output.trim().to_owned(),
        result.error.trim().to_owned(),
    ];
    let wanted = [
        status.unwrap_or_default(),
        text("output")?.trim().to_owned(),
        text("error")?.to_owned(),
    ];

    if got == wanted {
        Ok(())
    } else {
        Err(format!(
            "{}:\n  3.0.0: {}\n  SDK:   {}\n{}",
            text("name")?,
            wanted.join(" | "),
            got.join(" | "),
            text("source")?
        ))
    }
}
