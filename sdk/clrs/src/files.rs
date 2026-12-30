//! El programa que se pide al comando.

use std::path::{Path, PathBuf};
use std::{fs, io};

use bytecode::Program as Compiled;
use clrs::disk::{Disk, to_text};
use clrsc::{CompileOptions, Error, Program, Sources, normalize_path};

use crate::faults::{Purpose, show_errors, show_problem};

/// Por qué no se puede usar un programa.
pub enum Failure {
    /// No se pudo leer, o no es un programa. Lo que falla ya se explica.
    File(String),
    /// Tiene errores.
    Errors(Vec<Error>, Option<Program>),
}

/// El programa que se pide.
pub struct Source {
    /// Su ruta completa.
    pub path: PathBuf,
    /// Lo que tiene.
    content: Vec<u8>,
}

impl Source {
    /// Lo lee, o enseña por qué no se puede.
    pub fn open(path: &Path) -> Result<Self, String> {
        let path = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());

        match fs::read(&path) {
            Ok(content) => Ok(Self { path, content }),
            Err(error) => {
                let reason = if error.kind() == io::ErrorKind::NotFound {
                    "No existe un archivo en la ruta"
                } else {
                    "No fue posible leer el archivo"
                };

                Err(format!("{reason}: {}", path.display()))
            }
        }
    }

    /// Cómo se llama su archivo.
    pub fn name(&self) -> String {
        self.path.file_name().map_or_else(
            || self.path.display().to_string(),
            |name| name.to_string_lossy().into_owned(),
        )
    }

    /// Si es un archivo de pruebas.
    pub fn is_test(&self) -> bool {
        catalogo::testing::is_test_file(&self.name())
    }

    /// El programa, listo para ejecutarse. Uno ya compilado se lee tal cual.
    pub fn compile(&self, options: CompileOptions) -> Result<Compiled, Failure> {
        match Compiled::from_bytes(&self.content) {
            Ok(program) => return Ok(program),
            Err(bytecode::ReadError::NotBytecode) => {}
            Err(error) => return Err(Failure::File(error.to_string())),
        }

        let source = to_text(&self.content);
        let written = self.path.to_string_lossy();
        let path = Disk
            .find(&written)
            .or_else(|| normalize_path(&written))
            .unwrap_or_else(|| written.into_owned());

        clrsc::compile(&path, &source, &Disk, options).map_err(|errors| {
            // Los nombres de sus archivos, si alguno está en otro.
            let names = clrsc::analyze(&path, &source, &Disk).program;

            Failure::Errors(errors, names)
        })
    }
}

/// Lee un programa. Si no se puede, lo explica en la terminal.
pub fn open(path: &Path, purpose: Purpose) -> Option<Source> {
    Source::open(path)
        .inspect_err(|problem| {
            let name = path.file_name().unwrap_or(path.as_os_str());

            show_problem(purpose, &name.to_string_lossy(), problem);
        })
        .ok()
}

/// Compila un programa. Si tiene errores, los enseña en la terminal.
pub fn compile(source: &Source, purpose: Purpose, options: CompileOptions) -> Option<Compiled> {
    match source.compile(options) {
        Ok(program) => Some(program),
        Err(Failure::File(problem)) => {
            show_problem(purpose, &source.name(), &problem);
            None
        }
        Err(Failure::Errors(errors, names)) => {
            show_errors(purpose, &source.name(), errors, names.as_ref());
            None
        }
    }
}
