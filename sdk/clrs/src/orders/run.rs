//! `clrs ejecutar`.

use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Instant;

use clrs::system::on_interrupt;
use clrs::terminal::Terminal;
use clrs_vm::Environment;
use clrsc::CompileOptions;
use ventanas::SystemScreen;

use crate::faults::Purpose;
use crate::style::{Status, Style};
use crate::{FAILURE, files};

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
    let style = Style::output();
    let mut terminal = Terminal::default();
    let output = terminal.output.clone();
    let start = Instant::now();
    // Sólo uno enseña cómo terminó: el programa, o quien lo interrumpe.
    let has_ended = Arc::new(AtomicBool::new(false));

    on_interrupt({
        let (output, has_ended) = (output.clone(), Arc::clone(&has_ended));

        move || {
            if !has_ended.swap(true, Ordering::SeqCst) {
                // Si ya no se puede escribir, termina igual.
                let _ = output.write(&style.ending(Status::Cancelled, start.elapsed()));
                let _ = output.flush();
                std::process::exit(FAILURE.into());
            }
        }
    });

    let _ = output.write(&format!(
        "\n{}\n\n",
        style.header("CLRS Runtime", &source.name())
    ));
    let screen = SystemScreen::default();
    let result = clrs_vm::run(
        &program,
        Environment {
            screen: Some(&screen),
            today: ventanas::today(),
            ..Environment::new(&mut terminal)
        },
    );
    let time = start.elapsed();

    if has_ended.swap(true, Ordering::SeqCst) {
        // Se interrumpió justo ahora: quien lo hizo termina.
        loop {
            thread::park();
        }
    }

    let _ = output.flush();
    let (status, message) = match result {
        Ok(notice) => (Status::Correct, notice),
        Err(error) => {
            let status = if error.exit_code() == 0 {
                Status::Correct
            } else {
                Status::Error
            };

            (status, Some(error.report(&program)))
        }
    };

    if let Some(message) = message {
        eprintln!("{}", Style::errors().alert(&message));
    }
    let _ = output.write(&style.ending(status, time));
    let _ = output.flush();
    if status == Status::Correct {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(FAILURE)
    }
}
