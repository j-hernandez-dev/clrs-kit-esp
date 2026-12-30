//! Un programa: el archivo que se ejecuta y los que incluye.
//!
//! - Cada archivo se carga una vez, en su primera aparición, y lo que incluye va antes que él: si A
//!   incluye B y C, y los dos incluyen D, el orden es D, B, C, A.
//! - Cada archivo ve sus propios nombres y los de lo que incluye, también a través de otros; nunca los
//!   del archivo que lo incluye.
//! - Una biblioteca no es un archivo: no se lee ni ocupa un lugar en el orden, pero se ve igual.
//! - Repetir un archivo en una cabecera, un ciclo o un archivo que no existe son errores de la línea que
//!   los produce. Los de un archivo incluido se señalan en el archivo principal, en la línea `incluir` por
//!   la que se llegó a él.

mod messages;

use std::collections::{BTreeMap, HashMap};
use std::io;

use catalogo::Library;

use crate::ast::{File, Include, Name, Statement, Structure};
use crate::errors::Error;
use crate::location::{FileId, Location, size};
use crate::paths::{normalize, path_problem, relative, resolve};
use crate::read;

pub use messages::invalid_path;
pub(crate) use messages::{included_file, repeated_library};

/// De dónde salen los archivos que se incluyen: el disco, o lo que hay abierto en un editor.
pub trait Sources {
    /// La ruta única de un archivo, o nada si no existe. Dos formas de llegar al mismo archivo dan la
    /// misma. Las rutas van normalizadas, como las de [`normalize`](crate::normalize_path).
    fn find(&self, path: &str) -> Option<String>;

    /// El texto de un archivo que existe.
    fn read(&self, path: &str) -> io::Result<String>;
}

/// Un programa, con el árbol de cada uno de sus archivos.
#[derive(Debug)]
pub struct Program {
    /// Los archivos, por su [`FileId`]. El primero es el principal.
    files: Vec<SourceFile>,
    /// El orden en que se ejecutan. El principal va al final.
    order: Vec<FileId>,
}

#[derive(Debug)]
struct SourceFile {
    path: String,
    /// Nada, si tiene un error de sintaxis.
    tree: Option<File>,
    /// Los que ve, incluido él mismo.
    visible: Vec<FileId>,
    libraries: Libraries,
    /// La inclusión del archivo principal por la que se llegó a él, contando desde cero.
    entry: Option<usize>,
    /// Los archivos que incluye y con qué línea.
    links: Vec<(FileId, Location)>,
}

/// Un conjunto de bibliotecas.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Libraries(u8);

impl Libraries {
    fn insert(&mut self, library: Library) {
        self.0 |= 1 << library as u8;
    }

    pub const fn contains(self, library: Library) -> bool {
        self.0 & (1 << library as u8) != 0
    }
}

