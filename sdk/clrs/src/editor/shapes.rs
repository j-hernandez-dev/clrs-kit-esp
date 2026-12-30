//! Lo que se contesta, con la forma que tiene en LSP.
//!
//! Allí las líneas y las columnas empiezan en cero y un rango no incluye su final; en CLRS empiezan en uno, y la última columna
//! es la del último carácter. Las dos cuentan unidades de UTF-16.

use clrsc::{FileId, Location};
use servicio_lenguaje::{
    CallHelp, Caller, ColorKind, ColorTrait, ColoredName, Correction, Document, Edit, Explanation,
    OutlineItem, OutlineKind, ParameterHint, Position, Problem, Severity, Suggestion,
    SuggestionKind, TagSuggestion, Text,
};

use crate::json::{Object, Value, list, quote};

use super::files::Files;

/// El lenguaje de los documentos.
pub const LANGUAGE: &str = "clrs-es";

/// La orden que enseña una explicación. La tiene el editor.
const EXPLAIN: &str = "CLRS.explainCorrection";

/// Las clases de nombres que llevan color, en el orden en que se numeran.
const COLOR_KINDS: [(ColorKind, &str); 10] = [
    (ColorKind::Function, "function"),
    (ColorKind::Variable, "variable"),
    (ColorKind::Parameter, "parameter"),
    (ColorKind::Type, "type"),
    (ColorKind::Structure, "struct"),
    (ColorKind::Field, "property"),
    (ColorKind::Method, "method"),
    (ColorKind::Keyword, "keyword"),
    (ColorKind::Operator, "operator"),
    (ColorKind::Member, "enumMember"),
];
const COLOR_TRAITS: [(ColorTrait, &str); 3] = [
    (ColorTrait::Declaration, "declaration"),
    (ColorTrait::Modification, "modification"),
    (ColorTrait::Library, "defaultLibrary"),
];

// ---- Posiciones

/// Una posición de un mensaje.
pub fn read_position(value: &Value<'_>) -> Option<Position> {
    Some(Position {
        line: value.get("line")?.as_index()?.saturating_add(1),
        column: value.get("character")?.as_index()?.saturating_add(1),
    })
}

/// El rango de un mensaje.
pub fn read_range(value: &Value<'_>) -> Option<(Position, Position)> {
    Some((
        read_position(value.get("start")?)?,
        read_position(value.get("end")?)?,
    ))
}

/// Un punto, con las líneas y las columnas desde cero.
fn point(line: u32, character: u32) -> String {
    format!("{{\"line\":{line},\"character\":{character}}}")
}

fn span(start: (u32, u32), end: (u32, u32)) -> String {
    Object::new()
        .field("start", point(start.0, start.1))
        .field("end", point(end.0, end.1))
        .end()
}

/// Un lugar del documento, con al menos un carácter para que se vea.
pub fn range(text: &Text, place: Location) -> String {
    let length = |line: u32| -> u32 {
        text.line(line + 1)
            .chars()
            .map(|character| if character.len_utf16() == 2 { 2 } else { 1 })
            .sum()
    };
    let last_line = text.line_count() - 1;
    let start_line = (place.start_line - 1).min(last_line);
    let end_line = (place.end_line - 1).clamp(start_line, last_line);
    let mut start = (place.start_column - 1).min(length(start_line));
    let least = if end_line == start_line { start } else { 0 };
    let mut end = place.end_column.max(least).min(length(end_line));

    if start_line == end_line && start == end {
        if end < length(start_line) {
            end += 1;
        } else {
            start = start.saturating_sub(1);
        }
    }
    span((start_line, start), (end_line, end))
}

/// Un lugar de otro archivo, que quizá no está abierto: no se puede ajustar a su texto.
fn foreign_range(place: Location) -> String {
    span(
        (place.start_line - 1, place.start_column - 1),
        (place.end_line - 1, place.end_column),
    )
}

/// El rango entre dos bytes. Puede estar vacío.
fn byte_range(text: &Text, start: usize, end: usize) -> String {
    let point = |offset| {
        let position = text.position_at(offset);

        (position.line - 1, position.column - 1)
    };

    span(point(start), point(end))
}

