//! El error con el que se detiene un programa.

use bytecode::{Place, Program};

/// Por qué se detuvo un programa y dónde.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RuntimeError {
    /// La explicación, para quien escribe el programa. La de una afirmación tiene varias líneas.
    pub message: String,
    /// La instrucción que se ejecutaba, si se conoce.
    pub place: Option<Place>,
    /// Qué clase de final es.
    pub kind: ErrorKind,
}

/// Qué clase de final es un error.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    /// El programa hizo algo que no se puede. Es lo único que atrapa `AfirmarError`.
    #[default]
    Error,
    /// No se cumplió una afirmación: el nombre de su función. Nada, si se llamó a `FallarPrueba`.
    Failed(Option<&'static str>),
    /// Se llamó a `OmitirPrueba`: no es un fallo.
    Skipped,
    /// El programa usó demasiado de algo y no puede seguir.
    Exhausted(Limit),
    /// Lo canceló quien lo ejecuta.
    Cancelled,
}

/// Lo que se le puede acabar a un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Limit {
    /// El tiempo de una prueba.
    Time,
    /// La memoria.
    Memory,
    /// Lo que puede escribir una prueba.
    Output,
}

impl RuntimeError {
    /// Lo que sale en la terminal, con su lugar. El archivo sólo se nombra si no es el principal.
    pub fn report(&self, program: &Program) -> String {
        let heading = match self.kind {
            ErrorKind::Skipped if self.message.is_empty() => return "○ Prueba omitida".to_owned(),
            ErrorKind::Skipped => return format!("○ Prueba omitida: {}", self.message),
            ErrorKind::Failed(Some(assertion)) => format!("Falló {assertion}"),
            ErrorKind::Failed(None) => "La prueba falló".to_owned(),
            ErrorKind::Error | ErrorKind::Exhausted(_) | ErrorKind::Cancelled => {
                "Error de ejecución".to_owned()
            }
        };
        let place = self.place.map_or_else(String::new, |place| {
            let position = format!("ínea {}, columna {}", place.start_line, place.start_column);

            match program.files.get(place.file as usize) {
                Some(file) if place.file > 0 => format!("\n  Archivo {file}, l{position}"),
                _ => format!("\n  L{position}"),
            }
        });
        // El de una afirmación lleva unos valores debajo de otros.
        let message = if program.uses_testing {
            self.message.replace('\n', "\n  ")
        } else {
            self.message.clone()
        };

        format!("✕ {heading}\n\n  {message}{place}")
    }

    /// El código con el que termina el programa en la terminal.
    pub const fn exit_code(&self) -> u8 {
        match self.kind {
            ErrorKind::Skipped | ErrorKind::Cancelled => 0,
            _ => 70,
        }
    }
}
