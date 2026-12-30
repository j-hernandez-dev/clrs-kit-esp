//! Los símbolos y los colores de la terminal. Son los de la 3.0.0.

use std::io::{self, IsTerminal};
use std::sync::OnceLock;
use std::time::Duration;

/// La línea que separa el encabezado y el final.
const SEPARATOR: usize = 60;

/// Un color o un tono.
#[derive(Debug, Clone, Copy)]
enum Color {
    Dim,
    Red,
    Green,
    Yellow,
    Cyan,
}

/// Cómo se escribe en una de las dos salidas.
#[derive(Debug, Clone, Copy)]
pub struct Style {
    has_colors: bool,
}

/// Cómo terminó un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// Bien.
    Correct,
    /// Con un error.
    Error,
    /// Lo detuvo alguien.
    Cancelled,
    /// Tiene errores, y no llegó a empezar.
    NotRun,
}

impl Style {
    /// El de la salida normal.
    pub fn output() -> Self {
        Self::of(io::stdout().is_terminal())
    }

    /// El de la salida de errores.
    pub fn errors() -> Self {
        Self::of(io::stderr().is_terminal())
    }

    /// Uno sin colores.
    pub const fn plain() -> Self {
        Self { has_colors: false }
    }

    fn of(is_terminal: bool) -> Self {
        static IS_READY: OnceLock<bool> = OnceLock::new();

        // `NO_COLOR` quita los colores aunque esté vacía.
        Self {
            has_colors: is_terminal
                && std::env::var_os("NO_COLOR").is_none()
                && *IS_READY.get_or_init(crate::system::enable_colors),
        }
    }

    fn paint(self, text: &str, color: Color) -> String {
        if !self.has_colors {
            return text.to_owned();
        }

        let code = match color {
            Color::Dim => 2,
            Color::Red => 31,
            Color::Green => 32,
            Color::Yellow => 33,
            Color::Cyan => 36,
        };

        format!("\x1b[{code}m{text}\x1b[0m")
    }

    /// Lo que importa menos.
    pub fn soft(self, text: &str) -> String {
        self.paint(text, Color::Dim)
    }

    /// Algo que salió bien.
    pub fn success(self, text: &str) -> String {
        self.paint(&format!("✓ {text}"), Color::Green)
    }

    /// Algo que salió mal.
    pub fn error(self, text: &str) -> String {
        self.paint(&format!("✕ {text}"), Color::Red)
    }

    /// Algo que conviene mirar.
    pub fn warning(self, text: &str) -> String {
        self.paint(&format!("! {text}"), Color::Yellow)
    }

    /// Algo que se detuvo.
    pub fn cancellation(self, text: &str) -> String {
        self.paint(&format!("■ {text}"), Color::Yellow)
    }

    /// Algo que no se hizo.
    pub fn skipped(self, text: &str) -> String {
        self.paint(&format!("○ {text}"), Color::Dim)
    }

    /// Sólo la primera línea, en rojo.
    pub fn alert(self, text: &str) -> String {
        match text.split_once('\n') {
            Some((first, rest)) => format!("{}\n{rest}", self.paint(first, Color::Red)),
            None => self.paint(text, Color::Red),
        }
    }

    /// Una línea.
    pub fn separator(self) -> String {
        self.soft(&"─".repeat(SEPARATOR))
    }

    /// Lo primero que se ve: qué se hace y con qué archivo.
    pub fn header(self, label: &str, file: &str) -> String {
        format!(
            "{}\n{}\n{}",
            self.paint(&format!("● {label}"), Color::Cyan),
            self.separator(),
            self.paint(&format!("▶ {file}"), Color::Cyan)
        )
    }

    /// Cómo terminó.
    pub fn status(self, status: Status) -> String {
        match status {
            Status::Correct => self.success("Estado: Correcto"),
            Status::Error => self.error("Estado: Error"),
            Status::Cancelled => self.cancellation("Estado: Cancelado"),
            Status::NotRun => self.error("Estado: No ejecutado"),
        }
    }

    /// Lo que tardó.
    pub fn time(self, time: Duration) -> String {
        self.soft(&format!("⌛︎Tiempo: {:.0} ms", time.as_secs_f64() * 1000.0))
    }

    /// Lo último que se ve de un programa que se ejecutó.
    pub fn ending(self, status: Status, time: Duration) -> String {
        format!(
            "\n{}\n{}\n{}\n\n",
            self.separator(),
            self.status(status),
            self.time(time)
        )
    }
}