fn edit(text: &Text, change: &Edit) -> String {
    Object::new()
        .field("range", byte_range(text, change.start, change.end))
        .text("newText", &change.text)
        .end()
}

/// Un documento y cómo lo nombra el editor.
#[derive(Clone, Copy)]
pub struct Shaper<'a> {
    pub document: &'a Document,
    pub uri: &'a str,
    pub files: &'a Files,
}

impl Shaper<'_> {
    const fn text(&self) -> &Text {
        self.document.text()
    }

    /// El archivo y el rango de un lugar.
    fn resolve(&self, place: Location) -> (String, String) {
        if place.file == FileId::MAIN {
            return (self.uri.to_owned(), range(self.text(), place));
        }
        (
            self.files
                .uri_of(self.document.path_of(place.file).unwrap_or_default()),
            foreign_range(place),
        )
    }

    fn range(&self, place: Location) -> String {
        self.resolve(place).1
    }

    pub fn location(&self, place: Location) -> String {
        let (uri, range) = self.resolve(place);

        Object::new().text("uri", &uri).field("range", range).end()
    }

    pub fn locations(&self, places: Vec<Location>) -> String {
        list(places.into_iter().map(|place| self.location(place)))
    }

    /// Los cambios de un documento.
    pub fn changes(&self, edits: impl IntoIterator<Item = String>) -> String {
        let changes = Object::new().list(self.uri, edits).end();

        Object::new().field("changes", changes).end()
    }

    /// Un nombre nuevo en varios lugares.
    pub fn renamed(&self, places: &[Location], name: &str) -> String {
        if places.is_empty() {
            return Object::new().field("changes", "{}").end();
        }
        self.changes(places.iter().map(|&place| {
            Object::new()
                .field("range", self.range(place))
                .text("newText", name)
                .end()
        }))
    }

    pub fn prepared(&self, name: &str, place: Location) -> String {
        Object::new()
            .field("range", self.range(place))
            .text("placeholder", name)
            .end()
    }

    /// Todo el documento, escrito de otra forma.
    pub fn replaced(&self, content: Option<String>) -> String {
        let text = self.text();
        let change = content.map(|content| Edit {
            start: 0,
            end: text.as_str().len(),
            text: content,
        });

        list(change.iter().map(|change| edit(text, change)))
    }

    // ---- Problemas y correcciones

    pub fn problem(&self, problem: &Problem) -> String {
        let place = problem.location.unwrap_or(Location::start_of(FileId::MAIN));
        let severity = match problem.severity {
            Severity::Error => "1",
            Severity::Warning => "2",
            Severity::Information => "3",
            Severity::Hint => "4",
        };
        let related: Vec<_> = problem
            .related
            .iter()
            .filter_map(|related| {
                let place = related.location?;

                Some(
                    Object::new()
                        .field("location", self.location(place))
                        .text("message", &related.message)
                        .end(),
                )
            })
            .collect();

        Object::new()
            .field("range", self.range(place))
            .field("severity", severity)
            .text("code", problem.code)
            .text("source", "CLRS")
            .text("message", &problem.message)
            .optional("tags", problem.is_unnecessary.then(|| "[1]".to_owned()))
            .optional(
                "relatedInformation",
                (!related.is_empty()).then(|| list(related)),
            )
            .end()
    }

    /// `problems`: los que tiene el editor en ese lugar.
    pub fn correction(&self, correction: &Correction, problems: &[Value<'_>]) -> String {
        let own = problems
            .iter()
            .filter(|problem| problem.get("code").and_then(Value::as_text) == Some(correction.code))
            .map(|problem| problem.raw.to_owned());
        let action = Object::new()
            .text("title", &correction.title)
            .text("kind", "quickfix")
            .list("diagnostics", own)
            .field(
                "isPreferred",
                if correction.is_preferred {
                    "true"
                } else {
                    "false"
                },
            );

        match &correction.guidance {
            None => action.field(
                "edit",
                self.changes(
                    correction
                        .edits
                        .iter()
                        .map(|change| edit(self.text(), change)),
                ),
            ),
            Some(guidance) => {
                let explanation = Object::new()
                    .text("title", &guidance.title)
                    .text("summary", guidance.summary)
                    .list("guidance", guidance.steps.iter().map(|step| quote(step)))
                    .end();

                action.field(
                    "command",
                    Object::new()
                        .text("title", &correction.title)
                        .text("command", EXPLAIN)
                        .list("arguments", [explanation])
                        .end(),
                )
            }
        }
        .end()
    }

    // ---- Lo que se sugiere y se explica

    /// `admits_snippets`: el editor sabe pasar de un argumento a otro.
    pub fn suggestion(&self, suggestion: &Suggestion, admits_snippets: bool) -> String {
        let text = self.text();
        let kind = match suggestion.kind {
            SuggestionKind::Method => "2",
            SuggestionKind::Function => "3",
            SuggestionKind::Field => "5",
            SuggestionKind::Variable => "6",
            SuggestionKind::Library => "9",
            SuggestionKind::Tag => "12",
            SuggestionKind::Word | SuggestionKind::Label => "14",
            SuggestionKind::File => "17",
            SuggestionKind::Folder => "19",
            SuggestionKind::Structure | SuggestionKind::Type => "22",
            SuggestionKind::Parameter => "25",
        };
        let label = &suggestion.label;
        let missing = suggestion.missing.as_ref();
        let mut item = Object::new()
            .text("label", label)
            // La biblioteca que se incluirá se ve junto al nombre.
            .optional(
                "labelDetails",
                missing.map(|(library, _)| Object::new().text("description", library.name()).end()),
            )
            .field("kind", kind)
            .optional(
                "detail",
                (!suggestion.detail.is_empty()).then(|| quote(&suggestion.detail)),
            )
            .optional(
                "documentation",
                (!suggestion.documentation.is_empty()).then(|| markdown(&suggestion.documentation)),
            )
            .optional("sortText", suggestion.order.as_deref().map(quote));

        if let Some(arguments) = suggestion.arguments.as_ref().filter(|_| admits_snippets) {
            let places: Vec<_> = arguments
                .iter()
                .enumerate()
                .map(|(index, argument)| format!("${{{}:{argument}}}", index + 1))
                .collect();

            item = item
                .text("insertText", &format!("{label}({})", places.join(", ")))
                .field("insertTextFormat", "2");
        }
        item.optional(
            "textEdit",
            suggestion.replaces.map(|(start, end)| {
                Object::new()
                    .field("range", byte_range(text, start, end))
                    .text("newText", label)
                    .end()
            }),
        )
        .optional(
            "additionalTextEdits",
            missing.map(|(_, change)| list([edit(text, change)])),
        )
        .end()
    }

    pub fn explanation(&self, explanation: &Explanation) -> String {
        let content = match &explanation.signature {
            Some(signature) => format!(
                "```{LANGUAGE}\n{signature}\n```\n\n{}",
                explanation.documentation
            ),
            None => explanation.documentation.clone(),
        };

        Object::new()
            .field("contents", markdown(&content))
            .field("range", self.range(explanation.location))
            .end()
    }

    pub fn link(&self, place: Location, target: &str, name: &str) -> String {
        Object::new()
            .field("range", self.range(place))
            .text("target", &self.files.uri_of(target))
            .text("tooltip", &format!("Abrir {name}"))
            .end()
    }

    // ---- Esquema y llamadas

    pub fn outline(&self, item: &OutlineItem) -> String {
        let kind = match item.kind {
            OutlineKind::Method => "6",
            OutlineKind::Field => "8",
            OutlineKind::Function => "12",
            OutlineKind::Variable => "13",
            OutlineKind::Structure => "23",
            OutlineKind::Parameter => "26",
        };

        Object::new()
            .text("name", &item.name)
            .text("detail", &item.detail)
            .field("kind", kind)
            .field("range", self.range(item.location))
            .field("selectionRange", self.range(item.selection))
            .list(
                "children",
                item.children.iter().map(|child| self.outline(child)),
            )
            .end()
    }

    /// Lleva el documento desde el que se preguntó: una función de otro archivo es de ese programa.
    pub fn caller(&self, caller: &Caller) -> String {
        let (uri, range) = self.resolve(caller.location);

        Object::new()
            .text("name", &caller.name)
            .field("kind", if caller.is_function { "12" } else { "2" })
            .text("detail", &caller.detail)
            .text("uri", &uri)
            .field("range", range)
            .field("selectionRange", self.range(caller.selection))
            .field("data", Object::new().text("textDocument", self.uri).end())
            .end()
    }

    /// `end`: `from`, si es quien llama, o `to`.
    pub fn calls(&self, calls: &servicio_lenguaje::Calls<'_>, end: &str) -> String {
        Object::new()
            .field(end, self.caller(calls.other))
            .list(
                "fromRanges",
                calls.places.iter().map(|&place| self.range(place)),
            )
            .end()
    }
}

