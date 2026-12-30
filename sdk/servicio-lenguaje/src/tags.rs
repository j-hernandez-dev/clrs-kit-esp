//! Las líneas `@etiquetas humo, integracion` de los comentarios de bloque. Agrupan pruebas para ejecutar sólo esas, y se leen
//! sin ejecutar nada. Son palabras libres: ninguna tiene un significado propio.

use catalogo::{Library, fold};
use clrsc::Location;

use crate::comments::{find_comments, is_space, mask_comments};
use crate::header::read_includes;
use crate::text::{Position, Text, start_of};

/// Cómo se escribe la marca.
pub const LABEL: &str = "@etiquetas";
const SINGULAR: &str = "@etiqueta";

const LABEL_HELP: &str = "Etiquetas de la prueba que sigue, separadas por comas: `@etiquetas lenta, examen`. Agrupan \
                          pruebas para ejecutar sólo esas. Puedes usar cualquier palabra.";

/// Lo que está mal en unas etiquetas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TagProblemKind {
    /// La marca está en singular.
    Singular,
    /// No hay ninguna.
    Empty,
    /// Algo que no es una etiqueta.
    Invalid,
    /// Están en un comentario de línea.
    LineComment,
}

/// Un problema de unas etiquetas.
#[derive(Debug)]
pub struct TagProblem {
    /// Cuál.
    pub kind: TagProblemKind,
    /// Lo que se escribió.
    pub text: String,
    /// Dónde.
    pub location: Location,
}

/// Una línea de etiquetas.
#[derive(Debug)]
pub struct TagLine {
    /// Las etiquetas, en minúsculas y sin acentos: «Integración» e «integracion» son la misma.
    pub tags: Vec<String>,
    /// El lugar de la marca.
    pub location: Location,
    /// Dónde empieza el código que sigue.
    pub target: Option<Position>,
}

/// Qué es cada parte de una línea de etiquetas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TagMark {
    /// `@etiquetas`.
    Label,
    /// Una coma.
    Comma,
    /// Una etiqueta.
    Tag,
}

/// Las etiquetas de un texto.
#[derive(Debug, Default)]
pub struct Tags {
    /// Cada línea.
    pub lines: Vec<TagLine>,
    /// Lo que está mal.
    pub problems: Vec<TagProblem>,
    /// Cada parte, para darle color.
    pub marks: Vec<(TagMark, Location)>,
}

/// Lee las etiquetas de un texto.
pub fn read_tags(text: &Text) -> Tags {
    let source = text.as_str();
    let mut tags = Tags::default();

    if !source.contains(SINGULAR) {
        return tags;
    }

    let code = mask_comments(source);

    for comment in find_comments(source) {
        let content = &source[comment.start..comment.end];

        if !comment.is_block {
            let after = content[2..].trim_start_matches(is_space);

            if let Some(label) = label_of(after) {
                let length = content.len() - after.len() + label.len();

                tags.problems.push(TagProblem {
                    kind: TagProblemKind::LineComment,
                    text: content[..length].to_owned(),
                    location: text.locate(comment.start, comment.start + length),
                });
            }
            continue;
        }
        // Uno sin cerrar ya es un error léxico.
        if !comment.is_closed {
            continue;
        }

        let mut start = comment.start + 2;

        for line in source[start..comment.end - 2].split(['\n', '\r']) {
            let trimmed = line.trim_matches(is_space);
            let offset = start + line.len() - line.trim_start_matches(is_space).len();

            if let Some(label) = label_of(trimmed) {
                read_line(text, &code, comment.end, offset, trimmed, label, &mut tags);
            }
            start += line.len() + 1;
        }
    }
    tags
}

fn read_line(
    text: &Text,
    code: &str,
    comment_end: usize,
    offset: usize,
    line: &str,
    label: &str,
    tags: &mut Tags,
) {
    let location = text.locate(offset, offset + label.len());

    if label != LABEL {
        tags.problems.push(TagProblem {
            kind: TagProblemKind::Singular,
            text: label.to_owned(),
            location,
        });
        return;
    }
    tags.marks.push((TagMark::Label, location));

    let mut found: Vec<String> = Vec::new();
    let mut start = offset + label.len();
    let mut is_empty = true;
    let parts: Vec<_> = line[label.len()..].split(',').collect();

    for (index, part) in parts.iter().enumerate() {
        let word = part.trim_matches(is_space);
        let at = start + part.len() - part.trim_start_matches(is_space).len();
        let place = || text.locate(at, at + word.len());

        if is_tag(word) {
            let folded = fold(word);

            if !found.contains(&folded) {
                found.push(folded);
            }
            tags.marks.push((TagMark::Tag, place()));
        } else if !word.is_empty() {
            tags.problems.push(TagProblem {
                kind: TagProblemKind::Invalid,
                text: word.to_owned(),
                location: place(),
            });
        }
        is_empty &= word.is_empty();
        start += part.len() + 1;
        if index < parts.len() - 1 {
            tags.marks
                .push((TagMark::Comma, text.locate(start - 1, start)));
        }
    }

    if is_empty {
        tags.problems.push(TagProblem {
            kind: TagProblemKind::Empty,
            text: label.to_owned(),
            location,
        });
    }
    tags.lines.push(TagLine {
        tags: found,
        location,
        target: code[comment_end..]
            .find(|character| !is_space(character))
            .map(|length| text.position_at(comment_end + length)),
    });
}

/// La marca con la que empieza un texto, también en singular, que es un descuido.
fn label_of(text: &str) -> Option<&str> {
    let length = [LABEL, SINGULAR]
        .into_iter()
        .find(|label| text.starts_with(label))?
        .len();

    (!text[length..].starts_with(is_word)).then(|| &text[..length])
}

