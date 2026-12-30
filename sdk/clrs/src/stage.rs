//! Ejecutar un programa en la terminal, con su encabezado y cómo terminó.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Instant;

use bytecode::Program;
use clrs_vm::gui::{Screen, Shared};
use clrs_vm::{Environment, ErrorKind, Following};
use ventanas::SystemScreen;

use crate::style::{Status, Style};
use crate::terminal::{Output, Terminal};

/// Donde nadie mira: el programa cree que sus ventanas se ven. Así no aparecen y desaparecen al probarlo.
pub struct Unseen;

impl Screen for Unseen {
    fn open(&self, _: &Arc<Shared>) -> Result<(), String> {
        Ok(())
    }

    fn refresh(&self) {}

    fn close(&self) {}
}

/// Lo que se ve de un programa en la terminal.
#[derive(Clone)]
pub struct Stage {
    output: Output,
    style: Style,
    start: Instant,
    /// Si ya se enseñó cómo terminó. Sólo lo hace uno: el programa, o quien lo cancela.
    has_ended: Arc<AtomicBool>,
}

impl Stage {
    /// Enseña qué programa se va a ejecutar.
    pub fn open(name: &str) -> Self {
        let stage = Self {
            output: Output::default(),
            style: Style::output(),
            start: Instant::now(),
            has_ended: Arc::default(),
        };
        // Si no se puede escribir, lo dirá el programa.
        let _ = stage.output.write(&format!(
            "\n{}\n\n",
            stage.style.header("CLRS Runtime", name)
        ));

        stage
    }

    /// Cancela el programa sin esperarlo: enseña que se canceló y termina el comando. Si justo había terminado, no hace nada.
    pub fn cancel(&self) {
        if !self.has_ended.swap(true, Ordering::SeqCst) {
            // Si ya no se puede escribir, termina igual.
            let _ = self.show_ending(Status::Cancelled);
            std::process::exit(1);
        }
    }

    /// Ejecuta el programa, y enseña cómo terminó.
    pub fn run(
        &self,
        program: &Program,
        folder: Option<PathBuf>,
        following: Option<Following<'_>>,
    ) -> Status {
        let mut terminal = Terminal::new(self.output.clone());
        let screen = SystemScreen::default();
        let result = clrs_vm::run(
            program,
            Environment {
                folder,
                following: following.map(Following::shortened),
                screen: Some(&screen),
                today: ventanas::today(),
                ..Environment::new(&mut terminal)
            },
        );

        if self.has_ended.swap(true, Ordering::SeqCst) {
            // Se canceló justo ahora: quien lo hizo termina.
            loop {
                thread::park();
            }
        }
        // Lo siguiente puede ir a otro sitio, y va después.
        let _ = self.output.flush();

        let (status, message) = match result {
            Ok(notice) => (Status::Correct, notice),
            Err(error) if error.kind == ErrorKind::Cancelled => (Status::Cancelled, None),
            Err(error) if error.exit_code() == 0 => (Status::Correct, Some(error.report(program))),
            Err(error) => (Status::Error, Some(error.report(program))),
        };

        if let Some(message) = message {
            eprintln!("{}", Style::errors().alert(&message));
        }
        let _ = self.show_ending(status);
        status
    }

    fn show_ending(&self, status: Status) -> std::io::Result<()> {
        self.output
            .write(&self.style.ending(status, self.start.elapsed()))?;
        self.output.flush()
    }
}