/// Una etiqueta de una prueba, o la marca que las precede.
pub fn tag_suggestion(index: usize, suggestion: TagSuggestion) -> Suggestion {
    let kind = if suggestion.is_label {
        SuggestionKind::Label
    } else {
        SuggestionKind::Tag
    };

    Suggestion {
        label: suggestion.text,
        kind,
        detail: String::new(),
        documentation: suggestion.documentation.to_owned(),
        order: Some(format!("0-{index:04}")),
        arguments: None,
        missing: None,
        replaces: Some((suggestion.start, suggestion.end)),
    }
}

fn markdown(text: &str) -> String {
    Object::new()
        .text("kind", "markdown")
        .text("value", text)
        .end()
}

pub fn call_help(help: &CallHelp) -> String {
    let parameters = help.parameters.iter().map(|(name, documentation)| {
        Object::new()
            .text("label", name)
            .field("documentation", markdown(documentation))
            .end()
    });
    let signature = Object::new()
        .text("label", &help.signature)
        .field("documentation", markdown(&help.documentation))
        .list("parameters", parameters)
        .end();

    Object::new()
        .list("signatures", [signature])
        .field("activeSignature", "0")
        .field("activeParameter", help.active.to_string())
        .end()
}

pub fn parameter_hint(hint: &ParameterHint) -> String {
    Object::new()
        .field(
            "position",
            point(hint.position.line - 1, hint.position.column - 1),
        )
        .text("label", &format!("{}:", hint.parameter))
        .field("kind", "2")
        .text(
            "tooltip",
            &format!("Parámetro «{}» de {}.", hint.parameter, hint.function),
        )
        .field("paddingRight", "true")
        .end()
}

