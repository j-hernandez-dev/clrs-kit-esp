//! Lo que fallaría siempre, por clases. Cada archivo busca unas y explica cómo se arreglan.

pub(super) mod calls;
pub(super) mod fields;
pub(super) mod gui;
pub(super) mod indexing;
pub(super) mod pointers;
pub(super) mod types;

use catalogo::Library;

use super::symbols::Names;
use crate::ast::Name;
use crate::errors::{Code, Data, Error};
use crate::location::Location;

/// Si un nombre es el de esa función de una biblioteca, y no el de una del programa que se llama igual.
fn is_function(names: &Names<'_>, written: &Name, name: &str) -> bool {
    written.text == name && names.is_library(written.location)
}

/// Falta incluir la biblioteca de memoria. `purpose` dice para qué y `hint`, lo que se añade al final.
pub(super) fn missing_memory(place: Location, name: &str, purpose: &str, hint: &str) -> Error {
    let library = Library::Memory;

    Error::new(
        Code::LibraryNotIncluded,
        format!(
            "{purpose}, agrega «incluir \"{}\"» al inicio del archivo.{hint}",
            library.name()
        ),
        place,
    )
    .with_data(Data::MissingLibrary {
        name: name.to_owned(),
        library,
    })
}

/// Lo que propone «¿Quisiste escribir…?» también se puede cambiar con una corrección.
pub(super) fn with_similar(similar: Option<&str>, error: Error) -> Error {
    error.with_data(similar.map(|similar| Data::SimilarName {
        similar: similar.to_owned(),
    }))
}

/// Un buen nombre de variable para una estructura: `nodo` para `Nodo`.
pub(super) fn variable_for(structure: &str) -> String {
    let (first, rest) = structure.split_at(1);

    first.to_ascii_lowercase() + rest
}
