//! clrsc, el compilador de CLRS: lee un programa, encuentra sus errores y genera bytecode.
//!
//! No ejecuta programas ni conoce la terminal o los editores.
//!
//! 1. **Lectura.** `lexer` separa los símbolos, `structure` marca los bloques según la sangría y `parser`
//!    construye el árbol. Se detiene en el primer paso que falla.
//! 2. **Unión.** `program` reúne el archivo con los que incluye.
//! 3. **Significado.** `semantics` decide a qué se refiere cada nombre y busca lo que fallaría siempre.
//! 4. **Generación.** `codegen` escribe el bytecode de un programa sin errores.

pub mod ast;
mod codegen;
mod errors;
mod lexer;
mod lexer_messages;
mod location;
mod parser;
mod paths;
mod program;
mod semantics;
mod stack;
mod structure;
mod syntax_messages;
mod text;
mod tokens;

pub use codegen::Failure as CompileFailure;
pub use errors::{Code, Data, Declared, DeclaredKind, Detail, Error, Related};
pub use location::{FileId, Location};
pub use parser::MAXIMUM_LEVELS;
pub use paths::{PathProblem, normalize as normalize_path};
pub use program::{Program, Sources};
pub use stack::with_deep_stack;

use codegen::Mode;
use parser::Failure;

/// Un programa analizado y sus errores, en el orden del archivo principal.
#[derive(Debug)]
pub struct Analysis {
    /// Nada, si el archivo principal tiene un error de sintaxis.
    pub program: Option<Program>,
    /// Sin ninguno, el programa se puede ejecutar.
    pub errors: Vec<Error>,
}

/// Analiza un programa a partir de su archivo principal. `path` es su ruta normalizada; sólo importa si
/// incluye otros. Uno con muchos niveles necesita [`with_deep_stack`].
pub fn analyze(path: &str, source: &str, sources: &dyn Sources) -> Analysis {
    let (program, link_errors) = match program::link(path, source, sources) {
        Ok(linked) => linked,
        Err(error) => {
            return Analysis {
                program: None,
                errors: vec![error],
            };
        }
    };
    // Si falta un archivo, los demás errores podrían ser consecuencia de eso.
    let errors = if link_errors.is_empty() {
        program.surface(semantics::analyze(&program).errors)
    } else {
        link_errors
    };

    Analysis {
        program: Some(program),
        errors,
    }
}

/// Compila un programa. Uno con muchos niveles necesita [`with_deep_stack`].
pub fn compile(
    path: &str,
    source: &str,
    sources: &dyn Sources,
) -> Result<bytecode::Program, CompileFailure> {
    generate(path, source, sources, Mode::Run)
}

/// Compila un archivo para ejecutar sus pruebas, que son sus funciones `Probar…`. Con `measures_coverage`, cada una dice
/// además por dónde pasó: se mide el código de los archivos que incluye o, si no incluye ninguno, el del mismo archivo
/// que no es de las pruebas.
pub fn compile_tests(
    path: &str,
    source: &str,
    sources: &dyn Sources,
    measures_coverage: bool,
) -> Result<bytecode::Program, CompileFailure> {
    generate(path, source, sources, Mode::Test { measures_coverage })
}

fn generate(
    path: &str,
    source: &str,
    sources: &dyn Sources,
    mode: Mode,
) -> Result<bytecode::Program, CompileFailure> {
    let (program, errors) = program::link(path, source, sources)
        .map_err(|error| CompileFailure::Errors(vec![error]))?;

    if !errors.is_empty() {
        return Err(CompileFailure::Errors(errors));
    }

    let mut meaning = semantics::analyze(&program);

    if meaning.errors.is_empty() {
        codegen::generate(&meaning, mode)
    } else {
        Err(CompileFailure::Errors(
            program.surface(std::mem::take(&mut meaning.errors)),
        ))
    }
}

/// Lee un archivo y construye su árbol. Uno con muchos niveles necesita [`with_deep_stack`].
pub fn read_file(source: &str) -> Result<ast::File, Error> {
    read(source, FileId::MAIN, false)
}

/// Lee unas líneas de un programa, con la sangría que tenían en él.
pub fn read_fragment(source: &str) -> Result<ast::File, Error> {
    read(source, FileId::MAIN, true)
}

fn read(source: &str, file: FileId, is_fragment: bool) -> Result<ast::File, Error> {
    let lexed = lexer::read_tokens(source, file)?;
    let tokens = structure::add_structure(source, &lexed, is_fragment)?;

    parser::parse(source, &tokens).map_err(|failure| match failure {
        Failure::Unexpected(unexpected) => syntax_messages::explain(source, &tokens, &unexpected),
        Failure::TooManyLevels => syntax_messages::too_many_levels(),
        Failure::NumbersOutOfRange(places) => syntax_messages::numbers_out_of_range(places),
    })
}
