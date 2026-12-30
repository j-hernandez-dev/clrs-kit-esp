//! Las funciones que usan archivos.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::PathBuf;

use super::{Answer, Context, text};
use crate::text::Units;
use crate::value::{Packed, Value};

impl Context<'_, '_> {
    /// Lo que hace algo con el archivo que dice el primer argumento.
    fn with_file<T>(
        &mut self,
        arguments: &[Packed],
        run: impl FnOnce(PathBuf) -> io::Result<T>,
    ) -> Result<T, String> {
        let written = self.written(text(arguments));
        let path = self
            .outside
            .folder
            .as_ref()
            .map_or_else(|| PathBuf::from(&written), |folder| folder.join(&written));
        // Una ruta vacía no es la carpeta donde está el programa.
        let result = if written.is_empty() {
            Err(ErrorKind::NotFound.into())
        } else {
            run(path.clone())
        };

        result.map_err(|error| explain(&error, &written, path.is_dir()))
    }
}

/// Qué pasó con un archivo.
fn explain(error: &io::Error, path: &str, is_folder: bool) -> String {
    match error.kind() {
        ErrorKind::NotFound | ErrorKind::NotADirectory | ErrorKind::InvalidFilename => {
            format!("No existe la carpeta de «{path}».")
        }
        ErrorKind::IsADirectory => format!("«{path}» es una carpeta, no un archivo."),
        // Windows no distingue una carpeta de un archivo que no se puede abrir.
        ErrorKind::PermissionDenied if is_folder => {
            format!("«{path}» es una carpeta, no un archivo.")
        }
        ErrorKind::PermissionDenied => format!("No hay permiso para usar «{path}»."),
        ErrorKind::ResourceBusy => format!("Otro programa está usando «{path}»."),
        ErrorKind::StorageFull => format!("No queda espacio en el disco para «{path}»."),
        ErrorKind::ReadOnlyFilesystem => format!("«{path}» está en un disco de sólo lectura."),
        _ if cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33)) => {
            format!("Otro programa está usando «{path}».")
        }
        _ => {
            let code = error
                .raw_os_error()
                .map_or_else(|| error.kind().to_string(), |code| format!("error {code}"));

            format!("No se pudo usar el archivo «{path}» ({code}).")
        }
    }
}

/// Cero, o nada, si el archivo no existe.
fn or_missing<T: Default>(result: io::Result<T>) -> io::Result<T> {
    match result {
        Err(error)
            if matches!(
                error.kind(),
                ErrorKind::NotFound | ErrorKind::InvalidFilename
            ) =>
        {
            Ok(T::default())
        }
        result => result,
    }
}

pub(super) fn read(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    if context.heap.text_length(text(arguments)) == 0 {
        return context.new_text(Units::from(""));
    }

    let bytes = context.with_file(arguments, |path| or_missing(fs::read(path)))?;

    context.new_text(Units::from(&*String::from_utf8_lossy(&bytes)))
}

pub(super) fn exists(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let is_file = context.with_file(arguments, |path| Ok(path.is_file()));

    Ok(Value::Boolean(is_file.unwrap_or(false)))
}

pub(super) fn size(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    if context.heap.text_length(text(arguments)) == 0 {
        return Ok(Value::Number(0.0));
    }

    let size = context.with_file(arguments, |path| {
        or_missing(fs::metadata(path).map(|found| found.len()))
    })?;

    #[allow(clippy::cast_precision_loss, reason = "ninguno es tan grande")]
    Ok(Value::Number(size as f64))
}

/// Un archivo que ya existe se queda vacío.
pub(super) fn create(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    context.with_file(arguments, |path| fs::write(path, ""))?;
    Ok(Value::Null)
}

/// Añade al final de lo que ya tiene el archivo.
pub(super) fn append(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let content = context.text_of(arguments[1]);
    let content = context.written(content);

    context.with_file(arguments, |path| {
        OpenOptions::new()
            .append(true)
            .create(true)
            .open(path)?
            .write_all(content.as_bytes())
    })?;
    Ok(Value::Null)
}

/// Borrar uno que no existe no es un error.
pub(super) fn delete(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    if context.heap.text_length(text(arguments)) > 0 {
        context.with_file(arguments, |path| or_missing(fs::remove_file(path)))?;
    }
    Ok(Value::Null)
}
