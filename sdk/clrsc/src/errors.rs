//! Los errores que se encuentran al leer un programa.

use crate::location::Location;

/// En qué parte de la lectura falló.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    /// Un carácter o un símbolo que no existe.
    Lexical,
    /// La sangría de una línea.
    Indentation,
    /// El orden de los símbolos.
    Syntax,
}

/// Un error de lectura. Detiene el análisis: el programa no tiene árbol.
#[derive(Debug, Clone, PartialEq)]
pub struct Error {
    /// En qué parte ocurrió.
    pub phase: Phase,
    /// La explicación para quien escribe el programa. Con varios detalles, los resume.
    pub message: String,
    /// El lugar que se señala, si hay uno.
    pub location: Option<Location>,
    /// Cada problema por separado. Vacío si no hay un lugar concreto.
    pub details: Vec<Detail>,
}

/// Uno de los problemas de un error.
#[derive(Debug, Clone, PartialEq)]
pub struct Detail {
    /// Qué ocurre y, si se puede, cómo se arregla.
    pub message: String,
    /// Dónde ocurre.
    pub location: Location,
    /// Datos para corregirlo desde el editor.
    pub data: DetailData,
}

/// Lo que se sabe de un problema, aparte de su mensaje.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DetailData {
    /// Nada más.
    None,
    /// Una línea cuya sangría no corresponde a ningún bloque abierto.
    Indentation {
        /// Las columnas que ocupa.
        actual: u32,
        /// Las de los bloques abiertos.
        expected: Vec<u32>,
    },
}

impl Error {
    /// Un error con un solo problema, que tiene el mismo mensaje.
    pub(crate) fn single(phase: Phase, message: String, location: Location) -> Self {
        Self {
            phase,
            location: Some(location),
            details: vec![Detail::new(message.clone(), location)],
            message,
        }
    }

    /// Un error con uno o varios problemas, cada uno en su línea del mensaje.
    pub(crate) fn several(phase: Phase, details: Vec<Detail>) -> Self {
        let messages: Vec<_> = details
            .iter()
            .map(|detail| detail.message.as_str())
            .collect();

        Self {
            phase,
            message: messages.join("\n"),
            location: details.first().map(|detail| detail.location),
            details,
        }
    }
}

impl Detail {
    pub(crate) const fn new(message: String, location: Location) -> Self {
        Self {
            message,
            location,
            data: DetailData::None,
        }
    }
}
