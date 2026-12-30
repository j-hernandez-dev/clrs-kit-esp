//! Los errores y los avisos de un documento.

use clrsc::{Data, Error, Location, Related};

/// Cuánto importa un problema.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Severity {
    /// El programa no se puede ejecutar.
    Error,
    /// Se puede, pero probablemente está mal.
    Warning,
    /// Algo que conviene saber.
    Information,
    /// Algo que se puede mejorar.
    Hint,
}

/// Un problema y su lugar en el documento.
#[derive(Debug, Clone)]
pub struct Problem {
    /// Qué clase de problema es. No cambia entre versiones.
    pub code: &'static str,
    /// Cuánto importa.
    pub severity: Severity,
    /// La explicación.
    pub message: String,
    /// Dónde está, si hay un lugar concreto.
    pub location: Option<Location>,
    /// Lo que tiene que ver con él, que puede estar en otro archivo.
    pub related: Vec<Related>,
    /// Si es código que se puede quitar.
    pub is_unnecessary: bool,
    /// Lo que hace falta para corregirlo.
    pub(crate) fix: Option<Fix>,
}

/// Lo que se sabe de un problema para corregirlo.
#[derive(Debug, Clone)]
pub enum Fix {
    /// Lo que dice el compilador.
    Compiler(Data),
    /// Se escribió un nombre que se parece a otro.
    Rename(String),
    /// Un dueño se copia: las funciones que dicen qué pasa con su bloque.
    Ownership {
        name: String,
        functions: Vec<&'static str>,
    },
    /// Nadie guarda lo que da una llamada: la variable donde debería ir.
    Store(String),
}

impl Problem {
    pub(crate) fn new(
        code: &'static str,
        severity: Severity,
        location: Location,
        message: impl Into<String>,
    ) -> Self {
        Self {
            code,
            severity,
            message: message.into(),
            location: Some(location),
            related: Vec::new(),
            is_unnecessary: false,
            fix: None,
        }
    }

    /// Los problemas de un error del compilador.
    pub(crate) fn from_error(error: Error) -> Vec<Self> {
        let code = error.code.text();

        if error.details.is_empty() {
            return vec![Self {
                code,
                severity: Severity::Error,
                message: error.message,
                location: error.location,
                related: Vec::new(),
                is_unnecessary: false,
                fix: None,
            }];
        }
        error
            .details
            .into_iter()
            .map(|detail| Self {
                related: detail.related,
                fix: detail.data.map(|data| match data {
                    Data::SimilarName { similar } => Fix::Rename(similar),
                    data => Fix::Compiler(data),
                }),
                ..Self::new(code, Severity::Error, detail.location, detail.message)
            })
            .collect()
    }
}
