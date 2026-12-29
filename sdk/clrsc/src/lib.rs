//! clrsc, el compilador de CLRS: lee un programa, encuentra sus errores y genera bytecode.
//!
//! No ejecuta programas ni conoce la terminal o los editores.
//!
//! La lectura va por pasos, y se detiene en el primero que falla: `lexer` separa los símbolos,
//! `structure` marca los bloques según la sangría y `parser` construye el árbol.

pub mod ast;
mod errors;
mod lexer;
mod lexer_messages;
mod location;
mod parser;
mod stack;
mod structure;
mod syntax_messages;
mod tokens;

pub use errors::{Detail, DetailData, Error, Phase};
pub use location::Location;
pub use parser::MAXIMUM_LEVELS;
pub use stack::with_deep_stack;

use parser::Failure;

/// Lee un archivo y construye su árbol. Uno con muchos niveles necesita [`with_deep_stack`].
pub fn read_program(source: &str) -> Result<ast::Program, Error> {
    read(source, false)
}

/// Lee unas líneas de un programa, con la sangría que tenían en él.
pub fn read_fragment(source: &str) -> Result<ast::Program, Error> {
    read(source, true)
}

fn read(source: &str, is_fragment: bool) -> Result<ast::Program, Error> {
    let lexed = lexer::read_tokens(source)?;
    let tokens = structure::add_structure(source, &lexed, is_fragment)?;

    parser::parse(source, &tokens).map_err(|failure| match failure {
        Failure::Unexpected(unexpected) => syntax_messages::explain(source, &tokens, &unexpected),
        Failure::TooManyLevels => syntax_messages::too_many_levels(),
        Failure::NumbersOutOfRange(places) => syntax_messages::numbers_out_of_range(places),
    })
}
