//! Cuánto cuesta una llamada: los pasos que da y lo que trabajan las bibliotecas mientras tanto.
//!
//! Con esto se comprueba el analizador de complejidad de la extensión, que calcula el costo sin ejecutar nada.

use std::io;

use clrs::json::{self, quote};
use clrs_vm::{
    Console, DebugControl, DebugOrder, Environment, Following, StepKind, TraceEvent, TraceStep,
};
use clrsc::{CompileOptions, Sources};

/// Cuántas llamadas puede haber a medias, si no se pide otra cosa. Con más, el programa se quedaría sin sitio.
const MAXIMUM_DEPTH: u64 = 90_000;

/// Lo que hay que medir.
struct Request<'a> {
    /// El programa. La última llamada de su parte principal es la que se mide, y lo que escribe después es su resultado.
    source: &'a str,
    /// Hasta cuánto se mide. Un programa que lo pasa se detiene: puede no terminar nunca.
    budget: u64,
    /// Cuántas llamadas puede haber a medias.
    depth: u64,
    /// Una función del programa. Sólo cuenta lo que ocurre entre sus dos primeras llamadas.
    marker: Option<&'a str>,
}

/// Lo que se ha contado.
#[derive(Default, Clone, Copy)]
struct Counts {
    steps: u64,
    work: u64,
}

/// Por qué se dejó de medir.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Exhausted {
    Budget,
    Depth,
}

struct Meter<'a> {
    request: &'a Request<'a>,
    /// El nombre de cada función, por su número de texto.
    names: &'a [String],
    now: Counts,
    /// Dónde empezó la llamada que se mide.
    start: Counts,
    /// Lo contado al terminar. Nada, mientras no termina.
    end: Option<Counts>,
    marks: Vec<Counts>,
    depth: u64,
    exhausted: Option<Exhausted>,
}

impl Meter<'_> {
    fn add(&mut self, step: &TraceStep) {
        self.now.work = step.work;
        match step.kind {
            StepKind::Statement => self.now.steps += 1,
            StepKind::Enter(call) => {
                if call.parent.is_none() {
                    self.start = self.now;
                    self.end = None;
                    self.marks.clear();
                }
                if self.request.marker == Some(self.names[call.function.0 as usize].as_str()) {
                    self.marks.push(self.now);
                }
                self.depth += 1;
                if self.depth > self.request.depth {
                    self.exhausted.get_or_insert(Exhausted::Depth);
                }
            }
            StepKind::Leave(call) => {
                self.depth -= 1;
                if call.parent.is_none() {
                    self.end = Some(self.now);
                }
            }
            StepKind::Dialog(_) | StepKind::Idle => {}
        }

        let spent = self.now.steps - self.start.steps + self.now.work - self.start.work;

        if self.end.is_none() && spent > self.request.budget {
            self.exhausted.get_or_insert(Exhausted::Budget);
        }
    }

    fn total(&self) -> Counts {
        let end = self.end.unwrap_or(self.now);
        let (start, end) = match (self.request.marker, self.marks.as_slice()) {
            (None, _) => (self.start, end),
            (Some(_), []) => (end, end),
            (Some(_), [start]) => (*start, end),
            (Some(_), [start, end, ..]) => (*start, *end),
        };

        Counts {
            steps: end.steps - start.steps,
            work: end.work - start.work,
        }
    }
}

/// Guarda lo que escribe el programa. No tiene entrada.
#[derive(Default)]
struct Written(Vec<String>);

impl Console for Written {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        self.0.push(line.to_owned());
        Ok(())
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(None)
    }
}

/// Un programa de un solo archivo.
struct Alone;

impl Sources for Alone {
    fn find(&self, _: &str) -> Option<String> {
        None
    }

    fn read(&self, _: &str) -> io::Result<String> {
        Err(io::ErrorKind::NotFound.into())
    }
}

/// Mide lo que se pide en una línea de JSON, y lo cuenta en otra.
pub fn measure(line: &str) -> Result<String, String> {
    let request = json::parse(line)?;
    let text = |key: &str| request.get(key).and_then(json::Value::as_text);
    let number = |key: &str| request.get(key).and_then(|value| value.raw.parse().ok());

    Ok(run(&Request {
        source: text("source").ok_or("falta el programa")?,
        budget: number("budget").ok_or("falta hasta cuánto se mide")?,
        depth: number("depth").unwrap_or(MAXIMUM_DEPTH),
        marker: text("marker"),
    }))
}

fn run(request: &Request<'_>) -> String {
    let options = CompileOptions {
        steps: true,
        ..CompileOptions::default()
    };
    let program = match clrsc::compile("programa.clrs", request.source, &Alone, options) {
        Ok(program) => program,
        Err(errors) => {
            let message = errors.first().map_or("", |error| error.message.as_str());

            return answer("error", Counts::default(), &[], message);
        }
    };
    let control = DebugControl::new(Vec::new(), false);
    let mut meter = Meter {
        request,
        names: &program.texts,
        now: Counts::default(),
        start: Counts::default(),
        end: None,
        marks: Vec::new(),
        depth: 0,
        exhausted: None,
    };
    let mut written = Written::default();
    let result = clrs_vm::run(
        &program,
        Environment {
            following: Some(Following {
                listen: &mut |event| {
                    if let TraceEvent::Step(step) = event {
                        let was_exhausted = meter.exhausted.is_some();

                        meter.add(&step);
                        if meter.exhausted.is_some() && !was_exhausted {
                            control.send(DebugOrder::Terminate);
                        }
                    }
                },
                limit: usize::MAX,
                control: Some(&control),
            }),
            ..Environment::new(&mut written)
        },
    );
    let counts = meter.total();

    match (meter.exhausted, result) {
        (Some(Exhausted::Budget), _) => answer("budget", counts, &written.0, ""),
        (Some(Exhausted::Depth), _) => answer("depth", counts, &written.0, ""),
        (None, Ok(_)) => answer("returned", counts, &written.0, ""),
        (None, Err(error)) => answer("error", counts, &written.0, &error.message),
    }
}

fn answer(status: &str, counts: Counts, written: &[String], error: &str) -> String {
    let lines: Vec<_> = written.iter().map(|line| quote(line)).collect();

    format!(
        "{{\"status\":\"{status}\",\"steps\":{},\"work\":{},\"written\":[{}],\"error\":{}}}",
        counts.steps,
        counts.work,
        lines.join(","),
        quote(error)
    )
}
