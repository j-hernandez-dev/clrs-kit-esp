//! Los archivos del programa que se depura, y en qué líneas se puede detener.

use std::collections::HashSet;
use std::path::Path;

use bytecode::{Place, Program};
use clrsc::{FileId, Sources as _, normalize_path};

use crate::disk::Disk;
use crate::editor::files::key;
use crate::json::Object;

/// Los archivos del programa, en el orden en que los numera CLRS VM. El primero es el principal.
pub struct Sources {
    files: Vec<File>,
    /// Si se sabe dónde se puede detener. No, si el programa tiene errores: tampoco se va a ejecutar.
    is_ready: bool,
}

struct File {
    /// Su ruta, como la escribe el sistema.
    path: String,
    /// Las líneas de cada instrucción, en orden: la primera y la última.
    statements: Vec<(u32, u32)>,
    /// Las funciones del programa que se pueden usar en él.
    functions: HashSet<String>,
}

impl Sources {
    /// Los de un programa. `linked` son sus archivos, si se pudieron leer, y `compiled`, sus instrucciones, si no tiene errores.
    pub fn new(path: &Path, linked: Option<&clrsc::Program>, compiled: Option<&Program>) -> Self {
        let (Some(linked), Some(compiled)) = (linked, compiled) else {
            let mut sources = Self::unknown(path);

            if let Some(linked) = linked {
                sources
                    .files
                    .extend(linked.paths().skip(1).map(|path| File::empty(native(path))));
            }
            return sources;
        };
        let ids: Vec<_> = linked.files().map(|(id, _)| id).collect();
        let files = linked
            .files()
            .map(|(id, own)| {
                let is_here = |place: Place| place.file as usize == id.index();
                let mut statements: Vec<_> = compiled
                    .steps
                    .iter()
                    .filter(|step| step.can_stop && is_here(step.place))
                    .map(|step| step.place)
                    .collect();

                statements.sort_by_key(|place| (place.start_line, place.start_column));
                File {
                    // El principal, como lo nombró el editor.
                    path: if id == FileId::MAIN {
                        path.to_string_lossy().into_owned()
                    } else {
                        native(own)
                    },
                    statements: statements
                        .into_iter()
                        .map(|place| (place.start_line, place.end_line))
                        .collect(),
                    functions: compiled
                        .functions
                        .iter()
                        .filter(|function| {
                            function.outline.as_ref().is_some_and(|outline| {
                                linked.sees(id, ids[outline.place.file as usize])
                            })
                        })
                        .map(|function| compiled.texts[function.name.0 as usize].clone())
                        .collect(),
                }
            })
            .collect();

        Self {
            files,
            is_ready: true,
        }
    }

    /// Los de un programa que no se pudo leer: sólo se sabe cuál es.
    pub fn unknown(path: &Path) -> Self {
        Self {
            files: vec![File::empty(path.to_string_lossy().into_owned())],
            is_ready: false,
        }
    }

    /// Qué archivo del programa es una ruta. Nada, si no es ninguno.
    pub fn find(&self, path: &str) -> Option<u32> {
        let real = |path: &str| Disk.find(path);
        let same = |path: &str| normalize_path(path).map(|path| key(&path));
        let (wanted, found) = (same(path)?, real(path));
        let index = self
            .files
            .iter()
            .position(|file| same(&file.path).as_ref() == Some(&wanted))
            // El mismo archivo, por otro camino.
            .or_else(|| {
                found.as_ref()?;
                self.files.iter().position(|file| real(&file.path) == found)
            })?;

        u32::try_from(index).ok()
    }

    /// Dónde se detiene un punto puesto en una línea: en la instrucción que la ocupa o, si no hay ninguna, en la siguiente.
    pub fn line(&self, file: u32, line: u32) -> Option<u32> {
        if !self.is_ready {
            return Some(line);
        }

        let statements = &self.files[file as usize].statements;

        statements
            .iter()
            .find(|(first, last)| (*first..=*last).contains(&line))
            .or_else(|| statements.iter().find(|(first, _)| *first > line))
            .map(|(first, _)| *first)
    }

    /// Si una función que se nombra en un archivo es del programa.
    pub fn declares(&self, file: u32, function: &str) -> bool {
        self.files[file as usize].functions.contains(function)
    }

    /// Un archivo, como lo espera el editor.
    pub fn describe(&self, file: u32) -> String {
        let path = &self.files[(file as usize).min(self.files.len() - 1)].path;
        let name = Path::new(path)
            .file_name()
            .map_or_else(|| path.clone(), |name| name.to_string_lossy().into_owned());

        Object::new()
            .text("name", &name)
            .text("path", path)
            .field("sourceReference", "0")
            .end()
    }

    /// La ruta de cada uno.
    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.files.iter().map(|file| file.path.as_str())
    }
}

impl File {
    fn empty(path: String) -> Self {
        Self {
            path,
            statements: Vec::new(),
            functions: HashSet::new(),
        }
    }
}

/// Una línea o una columna, como las cuenta el editor. `first` es el número que da a la primera.
pub fn shown(number: u32, first: u32) -> String {
    (number.max(1) - 1 + first).to_string()
}

/// Una ruta normalizada, como la escribe el sistema.
fn native(path: &str) -> String {
    if cfg!(windows) {
        path.replace('/', "\\")
    } else {
        path.to_owned()
    }
}