/// Los nombres de las clases y de los rasgos, en su orden.
pub fn color_legend() -> String {
    Object::new()
        .list(
            "tokenTypes",
            COLOR_KINDS.iter().map(|(_, name)| quote(name)),
        )
        .list(
            "tokenModifiers",
            COLOR_TRAITS.iter().map(|(_, name)| quote(name)),
        )
        .end()
}

/// Cinco números por nombre: las líneas y las columnas que lo separan del anterior, lo que mide, su clase y sus rasgos.
pub fn colors(names: &[ColoredName]) -> String {
    let mut data = Vec::with_capacity(names.len() * 5);
    let (mut last_line, mut last_column) = (1, 1);

    for name in names {
        let place = name.location;
        let lines = place.start_line - last_line;
        let columns = if lines == 0 {
            place.start_column - last_column
        } else {
            place.start_column - 1
        };
        let kind = COLOR_KINDS
            .iter()
            .position(|(kind, _)| *kind == name.kind)
            .unwrap_or_default();
        let traits = COLOR_TRAITS
            .iter()
            .position(|(known, _)| name.is == Some(*known))
            .map_or(0, |bit| 1 << bit);

        data.extend([
            lines.to_string(),
            columns.to_string(),
            (place.end_column - place.start_column + 1).to_string(),
            kind.to_string(),
            traits.to_string(),
        ]);
        (last_line, last_column) = (place.start_line, place.start_column);
    }
    Object::new().list("data", data).end()
}
