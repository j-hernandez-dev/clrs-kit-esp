//! Lo que se cuenta de un programa además de lo que hay en DAP: por dónde pasa y cómo terminan sus pruebas. Lo usan los diagramas y el
//! panel de pruebas de la extensión.
//!
//! Un lugar es `[archivo, línea, columna, última línea, última columna]`. El archivo es su posición en la lista que se envía al
//! empezar, y las líneas y las columnas empiezan siempre en 1.

use std::collections::HashMap;
use std::time::Duration;

use bytecode::{Place, PointKind, Program};
use clrs_vm::{CallStep, StepKind, TestCase, TestResult, TestStatus, TraceStep};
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
    /// De qué parte del programa fue la última instrucción.
    activity: u32,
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
        let place = optional(step.place, |place| {
            self.places
                .entry(place)
                .or_insert_with(|| {
                    self.new_places.push(place_json(place));
                    next
                })
                .to_string()
        });
        let describe = |kind: &str, more: Vec<String>| {
            list(
                [place.clone(), quote(kind), step.activity.to_string()]
                    .into_iter()
                    .chain(more),
            )
        };
        // Su función, su número y el de la que la hizo.
        let call = |call: CallStep| {
            vec![
                quote(&program.texts[call.function.0 as usize]),
                call.frame.to_string(),
                optional(call.parent, |parent| parent.to_string()),
            ]
        };

        self.steps.push(match step.kind {
            StepKind::Statement if step.activity == self.activity => place,
            StepKind::Statement => describe("statement", Vec::new()),
            StepKind::Enter(started) => describe("enter", call(started)),
            StepKind::Leave(ended) => describe("return", call(ended)),
            StepKind::Dialog(function) => describe("wait", vec![quote(function)]),
            StepKind::Idle => describe("idle", Vec::new()),
        });
        // Lo que se espera no cambia de parte: después puede seguir la misma.
        if !matches!(step.kind, StepKind::Dialog(_) | StepKind::Idle) {
            self.activity = step.activity;
        }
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

#[cfg(test)]
mod tests {
    use bytecode::{Place, Program, TextId};
    use clrs_vm::{CallStep, StepKind, TraceStep};

    use super::Steps;

    #[test]
    fn each_step_says_what_changes_from_the_last_one() {
        let program = Program {
            texts: vec!["Cambiar".to_owned()],
            ..Program::default()
        };
        let call = CallStep {
            function: TextId(0),
            frame: 4,
            parent: None,
        };
        let mut steps = Steps::default();

        for (line, activity, kind) in [
            (Some(1), 0, StepKind::Statement),
            (Some(2), 0, StepKind::Dialog("AbrirArchivo")),
            (Some(8), 1, StepKind::Enter(call)),
            (Some(9), 1, StepKind::Statement),
            (Some(8), 1, StepKind::Leave(call)),
            // Lo que se espera no es de la parte que acaba de terminar.
            (Some(2), 0, StepKind::Dialog("AbrirArchivo")),
            (Some(3), 0, StepKind::Statement),
            (None, 0, StepKind::Idle),
        ] {
            let place = line.map(|line| Place {
                start_line: line,
                ..Place::default()
            });

            steps.add(
                &program,
                &TraceStep {
                    place,
                    activity,
                    kind,
                    work: 0,
                },
            );
        }

        assert!(
            steps.take().ends_with(
                r#""steps":[0,[1,"wait",0,"AbrirArchivo"],[2,"enter",1,"Cambiar",4,null],3,[2,"return",1,"Cambiar",4,null],[1,"wait",0,"AbrirArchivo"],[4,"statement",0],[null,"idle",0]],"isTruncated":false}"#
            )
        );
    }
}
