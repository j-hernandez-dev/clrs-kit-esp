//! Los archivos del disco.

use std::path::{Path, PathBuf};
use std::{fs, io};

use bytecode::Program as Compiled;
use clrsc::{CompileOptions, Error, Program, Sources, normalize_path};

use crate::faults::{Purpose, show_errors, show_problem};

/// Los archivos de código, con sus rutas normalizadas: con `/`, y como se llaman de verdad en el disco.
pub struct Disk;

impl Sources for Disk {
    fn find(&self, path: &str) -> Option<String> {
        let real = fs::canonicalize(path).ok()?;

        if !real.is_file() {
            return None;
        }

        let real = real.to_str()?;

        // Windows da así las rutas largas. La de una unidad de red lleva el nombre de su servidor, que no es ninguna unidad: se
        // deja con su letra.
        match real.strip_prefix(r"\\?\") {
            Some(network) if network.starts_with(r"UNC\") => {
                normalize_path(std::path::absolute(path).ok()?.to_str()?)
            }
            Some(own) => normalize_path(own),
            None => normalize_path(real),
        }
    }

    fn read(&self, path: &str) -> io::Result<String> {
        fs::read(path).map(|bytes| to_text(&bytes))
    }
}

/// El texto de un archivo, sin la marca invisible con la que algunos programas empiezan los suyos.
fn to_text(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);

    text.strip_prefix('\u{FEFF}').unwrap_or(&text).to_owned()
}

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
