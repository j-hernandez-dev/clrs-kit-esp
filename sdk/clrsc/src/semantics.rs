//! El significado de un programa: a qué se refiere cada nombre y qué fallaría siempre.
//!
//! `binder` recorre el programa y da un símbolo a cada nombre. `values` calcula qué clases de valor puede
//! tener cada expresión. Con eso, cada archivo de `rules` busca una clase de error; lo que depende de lo
//! que ocurra al ejecutar se comprueba entonces.

pub(crate) mod binder;
mod rules;
pub(crate) mod symbols;
pub(crate) mod usages;
pub(crate) mod values;

pub(crate) use rules::calls::explain_library_arguments;
pub(crate) use rules::gui::Pace;

use crate::errors::Error;
use crate::program::Program;
use symbols::Names;
use usages::Usages;

/// Lo que se sabe de un programa.
pub(crate) struct Meaning<'a> {
    /// A qué se refiere cada nombre.
    pub names: Names<'a>,
    /// Dónde se usa cada cosa.
    pub usages: Usages<'a>,
    /// Sus errores, en el orden en que se ejecutan sus archivos.
    pub errors: Vec<Error>,
}

pub(crate) fn analyze(program: &Program) -> Meaning<'_> {
    let (names, mut errors) = binder::bind(program);
    let usages = Usages::collect(program);
    let values = values::Values::solve(&names, &usages);

    rules::gui::check(&names, &usages, &mut errors);
    rules::indexing::check(&names, &usages, &values, &mut errors);
    rules::types::check(&names, &usages, &mut errors);
    rules::calls::check(&names, &usages, &mut errors);
    rules::pointers::check(&names, &usages, &values, &mut errors);
    rules::fields::check(&names, &usages, &values, &mut errors);

    // Los cuerpos de las funciones se recorren al final, pero sus errores se leen en el orden del archivo.
    errors.sort_by_key(|error| {
        error.location.map(|place| {
            (
                program.position(place.file),
                place.start_line,
                place.start_column,
            )
        })
    });

    Meaning {
        names,
        usages,
        errors,
    }
}
