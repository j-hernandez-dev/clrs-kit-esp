//! Por qué no se puede incluir un archivo.

use catalogo::Library;

use crate::ast::Name;
use crate::errors::{Code, Data, Error, Related};
use crate::location::FileId;
use crate::paths::PathProblem;
use crate::text::list_names;

/// Lo escrito en `incluir` no es una ruta ni una biblioteca que exista.
pub(crate) fn invalid_path(path: &Name, problem: PathProblem) -> Error {
    let written = &path.text;
    let message = match problem {
        PathProblem::Empty => "La ruta de «incluir» está vacía; escribe la ruta del archivo, \
             por ejemplo «./util.clrs»."
            .to_owned(),
        PathProblem::Backslash => {
            "La ruta de «incluir» no puede usar «\\»; separa las carpetas con «/».".to_owned()
        }
        PathProblem::Drive => {
            "La ruta de «incluir» no puede indicar una unidad como «C:»; usa «./» o «../» desde \
             este archivo, o «/» para la raíz de su unidad."
                .to_owned()
        }
        PathProblem::Network => {
            "La ruta de «incluir» no puede empezar con «//»; solo se incluyen archivos de la \
             unidad de este archivo."
                .to_owned()
        }
        PathProblem::Prefix => format!(
            "La ruta de «incluir» debe empezar con «./», «../» o «/», por ejemplo «./{written}»."
        ),
        PathProblem::Extension => "La ruta de «incluir» debe terminar en «.clrs».".to_owned(),
        PathProblem::Library => format!(
            "No existe la biblioteca «{written}». Las disponibles son {}; para incluir un archivo, \
             escribe su ruta desde «./».",
            list_names(Library::ALL.map(Library::name))
        ),
    };

    Error::new(Code::IncludePath, message, path.location).with_data(Data::IncludePath {
        path: written.clone(),
        problem,
    })
}

pub(crate) fn repeated_library(path: &Name, library: Library, first: &Name) -> Error {
    let first_line = first.location.start_line;

    Error::new(
        Code::RepeatedLibrary,
        format!(
            "La biblioteca «{}» ya se incluyó en la línea {first_line} de la cabecera.",
            path.text
        ),
        path.location,
    )
    .with_data(Data::RepeatedLibrary {
        library,
        first_line,
    })
}

pub(super) fn repeated_file(path: &Name, first: &Name, file: &str) -> Error {
    let first_line = first.location.start_line;
    let written = if first.text == path.text {
        String::new()
    } else {
        format!(" como «{}»", first.text)
    };

    Error::new(
        Code::RepeatedFile,
        format!(
            "El archivo «{}» ya se incluyó{written} en la línea {first_line} de la cabecera.",
            path.text
        ),
        path.location,
    )
    .with_data(Data::RepeatedFile {
        path: path.text.clone(),
        file: file.to_owned(),
        first_line,
    })
}

pub(super) fn file_not_found(path: &Name, file: &str) -> Error {
    Error::new(
        Code::FileNotFound,
        format!("No se encontró el archivo «{}».", path.text),
        path.location,
    )
    .with_data(Data::FileNotFound {
        path: path.text.clone(),
        file: file.to_owned(),
    })
}

pub(super) fn unreadable(path: &Name, file: &str) -> Error {
    Error::new(
        Code::UnreadableFile,
        format!("No se pudo leer el archivo «{}».", path.text),
        path.location,
    )
    .with_data(Data::UnreadableFile {
        path: path.text.clone(),
        file: file.to_owned(),
    })
}

/// `names` son los archivos del ciclo: el primero y el último son el mismo.
pub(super) fn cycle(path: &Name, names: &[String], cycle: Vec<FileId>) -> Error {
    let message = if names.len() <= 2 {
        format!("El archivo «{}» se incluye a sí mismo.", path.text)
    } else {
        format!("Inclusión circular: {}.", names.join(" → "))
    };

    Error::new(Code::IncludeCycle, message, path.location).with_data(Data::IncludeCycle {
        path: path.text.clone(),
        cycle,
    })
}

/// Los errores de un archivo incluido, en la línea del principal por la que se llegó a él.
pub(crate) fn included_file(path: &Name, errors: &[Error], file: Option<FileId>) -> Error {
    let related: Vec<_> = errors
        .iter()
        .flat_map(|error| {
            let own = error.details.is_empty().then(|| Related {
                message: error.message.clone(),
                location: error.location,
            });

            error
                .details
                .iter()
                .map(|detail| Related {
                    message: detail.message.clone(),
                    location: Some(detail.location),
                })
                .chain(own)
        })
        .collect();
    let message = match related.as_slice() {
        [only] => format!("En el archivo incluido «{}»: {}", path.text, only.message),
        _ => format!(
            "El archivo incluido «{}» tiene {} errores.",
            path.text,
            related.len()
        ),
    };
    let mut error =
        Error::new(Code::IncludedFile, message, path.location).with_data(Data::IncludedFile {
            path: path.text.clone(),
            file,
            codes: errors.iter().map(|error| error.code).collect(),
        });

    error.details[0].related = related;
    error
}
