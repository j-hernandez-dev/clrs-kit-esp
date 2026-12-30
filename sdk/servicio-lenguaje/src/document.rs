//! Un documento abierto en un editor, analizado junto con los archivos que incluye.

use std::cell::{OnceCell, RefCell};
use std::collections::HashMap;
use std::io;
use std::rc::Rc;

use catalogo::Library;
use clrsc::ast::File;
use clrsc::{
    Analysis, FileId, Index, Location, Program, Sources, analyze, explain_path, path_problem,
};

use crate::calls::CallGraph;
use crate::header::{SeenFile, follow_includes, included_libraries};
use crate::problems::{Problem, Severity};
use crate::reading::{IncludedReading, Reading};
use crate::text::Text;
use crate::warnings;

/// La ruta con la que se analiza un documento que todavía no se ha guardado.
const UNSAVED: &str = "/documento.clrs";

/// Un documento y todo lo que se sabe de él.
#[derive(Debug)]
pub struct Document {
    text: Text,
    path: Option<String>,
    program: Option<Program>,
    index: Option<Index>,
    reading: Reading,
    libraries: Vec<Library>,
    dependencies: Vec<String>,
    /// La ruta de cada archivo que incluye y la marca de su texto.
    marks: Vec<(String, u64)>,
    errors: Vec<Problem>,
    calls: OnceCell<Option<CallGraph>>,
    warnings: OnceCell<Vec<Problem>>,
}

impl Document {
    /// Analiza un texto. `path` es su ruta normalizada, si está guardado; `sources`, de dónde salen los archivos que incluye.
    pub fn open(path: Option<&str>, source: &str, sources: &dyn Sources) -> Self {
        let recorder = Recorder {
            sources,
            texts: RefCell::default(),
            looked_for: RefCell::default(),
        };
        let Analysis {
            program,
            index,
            errors,
        } = match path {
            Some(path) => analyze(path, source, &recorder),
            None => analyze(UNSAVED, source, &Nothing),
        };
        let first_file = path
            .is_none()
            .then(|| first_included_file(program.as_ref()?.main()))
            .flatten();
        // Sin una carpeta desde la que buscar no hay programa que unir.
        let (errors, index) = match first_file {
            Some(place) => (
                explain_unsaved(program.as_ref().map(Program::main), place),
                None,
            ),
            None => (
                errors.into_iter().flat_map(Problem::from_error).collect(),
                index,
            ),
        };
        let files = match (path, &program) {
            (None, _) => Vec::new(),
            (Some(_), Some(program)) => recorder.files_of(program),
            (Some(path), None) => follow_includes(path, source, &recorder),
        };
        let libraries =
            included_libraries(std::iter::once(source).chain(files.iter().map(|file| &*file.text)));
        let marks = files
            .iter()
            .map(|file| (file.path.clone(), mark_of(&file.path, &file.text)))
            .collect();
        let included = files
            .iter()
            .map(|file| IncludedReading {
                name: Rc::from(&*file.name),
                reading: Rc::new(Reading::new(&file.text, Vec::new())),
            })
            .collect();

        Self {
            text: Text::new(source),
            path: path.map(str::to_owned),
            program,
            index,
            reading: Reading::new(source, included),
            libraries,
            dependencies: recorder.looked_for.into_inner(),
            marks,
            errors,
            calls: OnceCell::new(),
            warnings: OnceCell::new(),
        }
    }

    /// Su texto.
    pub const fn text(&self) -> &Text {
        &self.text
    }

    /// Su ruta, si está guardado.
    pub fn path(&self) -> Option<&str> {
        self.path.as_deref()
    }

    /// El programa, con los archivos que incluye. Nada, si el documento tiene un error de sintaxis.
    pub const fn program(&self) -> Option<&Program> {
        self.program.as_ref()
    }

    /// Los archivos que decidieron el resultado, también los que se buscaron y no existen. Si cambia uno, hay que volver a
    /// analizar.
    pub fn dependencies(&self) -> &[String] {
        &self.dependencies
    }

    /// La ruta de uno de los archivos del programa. La del documento no se sabe si no está guardado.
    pub fn path_of(&self, file: FileId) -> Option<&str> {
        if file == FileId::MAIN {
            self.path()
        } else {
            self.program.as_ref()?.paths().nth(file.index())
        }
    }

