//! Lo que conviene revisar de un programa sin errores. Ningún aviso impide ejecutarlo.
//!
//! - `usage`: bibliotecas y funciones que no se usan, y funciones que ocultan a las de una biblioteca.
//! - `tests`: pruebas que no comprueban nada, o que no se ejecutarán.
//! - `memory`: usos de la memoria que siempre fallarán, o que la pierden. `facts` es lo que se sabe de cada variable.

mod facts;
mod memory;
mod memory_messages;
mod tests;
mod usage;

use crate::document::Document;
use crate::problems::Problem;

pub fn find(document: &Document) -> Vec<Problem> {
    let mut problems = usage::find(document);

    problems.extend(tests::find(document));
    problems.extend(memory::find(document));
    problems
}
