//! Lo que da cada prueba de un archivo, y por dónde pasó, para compararlo con la 3.0.0.

use std::time::Duration;

use bytecode::{Place, PointKind};
use clrs_vm::{TestEvent, TestResult, TestSettings, TestStatus, TestSteps, run_tests};
use clrsc::CompileOptions;

use crate::execution::{Folder, compile_case};
use crate::following::{file_name, place_json, step_json};
use crate::json::quote;
use crate::{Program, fingerprint};

/// Lo que puede tardar cada paso. Es menos de lo normal, para no esperar a los que no terminan.
const STEP_LIMIT: Duration = Duration::from_millis(2500);

/// Los resultados de las pruebas de un programa, en JSON. Nada, si su archivo no es de pruebas o tiene errores.
pub fn tests_json(program: &Program<'_>) -> Option<String> {
    if !catalogo::testing::is_test_file(&program.files[0].0) {
        return None;
    }

    let compiled = compile_case(
        program,
        CompileOptions {
            tests: true,
            coverage: true,
            steps: true,
        },
    )?;
    let folder = Folder::for_program(&compiled);
    let settings = TestSettings {
        folder: folder.as_ref().map(|folder| folder.0.clone()),
        step_limit: STEP_LIMIT,
        records_steps: true,
        ..TestSettings::default()
    };
    // Su orden depende de cómo se genera el programa, y no significa nada.
    let mut order: Vec<_> = (0..compiled.points.len()).collect();
    let mut results = Vec::new();

    order.sort_by_key(|&index| {
        let point = &compiled.points[index];

        (key(&compiled, point.place), kind_name(point.kind))
    });

    let mut positions = vec![0; order.len()];

    for (position, &index) in order.iter().enumerate() {
        positions[index] = position;
    }

    run_tests(&compiled, &settings, &mut |event| {
        if let TestEvent::Finished(result) = event {
            results.push(result_json(&compiled, &positions, &result));
        }
    })
    .ok()?;

    // Sin ninguna prueba, la 3.0.0 no compila el programa.
    if results.is_empty() {
        order.clear();
    }

    let points: Vec<_> = order
        .into_iter()
        .map(|index| {
            let point = &compiled.points[index];
            let name = point.name.map_or("null".to_owned(), |name| {
                quote(&compiled.texts[name.0 as usize])
            });

            format!(
                "[\"{}\",{name},{}]",
                kind_name(point.kind),
                place_json(&compiled, point.place)
            )
        })
        .collect();

    Some(format!(
        "{{\"points\":[{}],\"results\":[{}]}}",
        points.join(","),
        results.join(",")
    ))
}

/// Primero su archivo, por su nombre: cada uno los numera a su manera.
fn key(program: &bytecode::Program, place: Place) -> (&str, u32, u32, u32, u32) {
    (
        file_name(program, place).unwrap_or_default(),
        place.start_line,
        place.start_column,
        place.end_line,
        place.end_column,
    )
}

const fn kind_name(kind: PointKind) -> &'static str {
    match kind {
        PointKind::Statement => "statement",
        PointKind::Branch => "branch",
        PointKind::Loop => "loop",
        PointKind::Function => "function",
    }
}

/// Cuántos pasos dio y su huella: son demasiados para guardarlos.
fn steps_json(program: &bytecode::Program, steps: &TestSteps) -> String {
    let list: Vec<_> = steps
        .steps
        .iter()
        .map(|step| step_json(program, step))
        .collect();

    quote(&format!(
        "{}{} {}",
        list.len(),
        if steps.is_truncated { "+" } else { "" },
        fingerprint(&format!("[{}]", list.join(",")))
    ))
}

fn result_json(program: &bytecode::Program, positions: &[usize], result: &TestResult) -> String {
    let null = || "null".to_owned();
    let (index, name) = result.case.as_ref().map_or_else(
        || (null(), null()),
        |case| (case.index.to_string(), quote(&case.name)),
    );
    let status = match result.status {
        TestStatus::Passed => "passed",
        TestStatus::Failed => "failed",
        TestStatus::Errored => "errored",
        TestStatus::TimedOut => "timed-out",
        TestStatus::Skipped => "skipped",
    };
    let coverage = result.coverage.as_ref().map_or_else(null, |counts| {
        let mut counts: Vec<_> = counts
            .iter()
            .map(|counts| (positions[counts.point.0 as usize], counts))
            .collect();

        counts.sort_by_key(|(position, _)| *position);

        let counts: Vec<_> = counts
            .into_iter()
            .map(|(position, counts)| format!("{position},{},{}", counts.count, counts.unmet))
            .collect();

        format!("[{}]", counts.join(","))
    });

    // De la que hubo que detener, hasta dónde llegó depende del equipo.
    let steps = result
        .steps
        .as_ref()
        .filter(|_| result.status != TestStatus::TimedOut)
        .map_or_else(null, |steps| steps_json(program, steps));

    format!(
        "{{\"name\":{},\"title\":{},\"caseIndex\":{index},\"caseName\":{name},\"status\":\"{status}\",\
         \"message\":{},\"location\":{},\"output\":{},\"coverage\":{coverage},\"steps\":{steps}}}",
        quote(&result.name),
        quote(&result.title),
        result.message.as_deref().map_or_else(null, quote),
        result
            .place
            .map_or_else(null, |place| place_json(program, place)),
        quote(&result.output),
    )
}
