//! Escribe los errores del SDK como los daba CLRS 3.0.0, para compararlos texto a texto.

use catalogo::number_text;
use catalogo::values::Kind;
use clrsc::{Code, Data, Declared, DeclaredKind, Detail, Error, FileId, PathProblem};

use crate::json::quote;
use crate::tree::location_json;

/// Los errores, en JSON. `paths` son los archivos del programa, si hay más de uno.
pub fn errors_json(errors: &[Error], paths: &[String]) -> String {
    list(errors, |error| {
        let (name, phase) = origin(error.code);

        object(&[
            ("name", quote(name)),
            ("message", quote(&error.message)),
            ("phase", quote(phase)),
            ("code", quote(error.code.text())),
            ("location", location_json(error.location, paths)),
            (
                "diagnostics",
                list(&error.details, |detail| {
                    detail_json(error.code, detail, paths)
                }),
            ),
        ])
    })
}

/// De qué parte de la 3.0.0 es un error.
const fn origin(code: Code) -> (&'static str, &'static str) {
    match code {
        Code::Lexical => ("LexicalError", "lexer"),
        Code::Indentation => ("IndentationError", "indentation"),
        Code::Syntax => ("ParserError", "parser"),
        Code::RepeatedFile
        | Code::FileNotFound
        | Code::UnreadableFile
        | Code::IncludeCycle
        | Code::IncludedFile => ("IncludeError", "link"),
        _ => ("SemanticError", "semantic"),
    }
}

fn detail_json(code: Code, detail: &Detail, paths: &[String]) -> String {
    let mut fields = Vec::new();

    // Los de lectura no repiten el código en cada problema.
    if !matches!(code, Code::Lexical | Code::Indentation | Code::Syntax) {
        fields.push(("code", quote(code.text())));
    }
    fields.push(("message", quote(&detail.message)));
    fields.push(("location", location_json(Some(detail.location), paths)));
    if let Some(data) = &detail.data {
        fields.push(("data", data_json(data, paths)));
    }
    if !detail.related.is_empty() {
        fields.push((
            "related",
            list(&detail.related, |related| {
                object(&[
                    ("message", quote(&related.message)),
                    ("location", location_json(related.location, paths)),
                ])
            }),
        ));
    }
    object(&fields)
}

fn data_json(data: &Data, paths: &[String]) -> String {
    let path_of = |file: FileId| quote(&paths[file.index()]);
    let include = |reason: &str, path: &str, rest: &[(&str, String)]| {
        let start = [
            ("kind", quote("include")),
            ("reason", quote(reason)),
            ("path", quote(path)),
        ];

        object(&[&start, rest].concat())
    };

    match data {
        Data::ArrayNotCreated { name } => object(&[
            ("kind", quote("array-not-initialized")),
            ("identifier", quote(name)),
        ]),
        Data::Indexing { name, is_index } => object(&[
            ("kind", quote("indexing")),
            ("reason", quote(if *is_index { "index" } else { "target" })),
            ("identifier", quote(name)),
        ]),
        Data::MissingLibrary { name, library } => object(&[
            ("kind", quote("missing-library")),
            ("identifier", quote(name)),
            ("library", quote(library.name())),
        ]),
        Data::SimilarName { similar } => {
            object(&[("kind", quote("similar-name")), ("similar", quote(similar))])
        }
        Data::UsedBeforeAssignment { name, hides_outer } => object(&[
            ("kind", quote("block-scope")),
            ("identifier", quote(name)),
            ("shadowsOuter", hides_outer.to_string()),
        ]),
        Data::OutOfScope {
            name,
            is_loop_variable,
        } => object(&[
            ("kind", quote("block-scope")),
            ("identifier", quote(name)),
            ("loopVariable", is_loop_variable.to_string()),
        ]),
        Data::StepNotPositive {
            value,
            is_descending,
        } => object(&[
            ("kind", quote("for-step")),
            ("reason", quote("not-positive")),
            ("value", number_text(*value)),
            ("descending", is_descending.to_string()),
        ]),
        Data::StepNotNumber {
            kind,
            is_descending,
        } => object(&[
            ("kind", quote("for-step")),
            ("reason", quote("not-number")),
            ("literal", quote(literal(*kind))),
            ("descending", is_descending.to_string()),
        ]),
        Data::IncludePath { path, problem } => object(&[
            ("kind", quote("include-path")),
            ("reason", quote(problem_name(*problem))),
            ("path", quote(path)),
        ]),
        Data::RepeatedLibrary {
            library,
            first_line,
        } => include(
            "duplicate",
            library.name(),
            &[
                ("library", quote(library.name())),
                ("firstLine", first_line.to_string()),
            ],
        ),
        Data::RepeatedFile {
            path,
            file,
            first_line,
        } => include(
            "duplicate",
            path,
            &[
                ("sourceId", quote(file)),
                ("firstLine", first_line.to_string()),
            ],
        ),
        Data::FileNotFound { path, file } => {
            include("not-found", path, &[("resolvedPath", quote(file))])
        }
        Data::UnreadableFile { path, file } => {
            include("unreadable", path, &[("sourceId", quote(file))])
        }
        Data::IncludeCycle { path, cycle } => include(
            "cycle",
            path,
            &[("cycle", list(cycle, |file| path_of(*file)))],
        ),
        Data::IncludedFile { path, file, codes } => include(
            "included-file",
            path,
            &[
                ("sourceId", file.map_or_else(|| "null".to_owned(), path_of)),
                ("codes", list(codes, |code| quote(code.text()))),
            ],
        ),
        Data::Collision {
            name,
            earlier,
            later,
        } => {
            let declared = |declared: &Declared| {
                object(&[
                    ("sourceId", path_of(declared.file)),
                    ("kind", quote(kind_name(declared.kind))),
                ])
            };

            object(&[
                ("kind", quote("include-collision")),
                ("name", quote(name)),
                ("earlier", declared(earlier)),
                ("later", declared(later)),
            ])
        }
    }
}

const fn literal(kind: Kind) -> &'static str {
    match kind {
        Kind::Number => "number",
        Kind::Text => "string",
        Kind::Boolean => "boolean",
        Kind::Null => "null",
        Kind::Array => "array",
        Kind::Function => "function",
        Kind::Pointer => "pointer",
    }
}

const fn problem_name(problem: PathProblem) -> &'static str {
    match problem {
        PathProblem::Empty => "empty",
        PathProblem::Backslash => "backslash",
        PathProblem::Drive => "drive",
        PathProblem::Network => "network",
        PathProblem::Prefix => "prefix",
        PathProblem::Extension => "extension",
        PathProblem::Library => "library",
    }
}

const fn kind_name(kind: DeclaredKind) -> &'static str {
    match kind {
        DeclaredKind::Variable => "variable",
        DeclaredKind::Function => "function",
        DeclaredKind::Parameter => "parameter",
        DeclaredKind::Structure => "structure",
    }
}

fn object(fields: &[(&str, String)]) -> String {
    let fields: Vec<_> = fields
        .iter()
        .map(|(name, json)| format!("\"{name}\":{json}"))
        .collect();

    format!("{{{}}}", fields.join(","))
}

fn list<T>(items: &[T], write: impl Fn(&T) -> String) -> String {
    let items: Vec<_> = items.iter().map(write).collect();

    format!("[{}]", items.join(","))
}
