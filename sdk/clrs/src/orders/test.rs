//! `clrs probar`.

use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use catalogo::testing::is_test_file;
use clrs::system::on_interrupt;
use clrs_vm::gui::{Screen, Shared};
use clrs_vm::{TestEvent, TestSettings, run_tests};
use clrsc::CompileOptions;

use crate::faults::{Purpose, show_problem};
use crate::files::Source;
use crate::results::Results;
use crate::{FAILURE, files};

/// Donde nadie mira: el programa cree que sus ventanas se ven. Así no aparecen y desaparecen al probarlo.
struct Unseen;

impl Screen for Unseen {
    fn open(&self, _: &Arc<Shared>) -> Result<(), String> {
        Ok(())
    }

    fn refresh(&self) {}

    fn close(&self) {}
}

/// Ejecuta las pruebas de un archivo.
pub fn start(path: &Path) -> ExitCode {
    let Some(source) = files::open(path, Purpose::Run) else {
        return ExitCode::from(FAILURE);
    };

    if !is_test_file(&source.name()) {
        show_problem(
            Purpose::Run,
            &source.name(),
            "No es un archivo de pruebas: su nombre tiene que terminar en «.prueba.clrs».",
        );
        return ExitCode::from(FAILURE);
    }
    run_file(&source)
}

/// Lo mismo, con el archivo ya leído.
pub fn run_file(source: &Source) -> ExitCode {
    let options = CompileOptions {
        tests: true,
        ..CompileOptions::default()
    };
    let Some(program) = files::compile(source, Purpose::Run, options) else {
        return ExitCode::from(FAILURE);
    };
    let cancelled = Arc::new(AtomicBool::new(false));

    on_interrupt({
        let cancelled = Arc::clone(&cancelled);

        move || {
            // La segunda vez no se espera a que se detengan.
            if cancelled.swap(true, Ordering::SeqCst) {
                std::process::exit(FAILURE.into());
            }
        }
    });

    let settings = TestSettings {
        cancelled: Some(&cancelled),
        screen: Some(&Unseen),
        today: ventanas::today(),
        ..TestSettings::default()
    };
    let mut results = Results::start(&source.name(), &program);
    let run = run_tests(&program, &settings, &mut |event| match event {
        TestEvent::Started { name, case } => results.begin(name, case),
        TestEvent::Finished(result) => results.add(result),
        TestEvent::Debug(_) => {}
    });

    match run {
        Ok(run) if results.end(run) => ExitCode::SUCCESS,
        Ok(_) => ExitCode::from(FAILURE),
        Err(error) => {
            eprintln!("{}", error.report(&program));
            ExitCode::from(FAILURE)
        }
    }
}
