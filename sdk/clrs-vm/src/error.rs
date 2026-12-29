//! El error con el que se detiene un programa.

use bytecode::{Place, Program};

/// Por qué se detuvo un programa y dónde.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RuntimeError {
    /// La explicación, para quien escribe el programa.
    pub message: String,
    /// La instrucción que se ejecutaba, si se conoce.
    pub place: Option<Place>,
}

impl RuntimeError {
    /// El error como sale en la terminal, con su lugar. El archivo sólo se nombra si no es el principal.
    pub fn report(&self, program: &Program) -> String {
        let place = self.place.map_or_else(String::new, |place| {
            let position = format!("ínea {}, columna {}", place.start_line, place.start_column);

            match program.files.get(place.file as usize) {
                Some(file) if place.file > 0 => format!("\n  Archivo {file}, l{position}"),
                _ => format!("\n  L{position}"),
            }
        });

        format!("✕ Error de ejecución\n\n  {}{place}", self.message)
    }
}
