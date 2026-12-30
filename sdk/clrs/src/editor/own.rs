//! Lo que no está en LSP: el árbol de un programa, las pruebas de un archivo y el catálogo de las bibliotecas.

use catalogo::memory::Type;
use catalogo::{Accepts, Cost, Library, help_for};
use servicio_lenguaje::{Document, Text, find_tests};

use super::shapes::range;
use crate::json::{Object, list, quote};
use crate::tree;

/// `clrs/program`: los archivos de un programa, el árbol de cada uno y en qué orden se ejecutan. El primero es el documento.
pub fn program(document: &Document) -> String {
    let Some(program) = document.program() else {
        return "null".to_owned();
    };
    let paths = tree::paths_of(program);
    let files = tree::files_json(program, &paths);
    let order = program.order().iter().map(|file| file.index().to_string());

    Object::new()
        .field(
            "isCorrect",
            if document.is_correct() {
                "true"
            } else {
                "false"
            },
        )
        .list("files", files)
        .list("order", order)
        .end()
}

/// `clrs/tests`: las pruebas de un texto, o por qué no se pueden leer. No hace falta que esté abierto.
pub fn tests(source: &str) -> String {
    match find_tests(source) {
        Ok(tests) => {
            let text = Text::new(source);

            Object::new()
                .list(
                    "tests",
                    tests.iter().map(|test| {
                        Object::new()
                            .text("name", &test.name)
                            .text("title", &test.title)
                            .list("tags", test.tags.iter().map(|tag| quote(tag)))
                            .field("hasCases", if test.has_cases { "true" } else { "false" })
                            .field("range", range(&text, test.location))
                            .end()
                    }),
                )
                .end()
        }
        Err(problem) => {
            let problem = problem.map_or_else(
                || "null".to_owned(),
                |problem| {
                    Object::new()
                        .text("message", &problem.message)
                        .optional(
                            "line",
                            problem.location.map(|place| place.start_line.to_string()),
                        )
                        .end()
                },
            );

            Object::new().field("problem", problem).end()
        }
    }
}

/// `clrs/catalog`: las bibliotecas, sus funciones y los tipos de la memoria.
pub fn catalog() -> String {
    let libraries = Library::ALL.into_iter().map(|library| {
        Object::new()
            .text("name", library.name())
            .text("documentation", library.help())
            .list("functions", library.functions().iter().map(function))
            .end()
    });
    let types = Type::ALL.into_iter().map(|kind| {
        Object::new()
            .text("name", kind.name())
            .text("library", Library::Memory.name())
            .field("size", kind.size().to_string())
            .text("documentation", &kind.help())
            .end()
    });

    Object::new()
        .list("libraries", libraries)
        .list("types", types)
        .end()
}

fn function(function: &catalogo::Function) -> String {
    let help = help_for(function.name);
    let parameters = function
        .parameters
        .iter()
        .enumerate()
        .map(|(index, parameter)| {
            Object::new()
                .text("name", parameter.name)
                .optional(
                    "documentation",
                    help.and_then(|help| help.parameters.get(index))
                        .map(|text| quote(text)),
                )
                .optional(
                    "isOptional",
                    (index >= function.minimum()).then(|| "true".to_owned()),
                )
                .optional(
                    "isType",
                    matches!(parameter.accepts, Accepts::Type | Accepts::TypeOrValue)
                        .then(|| "true".to_owned()),
                )
                .end()
        });

    Object::new()
        .text("name", function.name)
        .list("parameters", parameters)
        .optional("returns", help.map(|help| quote(help.returns)))
        .optional("documentation", help.map(|help| quote(&help.documentation)))
        .optional(
            "cost",
            help.and_then(|help| help.cost).map(|cost| match cost {
                Cost::Order(order) => Object::new().text("formula", order).end(),
                Cost::Work(formula, detail) => Object::new()
                    .text("formula", formula)
                    .text("detail", detail)
                    .end(),
            }),
        )
        .end()
}

/// Los nombres de las peticiones propias, para que un editor sepa que están.
pub fn abilities() -> String {
    list(["clrs/program", "clrs/tests", "clrs/catalog"].map(quote))
}