    /// La marca de un archivo incluido: mientras sea la misma, su texto no ha cambiado.
    pub fn mark_of(&self, file: FileId) -> Option<u64> {
        let path = self.path_of(file)?;

        self.marks
            .iter()
            .find(|(known, _)| known == path)
            .map(|(_, mark)| *mark)
    }

    /// Sus errores. Sin ninguno, el programa se puede ejecutar.
    pub fn errors(&self) -> &[Problem] {
        &self.errors
    }

    /// Lo que conviene revisar de un programa sin errores.
    pub fn warnings(&self) -> &[Problem] {
        self.warnings.get_or_init(|| {
            if self.is_correct() {
                warnings::find(self)
            } else {
                Vec::new()
            }
        })
    }

    /// Si no tiene errores.
    pub fn is_correct(&self) -> bool {
        self.errors.is_empty()
    }

    /// El programa y a qué se refiere cada nombre, si se sabe.
    pub(crate) fn meaning(&self) -> Option<(&Program, &Index)> {
        self.program.as_ref().zip(self.index.as_ref())
    }

    pub(crate) fn calls(&self) -> Option<&CallGraph> {
        self.calls
            .get_or_init(|| {
                let (program, index) = self.meaning()?;

                Some(CallGraph::new(program, index))
            })
            .as_ref()
    }

    pub(crate) const fn reading(&self) -> &Reading {
        &self.reading
    }

    /// Si incluye una biblioteca, también a través de otro archivo.
    pub(crate) fn has_library(&self, library: Library) -> bool {
        self.libraries.contains(&library)
    }
}

/// Anota los archivos que se buscan y lo que tienen.
struct Recorder<'a> {
    sources: &'a dyn Sources,
    texts: RefCell<HashMap<String, String>>,
    looked_for: RefCell<Vec<String>>,
}

impl Recorder<'_> {
    /// Los que incluye un programa, en el orden en que se ejecutan.
    fn files_of(&self, program: &Program) -> Vec<SeenFile> {
        let mut texts = self.texts.borrow_mut();
        let paths: Vec<_> = program.paths().collect();

        program
            .order()
            .iter()
            .filter(|&&file| file != FileId::MAIN)
            .filter_map(|&file| {
                let path = paths[file.index()];

                Some(SeenFile {
                    path: path.to_owned(),
                    name: program.name(file),
                    text: texts.remove(path)?,
                })
            })
            .collect()
    }
}

impl Sources for Recorder<'_> {
    fn find(&self, path: &str) -> Option<String> {
        let found = self.sources.find(path);
        let mut looked_for = self.looked_for.borrow_mut();
        let known = found.as_deref().unwrap_or(path);

        if !looked_for.iter().any(|other| other == known) {
            looked_for.push(known.to_owned());
        }
        drop(looked_for);
        found
    }

    fn read(&self, path: &str) -> io::Result<String> {
        let text = self.sources.read(path)?;

        self.texts
            .borrow_mut()
            .insert(path.to_owned(), text.clone());
        Ok(text)
    }
}

/// FNV-1a de 64 bits, de la ruta y el texto.
fn mark_of(path: &str, text: &str) -> u64 {
    [path, "\0", text]
        .iter()
        .flat_map(|part| part.bytes())
        .fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        })
}

/// Ningún archivo.
struct Nothing;

impl Sources for Nothing {
    fn find(&self, _path: &str) -> Option<String> {
        None
    }

    fn read(&self, _path: &str) -> io::Result<String> {
        Err(io::ErrorKind::NotFound.into())
    }
}

/// El lugar de la primera inclusión que no es una biblioteca.
fn first_included_file(file: &File) -> Option<Location> {
    file.includes
        .iter()
        .map(|include| &include.path)
        .find(|path| !Library::is_library(&path.text))
        .map(|path| path.location)
}

/// Sin poder buscar los archivos se dice por qué y, antes, qué rutas están mal escritas.
fn explain_unsaved(file: Option<&File>, place: Location) -> Vec<Problem> {
    file.into_iter()
        .flat_map(|file| &file.includes)
        .filter_map(|include| {
            Some(explain_path(
                &include.path,
                path_problem(&include.path.text)?,
            ))
        })
        .flat_map(Problem::from_error)
        .chain([Problem::new(
            "CLRS_INCLUDE_UNSAVED",
            Severity::Error,
            place,
            "Para usar «incluir», guarda primero el archivo: las rutas de los archivos incluidos se calculan desde su carpeta.",
        )])
        .collect()
}
