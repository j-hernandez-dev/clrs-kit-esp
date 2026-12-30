//! Lo que no se usa, y lo que oculta algo de una biblioteca.

use std::collections::HashSet;

use catalogo::memory::is_type;
use catalogo::testing::{is_cases, is_test, is_test_file};
use catalogo::{ENTRY_FUNCTION, Library};
use clrsc::ast::{ExpressionKind, StatementKind};
use clrsc::{FileId, Index, Program, Related};

use crate::calls::CallGraph;
use crate::document::Document;
use crate::problems::{Problem, Severity};
use crate::walk::{all_expressions, all_statements};

pub fn find(document: &Document) -> Vec<Problem> {
    let Some(((program, index), calls)) = document.meaning().zip(document.calls()) else {
        return Vec::new();
    };
    let is_tests = document.path().is_some_and(is_test_file);
    let mut problems = unused_libraries(program, index);

    problems.extend(unused_functions(calls, is_tests));
    problems.extend(hidden_functions(program, calls));
    problems
}

/// Las bibliotecas que incluye el documento y de las que no usa nada. Un archivo que sólo declara funciones y variables no se
/// revisa: otros pueden incluirlo y usar las bibliotecas a través de él.
fn unused_libraries(program: &Program, index: &Index) -> Vec<Problem> {
    let main = program.main();
    let is_program = main
        .statements
        .iter()
        .any(|statement| match &statement.kind {
            StatementKind::Function(function) => {
                function.structure.is_none() && function.name.text == ENTRY_FUNCTION
            }
            StatementKind::Assignment { .. } => false,
            _ => true,
        });

    if !is_program {
        return Vec::new();
    }

    let mut used: Vec<_> = index
        .mentions()
        .iter()
        .filter(|mention| mention.is_read && mention.place.file == FileId::MAIN)
        .filter_map(|mention| index.symbol(mention.symbol).library)
        .collect();
    let statements = all_statements(&main.statements);

    // `*p`, `p.campo` y `p.Metodo()` son de la biblioteca de memoria, aunque no nombren nada de ella.
    if all_expressions(&statements).any(|(expression, _)| {
        matches!(
            expression.kind,
            ExpressionKind::Dereference(_)
                | ExpressionKind::Field { .. }
                | ExpressionKind::MethodCall { .. }
        )
    }) {
        used.push(Library::Memory);
    }

    main.includes
        .iter()
        .filter(|include| {
            Library::from_name(&include.path.text).is_some_and(|library| !used.contains(&library))
        })
        .map(|include| Problem {
            is_unnecessary: true,
            ..Problem::new(
                "CLRS_UNUSED_LIBRARY",
                Severity::Hint,
                include.location,
                format!(
                    "Este archivo no usa ninguna función de «{}».",
                    include.path.text
                ),
            )
        })
        .collect()
}

/// Un archivo sin `Principal` ni llamadas a sus funciones en el nivel principal es una biblioteca: sus funciones las usan
/// otros. En uno de pruebas, las pruebas y las funciones que les dan datos se ejecutan sin que nadie las llame.
fn unused_functions(calls: &CallGraph, is_tests: bool) -> Vec<Problem> {
    let functions: Vec<_> = calls.functions().collect();
    let is_own = |place: usize| {
        functions
            .iter()
            .any(|(other, function)| *other == place && function.location.file == FileId::MAIN)
    };
    let entry = functions
        .iter()
        .find(|(_, function)| function.name == ENTRY_FUNCTION)
        .map(|(place, _)| *place);
    let has_entry = entry.is_some_and(is_own)
        || calls
            .called_by(0)
            .any(|(_, place)| place.file == FileId::MAIN);

    if !has_entry {
        return Vec::new();
    }

    let mut reached = HashSet::new();
    let mut pending: Vec<_> = std::iter::once(0).chain(entry).collect();

    if is_tests {
        pending.extend(
            functions
                .iter()
                .filter(|(_, function)| is_test(&function.name) || is_cases(&function.name))
                .map(|(place, _)| *place),
        );
    }
    while let Some(place) = pending.pop() {
        if reached.insert(place) {
            pending.extend(calls.called_by(place).map(|(callee, _)| callee));
        }
    }

    functions
        .into_iter()
        .filter(|(place, function)| {
            function.location.file == FileId::MAIN && !reached.contains(place)
        })
        .map(|(_, function)| {
            let kind = if function.name.contains('.') {
                "El método"
            } else {
                "La función"
            };

            Problem::new(
                "CLRS_UNUSED_FUNCTION",
                Severity::Hint,
                function.selection,
                format!(
                    "{kind} «{}» no es alcanzable desde el flujo global ni desde {ENTRY_FUNCTION}.",
                    function.name
                ),
            )
        })
        .collect()
}

/// Gana la función del programa, pero sólo en los archivos que la ven. El aviso evita que se confunda con la de la biblioteca.
fn hidden_functions(program: &Program, calls: &CallGraph) -> Vec<Problem> {
    calls
        .functions()
        .filter_map(|(_, function)| {
            let name = &function.name;
            let library =
                Library::of(name).filter(|library| program.uses(FileId::MAIN, *library))?;
            let hidden = if is_type(name) {
                "el tipo"
            } else {
                "la función"
            };
            let place = function.selection;
            let hides = format!("oculta {hidden} del mismo nombre de «{}»", library.name());
            let warn = |location, message: String| {
                Problem::new(
                    "CLRS_LIBRARY_FUNCTION_SHADOWED",
                    Severity::Warning,
                    location,
                    message,
                )
            };

            if place.file == FileId::MAIN {
                return Some(warn(
                    place,
                    format!(
                        "La función «{name}» {hides}. En este archivo y en los que lo incluyan, las llamadas a \
                         «{name}» usan tu función."
                    ),
                ));
            }

            // La de un archivo incluido se avisa donde se incluye.
            let file = program.name(place.file);

            Some(Problem {
                related: vec![Related {
                    message: format!("Aquí se declara «{name}»."),
                    location: Some(place),
                }],
                ..warn(
                    program.entry(place.file)?.path.location,
                    format!(
                        "La función «{name}» de «{file}» {hides}. En este archivo, las llamadas a «{name}» usan la \
                         de «{file}»."
                    ),
                )
            })
        })
        .collect()
}
