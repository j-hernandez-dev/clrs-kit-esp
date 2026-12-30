//! Los pasos de un programa y las paradas de una sesión de depuración, escritos como los de la 3.0.0.

use std::cell::RefCell;

use bytecode::Place;
use clrs_vm::{
    Breakpoint, CallStep, DebugControl, DebugOrder, Following, PROGRAM_STEPS, ShownState,
    ShownVariable, StepKind, StopReason, TraceEvent, TraceStep,
};
use clrsc::{CompileOptions, WatchSource, read_watch};

use crate::Program;
use crate::execution::{compile_case, execute};
use clrs::json::{Kind, Value, quote};

/// Lo que pide quien depura.
#[derive(Debug, Default)]
pub struct Session {
    stops_on_entry: bool,
    orders: Vec<DebugOrder>,
    breakpoints: Vec<Requested>,
}

/// Un punto de interrupción, como se escribió.
#[derive(Debug)]
struct Requested {
    id: u32,
    line: u32,
    file: Option<String>,
    condition: Option<String>,
    hits: Option<String>,
    message: Option<String>,
}

const FOLLOWED: CompileOptions = CompileOptions {
    tests: false,
    coverage: false,
    steps: true,
};

impl Session {
    /// La sesión de un caso.
    pub fn read(value: &Value<'_>) -> Result<Self, String> {
        let list = |key: &str| match value.get(key).map(|list| &list.kind) {
            Some(Kind::List(items)) => Ok(items.as_slice()),
            _ => Err(format!("falta «{key}» en la sesión")),
        };

        Ok(Self {
            stops_on_entry: value
                .get("stopOnEntry")
                .is_some_and(|flag| flag.raw == "true"),
            orders: list("orders")?
                .iter()
                .map(|order| match order.as_text() {
                    Some("continue") => Ok(DebugOrder::Continue),
                    Some("stepIn") => Ok(DebugOrder::StepIn),
                    Some("stepOver") => Ok(DebugOrder::StepOver),
                    Some("stepOut") => Ok(DebugOrder::StepOut),
                    Some("pause") => Ok(DebugOrder::Pause),
                    Some("terminate") => Ok(DebugOrder::Terminate),
                    _ => Err(format!("orden desconocida: {}", order.raw)),
                })
                .collect::<Result<_, _>>()?,
            breakpoints: list("breakpoints")?
                .iter()
                .map(|point| {
                    let number = |key: &str| {
                        point
                            .get(key)
                            .and_then(|number| number.raw.parse().ok())
                            .ok_or_else(|| format!("falta «{key}» en un punto de interrupción"))
                    };
                    let text = |key: &str| Some(point.get(key)?.as_text()?.to_owned());

                    Ok(Requested {
                        id: number("id")?,
                        line: number("line")?,
                        file: text("file"),
                        condition: text("condition"),
                        hits: text("hitCondition"),
                        message: text("logMessage"),
                    })
                })
                .collect::<Result<_, String>>()?,
        })
    }
}

/// Los pasos de un programa, en JSON. Nada, si no se puede ejecutar.
pub fn steps_json(program: &Program<'_>) -> Option<String> {
    let compiled = compile_case(program, FOLLOWED)?;
    let mut events = Vec::new();
    let result = execute(
        program,
        &compiled,
        Some(Following {
            listen: &mut |event| events.push(event),
            limit: PROGRAM_STEPS,
            control: None,
        }),
    );
    let mut written: Vec<_> = events
        .iter()
        .map(|event| match event {
            TraceEvent::Step(step) => step_json(&compiled, step),
            _ => "[\"truncated\"]".to_owned(),
        })
        .collect();

    // Seguir un programa no puede cambiar lo que hace.
    if Some(&result) != execute_normally(program).as_ref() {
        written.push("[\"no hace lo mismo sin seguirlo\"]".to_owned());
    }
    written.push(end_json(result.status));
    Some(list(written))
}

fn execute_normally(program: &Program<'_>) -> Option<crate::execution::RunResult> {
    let compiled = compile_case(program, CompileOptions::default())?;

    Some(execute(program, &compiled, None))
}

fn end_json(status: u8) -> String {
    format!(
        "[\"end\",\"{}\"]",
        if status == 0 { "correct" } else { "error" }
    )
}

