//! La respuesta a cada petición sobre un documento.

use std::fs;

use servicio_lenguaje::{
    FolderEntry, FormatOptions, Position, caller_at, color_names, correct, definitions, explain,
    explain_call, format, include_links, incoming_calls, outgoing_calls, outline, parameter_hints,
    prepare_renaming, references, rename, suggest, suggest_paths, suggest_tags,
};

use super::own;
use super::shapes::{
    Shaper, call_help, colors, parameter_hint, read_position, read_range, tag_suggestion,
};
use crate::json::{Value, list};

/// Lo que se sabe del editor.
#[derive(Debug, Default, Clone, Copy)]
pub struct Abilities {
    /// Sabe pasar de un argumento a otro al escribir una llamada.
    pub snippets: bool,
    /// Sabe enseñar una explicación: ver `docs/sdk/editores.md`.
    pub explanations: bool,
    /// Quiere saber cuándo cambia un programa por uno de los archivos que incluye.
    pub program_changes: bool,
}

/// Una respuesta y, si lo hay, algo que conviene decir a la persona.
pub struct Answer {
    pub result: String,
    pub notice: Option<String>,
}

impl From<String> for Answer {
    fn from(result: String) -> Self {
        Self {
            result,
            notice: None,
        }
    }
}

const NOTHING: &str = "null";

/// Contesta a una petición. Nada, si no se conoce. El error es para la persona.
pub fn answer(
    method: &str,
    parameters: &Value<'_>,
    shaper: Shaper<'_>,
    abilities: Abilities,
) -> Option<Result<Answer, String>> {
    let document = shaper.document;
    let position = parameters
        .get("position")
        .and_then(read_position)
        .unwrap_or(Position { line: 1, column: 1 });
    let optional = |found: Option<String>| found.unwrap_or_else(|| NOTHING.to_owned());
    let result = match method {
        "textDocument/completion" => complete(parameters, position, shaper, abilities),
        "textDocument/hover" => optional(
            explain(document, position).map(|explanation| shaper.explanation(&explanation)),
        ),
        "textDocument/signatureHelp" => {
            optional(explain_call(document, position).map(|help| call_help(&help)))
        }
        "textDocument/inlayHint" => {
            let (first, last) = parameters
                .get("range")
                .and_then(read_range)
                .unwrap_or(EVERYTHING);

            list(
                parameter_hints(document, first, last)
                    .iter()
                    .map(parameter_hint),
            )
        }
        "textDocument/semanticTokens/full" => colors(&color_names(document)),
        "textDocument/documentSymbol" => {
            list(outline(document).iter().map(|item| shaper.outline(item)))
        }
        "textDocument/definition" => shaper.locations(definitions(document, position)),
        "textDocument/references" => {
            let includes_declaration = parameters
                .get("context")
                .and_then(|context| context.get("includeDeclaration"))
                .is_some_and(Value::is_true);

            shaper.locations(references(document, position, includes_declaration))
        }
        "textDocument/documentLink" => list(
            include_links(document, shaper.files)
                .iter()
                .map(|link| shaper.link(link.location, &link.target, &link.name)),
        ),
        "textDocument/formatting" => shaper.replaced(format(document, format_options(parameters))),
        "textDocument/codeAction" => corrections(parameters, shaper, abilities),
        "textDocument/prepareRename" => {
            return Some(
                prepare_renaming(document, position)
                    .map(|(name, place)| shaper.prepared(&name, place).into()),
            );
        }
        "textDocument/rename" => {
            let name = parameters
                .get("newName")
                .and_then(Value::as_text)
                .unwrap_or_default();

            return Some(rename(document, position, name).map(|renaming| Answer {
                result: shaper.renamed(&renaming.places, name),
                notice: renaming.notice,
            }));
        }
        "textDocument/prepareCallHierarchy" => {
            optional(caller_at(document, position).map(|caller| list([shaper.caller(caller)])))
        }
        "callHierarchy/incomingCalls" => list(
            incoming_calls(document, called(parameters))
                .iter()
                .map(|calls| shaper.calls(calls, "from")),
        ),
        "callHierarchy/outgoingCalls" => list(
            outgoing_calls(document, called(parameters))
                .iter()
                .map(|calls| shaper.calls(calls, "to")),
        ),
        "clrs/program" => own::program(document, parameters),
        _ => return None,
    };

    Some(Ok(result.into()))
}

const EVERYTHING: (Position, Position) = (
    Position { line: 1, column: 1 },
    Position {
        line: u32::MAX,
        column: u32::MAX,
    },
);

/// La función de la que se piden las llamadas.
fn called<'a>(parameters: &'a Value<'_>) -> &'a str {
    parameters
        .get("item")
        .and_then(|item| item.get("name"))
        .and_then(Value::as_text)
        .unwrap_or_default()
}

fn format_options(parameters: &Value<'_>) -> FormatOptions {
    let options = parameters.get("options");
    let option = |name| options.and_then(|options| options.get(name));

    FormatOptions {
        tab_size: option("tabSize").and_then(Value::as_index).unwrap_or(4),
        uses_spaces: option("insertSpaces").is_none_or(Value::is_true),
    }
}

/// Las sugerencias del código, de una ruta de `incluir` o de un comentario de etiquetas: nunca coinciden.
fn complete(
    parameters: &Value<'_>,
    position: Position,
    shaper: Shaper<'_>,
    abilities: Abilities,
) -> String {
    let document = shaper.document;
    // Lo que se acaba de escribir, si es lo que hizo preguntar.
    let trigger = parameters
        .get("context")
        .and_then(|context| context.get("triggerCharacter"))
        .and_then(Value::as_text);
    let mut suggestions = Vec::new();

    if matches!(trigger, None | Some("\"" | "/")) {
        suggestions.extend(suggest_paths(document, position, read_folder));
    }
    // Un espacio o una coma sólo piden algo en un comentario de etiquetas.
    if matches!(trigger, None | Some(".")) {
        suggestions.extend(suggest(document, position));
    }
    if matches!(trigger, None | Some("@" | " " | ",")) {
        suggestions.extend(
            suggest_tags(document.text(), document.path(), position)
                .into_iter()
                .enumerate()
                .map(|(index, suggestion)| tag_suggestion(index, suggestion)),
        );
    }
    list(
        suggestions
            .iter()
            .map(|suggestion| shaper.suggestion(suggestion, abilities.snippets)),
    )
}

fn read_folder(path: &str) -> Vec<FolderEntry> {
    let mut entries: Vec<_> = fs::read_dir(path)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            Some(FolderEntry {
                name: entry.file_name().into_string().ok()?,
                // Un enlace vale por aquello a lo que lleva.
                is_folder: entry.path().is_dir(),
            })
        })
        .collect();

    entries.sort_by(|left, right| left.name.cmp(&right.name));
    entries
}

fn corrections(parameters: &Value<'_>, shaper: Shaper<'_>, abilities: Abilities) -> String {
    let (first, last) = parameters
        .get("range")
        .and_then(read_range)
        .unwrap_or(EVERYTHING);
    let problems = parameters
        .get("context")
        .and_then(|context| context.get("diagnostics"))
        .map_or(&[][..], Value::items);

    list(
        correct(shaper.document, first, last)
            .iter()
            .filter(|correction| correction.guidance.is_none() || abilities.explanations)
            .map(|correction| shaper.correction(correction, problems)),
    )
}

/// Lo que se publica de un documento.
pub fn problems(shaper: Shaper<'_>) -> String {
    let document = shaper.document;

    list(
        document
            .errors()
            .iter()
            .chain(document.warnings())
            .map(|problem| shaper.problem(problem)),
    )
}
