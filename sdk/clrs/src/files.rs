//! El programa que se pide al comando.

use std::path::{Path, PathBuf};
use std::{fs, io};

use bytecode::Program as Compiled;
use clrsc::{CompileOptions, Error, Program, Sources, normalize_path};

use crate::disk::{Disk, to_text};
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

    /// Uno que está escrito en un editor, con lo que se ve en él.
    pub fn written(path: PathBuf, text: String) -> Self {
        Self {
            path,
            content: text.into_bytes(),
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
        self.compile_with(&Disk, options)
    }

    /// Lo mismo, si los archivos que incluye pueden salir de otro sitio.
    pub fn compile_with(
        &self,
        sources: &dyn Sources,
        options: CompileOptions,
    ) -> Result<Compiled, Failure> {
        match Compiled::from_bytes(&self.content) {
            Ok(program) => return Ok(program),
            Err(bytecode::ReadError::NotBytecode) => {}
            Err(error) => return Err(Failure::File(error.to_string())),
        }

        clrsc::compile(&self.find(sources), &self.text(), sources, options).map_err(|errors| {
            // Los nombres de sus archivos, si alguno está en otro.
            Failure::Errors(errors, self.link(sources))
        })
    }

    /// El programa con sus archivos, aunque tenga errores. Nada, si no se puede leer el principal.
    pub fn link(&self, sources: &dyn Sources) -> Option<Program> {
        clrsc::analyze(&self.find(sources), &self.text(), sources).program
    }

    fn text(&self) -> String {
        to_text(&self.content)
    }

    /// Su ruta, como la conocen sus archivos.
    fn find(&self, sources: &dyn Sources) -> String {
        let written = self.path.to_string_lossy();
        let path = normalize_path(&written).unwrap_or_else(|| written.into_owned());

        sources.find(&path).unwrap_or(path)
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
