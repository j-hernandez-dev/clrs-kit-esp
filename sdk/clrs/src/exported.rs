//! Lo que hace un ejecutable exportado al abrirlo.

use std::process::ExitCode;

use bytecode::Program;
use clrs_vm::gui::{Datum, Model, Outcome, Screen, Shared};
use clrs_vm::{Environment, run};

use crate::package::own_program;
use crate::system::join_console;
use crate::terminal::Terminal;

/// El código de salida de uno que no puede ejecutarse.
const DAMAGED: u8 = 2;

/// Qué puede hacer un ejecutable.
pub struct Base<'a> {
    /// Quien muestra las ventanas de su programa, si es de los que las tienen.
    pub screen: Option<&'a dyn Screen>,
    /// La fecha de hoy: año, mes y día.
    pub today: [i32; 3],
    /// Los avisos de licencia de lo que lleva dentro.
    pub notices: &'a [&'a str],
}

/// Ejecuta el programa que lleva dentro. Con `--licencias`, muestra sus avisos.
pub fn run_own(base: &Base<'_>) -> ExitCode {
    // Uno con ventanas no abre una consola, pero si se inició desde una, escribe en ella.
    let is_heard = join_console();
    let program = match own_program() {
        Ok(Some(program)) => program,
        Ok(None) => {
            eprintln!(
                "Este archivo no lleva ningún programa: es una pieza de CLRS SDK, o está incompleto."
            );
            return ExitCode::from(DAMAGED);
        }
        Err(problem) => {
            eprintln!("{problem}");
            return ExitCode::from(DAMAGED);
        }
    };

    if std::env::args_os()
        .nth(1)
        .is_some_and(|word| word == "--licencias")
    {
        let terminal = Terminal::default();

        for notice in base.notices {
            // Si nadie los lee, no hay nada que hacer.
            let _ = terminal.output.write(notice);
        }
        let _ = terminal.output.flush();
        return ExitCode::SUCCESS;
    }
    execute(&program, base, is_heard)
}

fn execute(program: &Program, base: &Base<'_>, is_heard: bool) -> ExitCode {
    let mut terminal = Terminal::default();
    let result = run(
        program,
        Environment {
            screen: base.screen,
            today: base.today,
            ..Environment::new(&mut terminal)
        },
    );
    let is_written = terminal.output.flush().is_ok();

    match result {
        Ok(notice) => {
            if let Some(notice) = notice {
                eprintln!("\n{notice}");
            }
            if is_written {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            }
        }
        Err(error) => {
            let report = error.report(program);

            eprintln!("{report}");
            if !is_heard && let Some(screen) = base.screen {
                show_alert(screen, base.today, &report);
            }
            ExitCode::from(error.exit_code())
        }
    }
}

/// Muestra en una ventana el error de un programa que se abrió sin consola: si no, se cerraría sin decir nada.
fn show_alert(screen: &dyn Screen, today: [i32; 3], report: &str) {
    let (heading, detail) = report.split_once("\n\n").unwrap_or((report, ""));
    let text = |text: &str| Datum::Text(text.to_owned());
    let detail: Vec<_> = detail.lines().map(str::trim).collect();
    let mut model = Model::new(None, today, true);
    let orders = [
        (
            "DialogoAlerta",
            vec![text("error"), text(heading.trim_start_matches("✕ "))],
        ),
        (
            "Establecer",
            vec![text("error"), text("detalle"), text(&detail.join("\n"))],
        ),
        (
            "Establecer",
            vec![
                text("error"),
                text("botones"),
                Datum::Array(vec![text("Cerrar")]),
            ],
        ),
        ("MostrarAlerta", vec![text("error"), Datum::Null]),
    ];

    for (name, arguments) in orders {
        if !matches!(model.perform(name, &arguments), Ok(Outcome::Value(_))) {
            return;
        }
    }

    let shared = std::sync::Arc::new(Shared::new(model));

    if screen.open(&shared).is_ok() {
        screen.refresh();
        shared.wait_until_closed();
        screen.close();
    }
}
