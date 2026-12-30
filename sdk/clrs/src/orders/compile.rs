//! `clrs compilar` y `clrs bytecode`.

use std::path::{Path, PathBuf};
use std::process::ExitCode;

use bytecode::Program;
use clrs::terminal::Output;
use clrsc::CompileOptions;

use super::{create, short, size_text};
use crate::FAILURE;
use crate::faults::{Purpose, show_problem};
use crate::files::{Source, compile, open};
use crate::style::Style;

/// Crea un archivo compilado.
pub fn start(path: &Path, output: Option<PathBuf>) -> ExitCode {
    let Some((source, program)) = prepare_to_deliver(path, "compila") else {
        return ExitCode::from(FAILURE);
    };
    let output = output.unwrap_or_else(|| source.path.with_extension("clrsb"));
    let bytes = program.to_bytes();
    let created = if output == source.path {
        Err(format!("{} ya está compilado.", source.name()))
    } else {
        create(&output, &bytes, false)
    };

    if let Err(problem) = created {
        show_problem(Purpose::Build, &source.name(), &problem);
        return ExitCode::from(FAILURE);
    }
    println!(
        "{}",
        Style::output().success(&format!(
            "Se creó {} ({}).",
            short(&output),
            size_text(bytes.len())
        ))
    );
    ExitCode::SUCCESS
}

/// Lee y compila un programa que se va a entregar. Uno de pruebas no: sin ellas, terminaría bien aunque todas fallaran.
pub fn prepare_to_deliver(path: &Path, verb: &str) -> Option<(Source, Program)> {
    let source = open(path, Purpose::Build)?;

    if source.is_test() {
        show_problem(
            Purpose::Build,
            &source.name(),
            &format!(
                "{} es un archivo de pruebas, y no se {verb}. Indica el programa que prueba.",
                source.name()
            ),
        );
        return None;
    }

    let program = compile(&source, Purpose::Build, CompileOptions::default())?;

    Some((source, program))
}

/// Muestra las instrucciones de un programa.
pub fn show_listing(path: &Path) -> ExitCode {
    let program = open(path, Purpose::Build)
        .and_then(|source| compile(&source, Purpose::Build, CompileOptions::default()));
    let Some(program) = program else {
        return ExitCode::from(FAILURE);
    };
    let output = Output::default();

    if output
        .write(&program.listing())
        .and_then(|()| output.flush())
        .is_err()
    {
        return ExitCode::from(FAILURE);
    }
    ExitCode::SUCCESS
}
