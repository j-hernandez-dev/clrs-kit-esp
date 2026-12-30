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
mod index;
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
mod watch;

pub use codegen::Options as CompileOptions;
pub use errors::{Code, Data, Declared, DeclaredKind, Detail, Error, Related};
pub use index::{Index, Mention, Method};
pub use location::{FileId, Location};
pub use parser::MAXIMUM_LEVELS;
pub use paths::{
    PathProblem, normalize as normalize_path, path_problem, relative as relative_path,
    resolve as resolve_path,
};
pub use program::{Program, Sources, invalid_path as explain_path};
pub use semantics::symbols::{Declaration, Scope, ScopeId, ScopeKind, Symbol, SymbolId};
pub use stack::with_deep_stack;
pub use structure::is_empty_function;
pub use text::{decode as decode_text, find_similar, list_names};
pub use tokens::{Kind as TokenKind, Token};
pub use watch::{WatchSource, read_watch};

use parser::Failure;

/// Un programa analizado y sus errores, en el orden del archivo principal.
#[derive(Debug)]
pub struct Analysis {
    /// Nada, si el archivo principal tiene un error de sintaxis.
    pub program: Option<Program>,
    /// A qué se refiere cada nombre. Está siempre que hay un programa, aunque tenga errores.
    pub index: Option<Index>,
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
                index: None,
                errors: vec![error],
            };
        }
    };
    let semantics::Meaning {
        names,
        usages,
        errors,
    } = semantics::analyze(&program);
    let index = Index::new(names, &usages);
    // Si falta un archivo, los demás errores podrían ser consecuencia de eso.
    let errors = if link_errors.is_empty() {
        program.surface(errors)
    } else {
        link_errors
    };

    Analysis {
        program: Some(program),
        index: Some(index),
        errors,
    }
}

/// Compila un programa, o da sus errores. Uno con muchos niveles necesita [`with_deep_stack`].
pub fn compile(
    path: &str,
    source: &str,
    sources: &dyn Sources,
    options: CompileOptions,
) -> Result<bytecode::Program, Vec<Error>> {
    let (program, errors) = program::link(path, source, sources).map_err(|error| vec![error])?;

    if !errors.is_empty() {
        return Err(errors);
    }

    let mut meaning = semantics::analyze(&program);

    if meaning.errors.is_empty() {
        codegen::generate(&meaning, options).map_err(|error| vec![*error])
    } else {
        Err(program.surface(std::mem::take(&mut meaning.errors)))
    }
}

/// Lee un archivo y construye su árbol. Uno con muchos niveles necesita [`with_deep_stack`].
pub fn read_file(source: &str) -> Result<ast::File, Error> {
    read(source, FileId::MAIN, false)
}

/// Los símbolos de un texto que puede tener errores: los que no se reconocen se omiten. Los comentarios de bloque van aparte.
pub fn scan(source: &str) -> (Vec<Token>, Vec<Token>) {
    let (lexer::Lexed { tokens, comments }, _) = lexer::scan(source, FileId::MAIN);

    (tokens, comments)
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
