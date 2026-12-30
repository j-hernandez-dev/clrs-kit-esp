//! Lo que se cuenta de un programa además de lo que hay en DAP: por dónde pasa y cómo terminan sus pruebas. Lo usan los diagramas y el
//! panel de pruebas de la extensión.
//!
//! Un lugar es `[archivo, línea, columna, última línea, última columna]`. El archivo es su posición en la lista que se envía al
//! empezar, y las líneas y las columnas empiezan siempre en 1.

use std::collections::HashMap;
use std::time::Duration;

use bytecode::{Place, PointKind, Program};
use clrs_vm::{TestCase, TestResult, TestStatus, TraceStep};
use clrsc::{Detail, Location};

use super::launch::Reports;
use super::sources::Sources;
use crate::json::{Object, list, quote};
use crate::style::Status;

/// Los pasos que faltan por enviar. Un ciclo repite los mismos lugares miles de veces: cada uno se envía sólo la primera, y un paso es
/// su posición.
#[derive(Default)]
pub struct Steps {
    places: HashMap<Place, usize>,
    /// Los que todavía no se enviaron.
    new_places: Vec<String>,
    steps: Vec<String>,
    is_truncated: bool,
}

impl Reports {
    /// Si se pide alguno.
    pub const fn any(self) -> bool {
        self.results || self.coverage || self.steps
    }
}

impl Steps {
    pub fn add(&mut self, program: &Program, step: &TraceStep) {
        let next = self.places.len();
        let place = *self.places.entry(step.place).or_insert_with(|| {
            self.new_places.push(place_json(step.place));
            next
        });

        self.steps.push(match step.flow {
            None => place.to_string(),
            // El principio o el final de una llamada: su función, su número y el de la que la hizo.
            Some(flow) => list([
                place.to_string(),
                quote(if flow.is_start { "enter" } else { "return" }),
                quote(&program.texts[flow.function.0 as usize]),
                flow.frame.to_string(),
                optional(flow.parent, |parent| parent.to_string()),
            ]),
        });
    }

    /// Ya no se anotan más.
    pub const fn truncate(&mut self) {
        self.is_truncated = true;
    }

    pub const fn is_empty(&self) -> bool {
        self.steps.is_empty() && !self.is_truncated
    }

    /// Los que faltan por enviar.
    pub fn take(&mut self) -> String {
        Object::new()
            .list("places", self.new_places.drain(..))
            .list("steps", self.steps.drain(..))
            .field(
                "isTruncated",
                std::mem::take(&mut self.is_truncated).to_string(),
            )
            .end()
    }
}

/// Lo primero que se cuenta: los archivos y, si se mide la cobertura, las partes del programa.
pub fn started(sources: &Sources, program: &Program, reports: Reports) -> String {
    let points = program.points.iter().map(|point| {
        list([
            quote(match point.kind {
                PointKind::Statement => "statement",
                PointKind::Branch => "branch",
                PointKind::Loop => "loop",
                PointKind::Function => "function",
            }),
            optional(point.name, |name| quote(&program.texts[name.0 as usize])),
            place_json(point.place),
        ])
    });

    Object::new()
        .list("files", sources.paths().map(quote))
        .optional("points", reports.coverage.then(|| list(points)))
        .end()
}

pub fn test_started(name: &str, case: Option<&TestCase>) -> String {
    Object::new()
        .text("name", name)
        .field("case", optional(case, case_json))
        .end()
}

pub fn test_finished(program: &Program, result: &TestResult, reports: Reports) -> String {
    let status = match result.status {
        TestStatus::Passed => "passed",
        TestStatus::Failed => "failed",
        TestStatus::Errored => "errored",
        TestStatus::TimedOut => "timed-out",
        TestStatus::Skipped => "skipped",
    };
    // De cada parte por la que pasó, cuántas veces. De una condición, cuántas se cumplió y cuántas no.
    let coverage = reports.coverage.then(|| {
        optional(result.coverage.as_ref(), |counts| {
            list(
                counts
                    .iter()
                    .map(|own| format!("[{},{},{}]", own.point.0, own.count, own.unmet)),
            )
        })
    });
    let steps = reports.steps.then(|| {
        optional(result.steps.as_ref(), |own| {
            let mut steps = Steps::default();

            for step in &own.steps {
                steps.add(program, step);
            }
            if own.is_truncated {
                steps.truncate();
            }
            steps.take()
        })
    });

    Object::new()
        .text("name", &result.name)
        .text("title", &result.title)
        .field("case", optional(result.case.as_ref(), case_json))
        .text("status", status)
        .field("message", optional(result.message.as_deref(), quote))
        .field("place", optional(result.place, place_json))
        .text("output", &result.output)
        .field("duration", milliseconds(result.duration))
        .optional("coverage", coverage)
        .optional("steps", steps)
        .end()
}

/// Lo último que se cuenta: cómo terminó.
pub fn finished(status: Status) -> String {
    let status = match status {
        Status::Correct => "correct",
        Status::Cancelled => "cancelled",
        Status::Error | Status::NotRun => "error",
    };

    Object::new().text("status", status).end()
}

/// Por qué no se pudo ejecutar un programa. Sólo se cuenta si tiene pruebas.
pub fn problems(details: &[Detail]) -> String {
    Object::new()
        .list(
            "problems",
            details.iter().map(|detail| {
                Object::new()
                    .text("message", &detail.message)
                    .field("place", location_json(detail.location))
                    .end()
            }),
        )
        .end()
}

fn case_json(case: &TestCase) -> String {
    Object::new()
        .field("index", case.index.to_string())
        .text("name", &case.name)
        .end()
}

fn place_json(place: Place) -> String {
    format!(
        "[{},{},{},{},{}]",
        place.file, place.start_line, place.start_column, place.end_line, place.end_column
    )
}

/// Lo mismo, de un lugar que da el compilador.
fn location_json(place: Location) -> String {
    format!(
        "[{},{},{},{},{}]",
        place.file.index(),
        place.start_line,
        place.start_column,
        place.end_line,
        place.end_column
    )
}

fn milliseconds(time: Duration) -> String {
    format!("{:.3}", time.as_secs_f64() * 1000.0)
}

fn optional<T>(value: Option<T>, write: impl FnOnce(T) -> String) -> String {
    value.map_or_else(|| "null".to_owned(), write)
}
