//! Lo que no está en LSP: el árbol de un programa, sus errores, y otras cosas que usan los diagramas, los requisitos, los informes y el
//! panel de pruebas de la extensión.

use catalogo::memory::Type;
use catalogo::{Accepts, Cost, Library, help_for};
use clrsc::ast::File;
use clrsc::{FileId, Program, read_file, read_fragment};
use servicio_lenguaje::{
    Document, Problem, Text, WordKind, color_words, find_tests, functions_by_line,
};

use super::shapes::range;
use crate::json::{Object, Value, list, quote};
use crate::tree;

/// Las peticiones propias, para que un editor sepa que están.
const REQUESTS: [&str; 6] = [
    "clrs/program",
    "clrs/tree",
    "clrs/functions",
    "clrs/words",
    "clrs/tests",
    "clrs/catalog",
];

/// Contesta a una petición que no es sobre ningún documento: a lo sumo, sobre un texto. Nada, si no es una de ellas.
pub fn answer(method: &str, parameters: &Value<'_>) -> Option<String> {
    let text = || {
        parameters
            .get("text")
            .and_then(Value::as_text)
            .unwrap_or_default()
    };

    Some(match method {
        "clrs/tree" => {
            let is_fragment = parameters.get("isFragment").is_some_and(Value::is_true);

            syntax(text(), is_fragment)
        }
        "clrs/functions" => functions(text()),
        "clrs/words" => words(text()),
        "clrs/tests" => tests(text()),
        "clrs/catalog" => catalog(),
        _ => return None,
    })
}

/// `clrs/program`: los errores de un programa, el árbol de cada uno de sus archivos y en qué orden se ejecutan. El primero es el
/// documento. Si tiene un error de sintaxis, no hay ninguno.
///
/// `known` son las marcas de los archivos incluidos cuyo árbol ya tiene el editor: no se le vuelve a enviar.
pub fn program(document: &Document, parameters: &Value<'_>) -> String {
    let known: Vec<_> = parameters
        .get("known")
        .map_or(&[][..], Value::items)
        .iter()
        .filter_map(Value::as_text)
        .collect();
    let program = document.program();
    let files = program.map_or_else(Vec::new, |program| files_of(document, program, &known));
    let order = program.map_or(&[][..], Program::order);

    Object::new()
        .field("isCorrect", document.is_correct().to_string())
        .list("problems", document.errors().iter().map(problem_json))
        .list("files", files)
        .list("order", order.iter().map(|file| file.index().to_string()))
        .end()
}

fn files_of(document: &Document, program: &Program, known: &[&str]) -> Vec<String> {
    // La ruta de un documento sin guardar no se sabe.
    let paths = document
        .path()
        .map(|_| tree::paths_of(program))
        .unwrap_or_default();
    let ids = || program.files().map(|(id, _)| id);
    let describe = |id: FileId| {
        let libraries = Library::ALL
            .into_iter()
            .filter(|&library| program.uses(id, library));
        let mark = document.mark_of(id).map(|mark| format!("{mark:016x}"));
        let is_known = mark.as_deref().is_some_and(|mark| known.contains(&mark));
        let tree = (!is_known).then(|| {
            optional(program.tree(id), |file: &File| {
                tree::file_json(file, &paths)
            })
        });

        Object::new()
            .field("path", optional(document.path_of(id), quote))
            .text("name", &program.name(id))
            .list(
                "sees",
                ids()
                    .filter(|&other| program.sees(id, other))
                    .map(|other| other.index().to_string()),
            )
            .list("libraries", libraries.map(|library| quote(library.name())))
            .optional("mark", mark.as_deref().map(quote))
            .optional("tree", tree)
            .end()
    };

    ids().map(describe).collect()
}

/// `clrs/tree`: el árbol de un texto, sin mirar los archivos que incluye, o por qué no se puede leer. `is_fragment`: si son unas líneas
/// de un programa, con la sangría que tenían en él.
fn syntax(source: &str, is_fragment: bool) -> String {
    let read = if is_fragment {
        read_fragment(source)
    } else {
        read_file(source)
    };
    let (tree, problems) = match read {
        Ok(file) => (tree::file_json(&file, &[]), Vec::new()),
        Err(error) => ("null".to_owned(), Problem::from_error(error)),
    };

    Object::new()
        .field("tree", tree)
        .list("problems", problems.iter().map(problem_json))
        .end()
}

fn problem_json(problem: &Problem) -> String {
    Object::new()
        .text("code", problem.code)
        .text("message", &problem.message)
        .field("location", tree::location_json(problem.location, &[]))
        .end()
}

/// `clrs/functions`: en qué función está el código de cada línea, también si el texto tiene errores. Cada elemento es
/// `[línea, función]`, y vale hasta el siguiente. La función es `null` fuera de todas.
fn functions(source: &str) -> String {
    list(
        functions_by_line(source)
            .iter()
            .map(|(line, name)| list([line.to_string(), optional(name.as_deref(), quote)])),
    )
}

/// `clrs/words`: las palabras con color de un texto. Cada una es `[línea, columna, longitud, clase]`.
fn words(source: &str) -> String {
    list(color_words(source).iter().map(|(place, kind)| {
        let kind = match kind {
            WordKind::Keyword => "keyword",
            WordKind::Function => "function",
            WordKind::Number => "number",
            WordKind::Text => "string",
        };

        list([
            place.start_line.to_string(),
            place.start_column.to_string(),
            (place.end_column + 1 - place.start_column).to_string(),
            quote(kind),
        ])
    }))
}

fn optional<T>(value: Option<T>, write: impl FnOnce(T) -> String) -> String {
    value.map_or_else(|| "null".to_owned(), write)
}

/// `clrs/tests`: las pruebas de un texto, o por qué no se pueden leer.
fn tests(source: &str) -> String {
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
                            .field("hasCases", test.has_cases.to_string())
                            .field("range", range(&text, test.location))
                            .end()
                    }),
                )
                .end()
        }
        Err(problem) => {
            let problem = optional(problem, |problem| {
                Object::new()
                    .text("message", &problem.message)
                    .optional(
                        "line",
                        problem.location.map(|place| place.start_line.to_string()),
                    )
                    .end()
            });

            Object::new().field("problem", problem).end()
        }
    }
}

/// `clrs/catalog`: las bibliotecas, sus funciones y los tipos de la memoria.
fn catalog() -> String {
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

/// Los nombres de las peticiones propias.
pub fn abilities() -> String {
    list(REQUESTS.map(quote))
}