fn is_word(character: char) -> bool {
    character.is_alphanumeric() || matches!(character, '_' | '-')
}

fn is_tag(word: &str) -> bool {
    word.starts_with(char::is_alphanumeric) && word.chars().all(is_word)
}

/// Algo que se puede escribir en un comentario de etiquetas.
#[derive(Debug, PartialEq, Eq)]
pub struct TagSuggestion {
    /// Lo que se escribe.
    pub text: String,
    /// Si es la marca, y no una etiqueta.
    pub is_label: bool,
    /// Qué es.
    pub documentation: &'static str,
    /// Los bytes de lo que ya está escrito, que se sustituye.
    pub start: usize,
    /// Dónde termina.
    pub end: usize,
}

/// Lo que se puede escribir en una posición de un comentario de bloque: la marca o una etiqueta. Sólo en los archivos de
/// pruebas, o en los que incluyen la biblioteca mientras no tienen ese nombre.
pub fn suggest_tags(text: &Text, path: Option<&str>, position: Position) -> Vec<TagSuggestion> {
    let source = text.as_str();
    let offset = text.offset_at(position);
    let Some(comment) = find_comments(source).into_iter().find(|comment| {
        let end = if comment.is_closed {
            comment.end - 2
        } else {
            comment.end
        };

        comment.is_block && (comment.start + 2..=end).contains(&offset)
    }) else {
        return Vec::new();
    };
    let is_about_tests = path.is_some_and(catalogo::testing::is_test_file)
        || read_includes(source)
            .iter()
            .any(|include| include.path == Library::Testing.name());

    if !is_about_tests {
        return Vec::new();
    }

    let line_start = source[..offset].rfind('\n').map_or(0, |end| end + 1);
    let written = source[line_start.max(comment.start + 2)..offset].trim_start_matches(is_space);

    if written
        .strip_prefix('@')
        .is_some_and(|name| name.chars().all(char::is_alphabetic))
    {
        return if LABEL.starts_with(written) {
            vec![TagSuggestion {
                text: LABEL.to_owned(),
                is_label: true,
                documentation: LABEL_HELP,
                start: offset - written.len(),
                end: offset,
            }]
        } else {
            Vec::new()
        };
    }

    let Some(list) = written
        .strip_prefix(LABEL)
        .filter(|list| list.starts_with(is_space))
    else {
        return Vec::new();
    };
    let (previous, last) = list.rsplit_once(',').unwrap_or(("", list));
    let typed = last.trim_start_matches(is_space);

    if typed.contains(is_space) {
        return Vec::new();
    }

    // Las que ya usan otras pruebas del archivo, para repetirlas igual.
    let mut used: Vec<String> = previous
        .split(',')
        .map(|tag| fold(tag.trim_matches(is_space)))
        .collect();

    read_tags(text)
        .lines
        .into_iter()
        .filter(|line| line.location.start_line != position.line)
        .flat_map(|line| line.tags)
        .filter_map(|tag| {
            if used.contains(&tag) {
                return None;
            }
            used.push(tag.clone());
            Some(TagSuggestion {
                text: tag,
                is_label: false,
                documentation: "Etiqueta de otra prueba de este archivo.",
                start: offset - typed.len(),
                end: offset,
            })
        })
        .collect()
}

/// La ayuda de `@etiquetas`. Las palabras que le siguen las define quien las usa.
pub fn explain_label(text: &Text, position: Position) -> Option<(String, Location)> {
    let (mark, location) = read_tags(text).marks.into_iter().find(|(_, location)| {
        start_of(*location) <= position
            && location.start_line == position.line
            && position.column <= location.end_column
    })?;

    (mark == TagMark::Label).then(|| (format!("**{LABEL}**\n\n{LABEL_HELP}"), location))
}

#[cfg(test)]
mod tests {
    use super::{TagProblemKind, read_tags, suggest_tags};
    use crate::text::{Position, Text};

    #[test]
    fn tags_are_read_without_case_or_accents() {
        let text = Text::new(
            "/*\n  @etiquetas Integración, lenta, integracion\n*/\nProbarA()\n// @etiquetas x\n/* @etiqueta y */\n/* @etiquetas a b, */",
        );
        let tags = read_tags(&text);
        let kinds: Vec<_> = tags.problems.iter().map(|problem| problem.kind).collect();

        assert_eq!(tags.lines[0].tags, ["integracion", "lenta"]);
        assert_eq!(tags.lines[0].target, Some(Position { line: 4, column: 1 }));
        assert_eq!(
            kinds,
            [
                TagProblemKind::LineComment,
                TagProblemKind::Singular,
                TagProblemKind::Invalid
            ]
        );
        assert_eq!(tags.lines[1].target, None);
    }

    #[test]
    fn only_new_tags_are_suggested() {
        let source = "/* @etiquetas lenta, humo */\nProbarA()\n    x = 1\n/* @etiquetas humo, l */";
        let suggest = |path, line, column| -> Vec<String> {
            suggest_tags(&Text::new(source), path, Position { line, column })
                .into_iter()
                .map(|suggestion| suggestion.text)
                .collect()
        };

        assert_eq!(suggest(Some("/a.prueba.clrs"), 4, 22), ["lenta"]);
        assert!(suggest(Some("/a.clrs"), 4, 22).is_empty());
        assert_eq!(suggest(Some("/a.prueba.clrs"), 4, 7), ["@etiquetas"]);
        assert!(suggest(Some("/a.prueba.clrs"), 2, 3).is_empty());
    }
}