impl Program {
    /// Los archivos y su ruta, en el orden de su [`FileId`].
    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.files.iter().map(|file| file.path.as_str())
    }

    /// Los archivos y su ruta, en el mismo orden.
    pub fn files(&self) -> impl Iterator<Item = (FileId, &str)> {
        self.paths()
            .enumerate()
            .map(|(index, path)| (FileId(size(index)), path))
    }

    /// El árbol del archivo principal. Un programa sólo existe si se pudo leer.
    pub fn main(&self) -> &File {
        self.files[0].tree.as_ref().expect("el principal se leyó")
    }

    /// El árbol de un archivo. Nada, si tiene un error de sintaxis.
    pub fn tree(&self, id: FileId) -> Option<&File> {
        self.file(id).tree.as_ref()
    }

    /// Los archivos, en el orden en que se ejecutan. El principal va al final.
    pub fn order(&self) -> &[FileId] {
        &self.order
    }

    /// La línea del archivo principal por la que se llega a otro.
    pub fn entry(&self, id: FileId) -> Option<&Include> {
        self.main().includes.get(self.file(id).entry?)
    }

    /// Las instrucciones de todos los archivos, en el orden en que se ejecutan.
    pub fn statements(&self) -> impl Iterator<Item = &Statement> + Clone {
        self.trees().flat_map(|file| &file.statements)
    }

    /// Las estructuras de todos los archivos, en el mismo orden.
    pub fn structures(&self) -> impl Iterator<Item = &Structure> + Clone {
        self.trees().flat_map(|file| &file.structures)
    }

    fn trees(&self) -> impl Iterator<Item = &File> + Clone {
        self.order
            .iter()
            .filter_map(|&id| self.file(id).tree.as_ref())
    }

    fn file(&self, id: FileId) -> &SourceFile {
        &self.files[id.index()]
    }

    /// Si un archivo puede usar los nombres de otro.
    pub fn sees(&self, from: FileId, other: FileId) -> bool {
        self.file(from).visible.contains(&other)
    }

    /// Si un archivo puede usar una biblioteca.
    pub fn uses(&self, from: FileId, library: Library) -> bool {
        self.file(from).libraries.contains(library)
    }

    /// Qué lugar ocupa un archivo en el orden de ejecución.
    pub fn position(&self, id: FileId) -> usize {
        self.order
            .iter()
            .position(|&other| other == id)
            .unwrap_or(0)
    }

    /// Cómo se nombra un archivo en un mensaje: su ruta desde la carpeta del principal.
    pub fn name(&self, id: FileId) -> String {
        relative(&self.files[0].path, &self.file(id).path)
    }

    /// Cómo se nombra cada archivo en un error al ejecutar. Vacío si es uno solo. Nunca es una ruta completa: el
    /// programa compilado se puede llevar a otro equipo.
    pub(crate) fn runtime_names(&self) -> Vec<String> {
        if self.files.len() == 1 {
            return Vec::new();
        }

        (0..self.files.len())
            .map(|index| {
                let name = self.name(FileId(size(index)));

                match name.rsplit_once('/') {
                    Some((_, last)) if normalize(&name).is_some() => last.to_owned(),
                    _ => name,
                }
            })
            .collect()
    }

    /// Dónde se reúnen dos archivos que no se ven: el primero que ve a los dos y su línea `incluir` por la
    /// que llega al que se carga después.
    pub(crate) fn meeting_place(&self, first: FileId, second: FileId) -> Option<Location> {
        let later = if self.position(first) > self.position(second) {
            first
        } else {
            second
        };

        self.order
            .iter()
            .map(|&id| self.file(id))
            .find(|file| file.visible.contains(&first) && file.visible.contains(&second))?
            .links
            .iter()
            .find(|(target, _)| self.sees(*target, later))
            .map(|(_, place)| *place)
    }

    /// Deja en el archivo principal los errores de los que incluye, agrupados por la línea por la que se
    /// llegó a cada uno.
    pub(crate) fn surface(&self, errors: Vec<Error>) -> Vec<Error> {
        let mut surfaced = Vec::new();
        let mut nested: BTreeMap<usize, Vec<Error>> = BTreeMap::new();

        for error in errors {
            let entry = error
                .location
                .and_then(|location| self.file(location.file).entry);

            match entry {
                Some(entry) => nested.entry(entry).or_default().push(error),
                None => surfaced.push(error),
            }
        }

        surfaced.extend(self.explain_nested(nested));
        surfaced.sort_by_key(place_in_file);
        surfaced
    }

    fn explain_nested(&self, nested: BTreeMap<usize, Vec<Error>>) -> impl Iterator<Item = Error> {
        nested.into_iter().map(|(entry, errors)| {
            let path = &self.main().includes[entry].path;
            let file = self.files[0]
                .links
                .iter()
                .find(|(_, place)| *place == path.location)
                .map(|(target, _)| *target);

            included_file(path, &errors, file)
        })
    }
}

fn place_in_file(error: &Error) -> (u32, u32) {
    error
        .location
        .map_or((0, 0), |place| (place.start_line, place.start_column))
}

/// Une un archivo con los que incluye. Los errores ya están en su orden; sin ninguno, el programa está
/// completo. Si el archivo principal tiene un error de sintaxis no hay programa.
///
/// Las rutas mal escritas y las bibliotecas repetidas del principal las avisa el análisis del significado.
pub(crate) fn link(
    path: &str,
    source: &str,
    sources: &dyn Sources,
) -> Result<(Program, Vec<Error>), Error> {
    let tree = read(source, FileId::MAIN, false)?;
    let mut linker = Linker {
        sources,
        ids: HashMap::from([(path.to_owned(), FileId::MAIN)]),
        program: Program {
            files: vec![SourceFile::new(path.to_owned(), Some(tree), None)],
            order: Vec::new(),
        },
        stack: Vec::new(),
        errors: Vec::new(),
        nested: BTreeMap::new(),
    };

    linker.visit(FileId::MAIN, None);

    let Linker {
        program,
        mut errors,
        nested,
        ..
    } = linker;

    errors.extend(program.explain_nested(nested));
    errors.sort_by_key(place_in_file);
    Ok((program, errors))
}

impl SourceFile {
    const fn new(path: String, tree: Option<File>, entry: Option<usize>) -> Self {
        Self {
            path,
            tree,
            visible: Vec::new(),
            libraries: Libraries(0),
            entry,
            links: Vec::new(),
        }
    }
}