/// Lo que pasa al depurar un programa, en JSON.
pub fn stops_json(program: &Program<'_>, session: &Session) -> Option<String> {
    let compiled = compile_case(program, FOLLOWED)?;
    let is_own = |name: &str| {
        compiled
            .functions
            .iter()
            .any(|function| compiled.texts[function.name.0 as usize] == name)
    };
    let mut problems = Vec::new();
    let mut breakpoints = Vec::new();

    for point in &session.breakpoints {
        let watch = read_watch(
            WatchSource {
                condition: point.condition.as_deref(),
                hits: point.hits.as_deref(),
                message: point.message.as_deref(),
            },
            &is_own,
        );
        let file = point.file.as_ref().map_or(0, |path| {
            compiled
                .files
                .iter()
                .position(|name| path.strip_prefix("/p/") == Some(name))
                .expect("el archivo es del programa")
        });

        match watch {
            Ok(watch) => {
                problems.push("null".to_owned());
                breakpoints.push(Breakpoint {
                    id: point.id,
                    file: u32::try_from(file).expect("no son tantos"),
                    line: point.line,
                    watch,
                });
            }
            Err(problem) => problems.push(quote(&problem)),
        }
    }

    let control = DebugControl::new(breakpoints, session.stops_on_entry);
    let mut orders = session.orders.iter().copied();
    let events = RefCell::new(Vec::new());
    let result = execute(
        program,
        &compiled,
        Some(Following {
            listen: &mut |event| match event {
                TraceEvent::Step(_)
                | TraceEvent::Truncated
                | TraceEvent::Continued
                | TraceEvent::Output(_) => {}
                TraceEvent::Message {
                    breakpoint,
                    is_error,
                    text,
                    place,
                } => events.borrow_mut().push(format!(
                    "[\"output\",{breakpoint},\"{}\",{},{}]",
                    if is_error { "stderr" } else { "console" },
                    quote(&(text + "\n")),
                    place_json(&compiled, place)
                )),
                TraceEvent::Stopped(stop) => {
                    let reason = match stop.reason {
                        StopReason::Entry => "entry",
                        StopReason::Pause => "pause",
                        StopReason::Breakpoint => "breakpoint",
                        StopReason::Step => "step",
                    };
                    let points: Vec<_> = stop.breakpoints.iter().map(u32::to_string).collect();

                    events.borrow_mut().push(format!(
                        "[\"stopped\",\"{reason}\",{},[{}],{},{}]",
                        place_json(&compiled, stop.place),
                        points.join(","),
                        stop.message.as_deref().map_or("null".to_owned(), quote),
                        state_json(&compiled, &stop.state)
                    ));
                    control.send(orders.next().unwrap_or_else(|| {
                        control.set_breakpoints(Vec::new());
                        DebugOrder::Continue
                    }));
                }
            },
            limit: PROGRAM_STEPS,
            control: Some(&control),
        }),
    );
    let mut events = events.into_inner();

    events.push(if result.is_cancelled {
        "[\"end\",\"cancelled\"]".to_owned()
    } else {
        end_json(result.status)
    });
    Some(format!(
        "{{\"problems\":{},\"events\":{}}}",
        list(problems),
        list(events)
    ))
}

fn list(items: Vec<String>) -> String {
    format!("[{}]", items.join(","))
}

/// El archivo de un lugar, si no es el principal.
pub fn file_name(program: &bytecode::Program, place: Place) -> Option<&str> {
    (place.file > 0)
        .then(|| program.files.get(place.file as usize))
        .flatten()
        .map(String::as_str)
}

pub fn place_json(program: &bytecode::Program, place: Place) -> String {
    format!(
        "[{},{},{},{},{}]",
        file_name(program, place).map_or("null".to_owned(), quote),
        place.start_line,
        place.start_column,
        place.end_line,
        place.end_column
    )
}

pub fn step_json(program: &bytecode::Program, step: &TraceStep) -> String {
    let place = step
        .place
        .map_or("null".to_owned(), |place| place_json(program, place));
    let call = |kind: &str, call: CallStep| {
        format!(
            "[\"{kind}\",{},{},{},{place}]",
            quote(&program.texts[call.function.0 as usize]),
            call.frame,
            call.parent
                .map_or("null".to_owned(), |parent| parent.to_string()),
        )
    };

    match step.kind {
        StepKind::Statement => place,
        StepKind::Enter(started) => call("enter", started),
        StepKind::Leave(ended) => call("return", ended),
        StepKind::Dialog(function) => format!("[\"wait\",{},{place}]", quote(function)),
        StepKind::Idle => "[\"idle\"]".to_owned(),
    }
}

fn variables_json(variables: &[ShownVariable]) -> String {
    list(variables.iter().map(variable_json).collect())
}

fn variable_json(variable: &ShownVariable) -> String {
    format!(
        "[{},{},{},{},{},{}]",
        quote(&variable.name),
        quote(&variable.kind),
        quote(&variable.value),
        variable.is_indexed,
        variable
            .target
            .map_or("null".to_owned(), |target| target.to_string()),
        variables_json(&variable.children)
    )
}

fn state_json(program: &bytecode::Program, state: &ShownState) -> String {
    let place =
        |place: Option<Place>| place.map_or("null".to_owned(), |place| place_json(program, place));
    let frames = state
        .frames
        .iter()
        .map(|frame| {
            format!(
                "[{},{},{},{},{}]",
                frame.id,
                quote(&frame.name),
                place(Some(frame.place)),
                variables_json(&frame.parameters),
                variables_json(&frame.locals)
            )
        })
        .collect();
    let memory = state.memory.as_ref().map_or("null".to_owned(), |memory| {
        let contents = memory
            .contents
            .iter()
            .map(|content| {
                format!(
                    "[{},{}]",
                    content.is_indexed,
                    variables_json(&content.items)
                )
            })
            .collect();

        format!("[{},{}]", variables_json(&memory.variables), list(contents))
    });

    format!(
        "[{},{},{},{memory}]",
        place(state.place),
        variables_json(&state.variables),
        list(frames)
    )
}
