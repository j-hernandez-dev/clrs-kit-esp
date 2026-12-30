//! `clrs ejecutar`.

use std::path::Path;
use std::process::ExitCode;

use clrs::faults::Purpose;
use clrs::files;
use clrs::stage::Stage;
use clrs::style::Status;
use clrs::system::on_interrupt;
use clrsc::CompileOptions;

use crate::FAILURE;

/// Ejecuta un programa, o las pruebas de un archivo de pruebas.
pub fn start(path: &Path) -> ExitCode {
    let Some(source) = files::open(path, Purpose::Run) else {
        return ExitCode::from(FAILURE);
    };

    if source.is_test() {
        return super::test::run_file(&source);
    }

    let Some(program) = files::compile(&source, Purpose::Run, CompileOptions::default()) else {
        return ExitCode::from(FAILURE);
    };
    let stage = Stage::open(&source.name());

    on_interrupt({
        let stage = stage.clone();

        move || stage.cancel()
    });
    if stage.run(&program, None, None) == Status::Correct {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(FAILURE)
    }
}