struct Linker<'a> {
    sources: &'a dyn Sources,
    /// Los archivos ya cargados, por su ruta.
    ids: HashMap<String, FileId>,
    program: Program,
    /// Los que se están recorriendo, del principal al actual.
    stack: Vec<FileId>,
    /// Los errores del archivo principal.
    errors: Vec<Error>,
    /// Los de los demás, por la inclusión del principal por la que se llegó a ellos.
    nested: BTreeMap<usize, Vec<Error>>,
}

impl Linker<'_> {
    /// Recorre lo que incluye un archivo y, después, lo pone en el orden de ejecución.
    fn visit(&mut self, id: FileId, entry: Option<usize>) {
        let paths: Vec<Name> = self
            .program
            .file(id)
            .tree
            .iter()
            .flat_map(|file| &file.includes)
            .map(|Include { path, .. }| path.clone())
            .collect();
        // Lo que ya incluyó esta cabecera, por su ruta completa o su biblioteca.
        let mut seen: HashMap<String, Name> = HashMap::new();

        self.stack.push(id);
        for (index, path) in paths.iter().enumerate() {
            self.include(id, path, entry.unwrap_or(index), &mut seen);
        }
        self.stack.pop();

        self.program.order.push(id);
        self.see(id);
    }

    /// Lo que ve un archivo. Lo que incluye ya está listo.
    fn see(&mut self, id: FileId) {
        let mut visible = vec![id];
        let mut libraries = self.program.file(id).libraries;

        for (target, _) in &self.program.file(id).links {
            let target = self.program.file(*target);

            libraries.0 |= target.libraries.0;
            for other in &target.visible {
                if !visible.contains(other) {
                    visible.push(*other);
                }
            }
        }

        let file = &mut self.program.files[id.index()];

        file.visible = visible;
        file.libraries = libraries;
    }

    /// Una línea `incluir`. `entry` es la del archivo principal por la que se llegó.
    fn include(&mut self, id: FileId, path: &Name, entry: usize, seen: &mut HashMap<String, Name>) {
        let is_main = id == FileId::MAIN;

        if let Some(problem) = path_problem(&path.text) {
            if !is_main {
                self.report(id, entry, invalid_path(path, problem));
            }
            return;
        }

        if let Some(library) = Library::from_name(&path.text) {
            if let Some(first) = seen.get(&path.text) {
                if !is_main {
                    self.report(id, entry, repeated_library(path, library, first));
                }
            } else {
                seen.insert(path.text.clone(), path.clone());
            }
            self.program.files[id.index()].libraries.insert(library);
            return;
        }

        let written = resolve(&self.program.file(id).path, &path.text)
            .expect("la ruta de un archivo es absoluta");
        let found = self.sources.find(&written);
        let full = found.clone().unwrap_or(written);

        if let Some(first) = seen.get(&full) {
            self.report(id, entry, messages::repeated_file(path, first, &full));
            return;
        }
        seen.insert(full.clone(), path.clone());

        if found.is_none() {
            self.report(id, entry, messages::file_not_found(path, &full));
            return;
        }
        if let Some(target) = self.target(id, path, entry, full) {
            self.program.files[id.index()]
                .links
                .push((target, path.location));
        }
    }

    /// El archivo de una ruta que existe, ya recorrido. Nada, si cierra un ciclo o no se puede leer. Uno con
    /// errores de sintaxis no tiene árbol, ni nombres que ver.
    fn target(&mut self, id: FileId, path: &Name, entry: usize, full: String) -> Option<FileId> {
        if let Some(&known) = self.ids.get(&full) {
            if let Some(start) = self.stack.iter().position(|&open| open == known) {
                let mut cycle = self.stack[start..].to_vec();

                cycle.push(known);
                let names: Vec<_> = cycle.iter().map(|&id| self.program.name(id)).collect();

                self.report(id, entry, messages::cycle(path, &names, cycle));
                return None;
            }
            return Some(known);
        }

        let Ok(source) = self.sources.read(&full) else {
            self.report(id, entry, messages::unreadable(path, &full));
            return None;
        };
        let target = FileId(size(self.program.files.len()));
        let (tree, error) = match read(&source, target, false) {
            Ok(tree) => (Some(tree), None),
            Err(error) => (None, Some(error)),
        };

        self.ids.insert(full.clone(), target);
        self.program
            .files
            .push(SourceFile::new(full, tree, Some(entry)));
        if let Some(error) = error {
            self.program.order.push(target);
            self.report(target, entry, error);
        } else {
            self.visit(target, Some(entry));
        }
        Some(target)
    }

    fn report(&mut self, id: FileId, entry: usize, error: Error) {
        if id == FileId::MAIN {
            self.errors.push(error);
        } else {
            self.nested.entry(entry).or_default().push(error);
        }
    }
}
