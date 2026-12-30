//! La cabecera de un archivo: sus líneas `incluir`. Se lee del texto, así que se conoce y se puede corregir aunque lo demás
//! tenga errores.

use std::collections::HashSet;

use catalogo::Library;
use clrsc::{Sources, path_problem, relative_path, resolve_path};

use crate::comments::{find_comments, is_space, mask_comments, skip_space_and_comments};
use crate::text::Edit;

const WORD: &str = "incluir";

/// Una línea `incluir`. Las posiciones son bytes, y no incluye el final.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WrittenInclude {
    /// La ruta o la biblioteca, sin sus comillas.
    pub path: String,
    /// Dónde empieza la palabra.
    pub start: usize,
    /// Dónde terminan las comillas.
    pub end: usize,
}

/// Las inclusiones de un texto, en orden.
pub fn read_includes(source: &str) -> Vec<WrittenInclude> {
    let mut includes = Vec::new();
    let mut offset = skip_space_and_comments(source, 0);

    while let Some((path, length)) = read_include(&source[offset..]) {
        includes.push(WrittenInclude {
            path: path.to_owned(),
            start: offset,
            end: offset + length,
        });
        offset = skip_space_and_comments(source, offset + length);
    }
    includes
}

/// La ruta de una inclusión y cuánto ocupa. Entre la palabra y la ruta caben espacios y comentarios, sin cambiar de línea.
fn read_include(source: &str) -> Option<(&str, usize)> {
    let mut rest = source.strip_prefix(WORD)?;

    loop {
        rest = rest.trim_start_matches(|character| {
            is_space(character) && !matches!(character, '\n' | '\r')
        });

        let Some(inside) = rest.strip_prefix("/*") else {
            break;
        };
        let (comment, after) = inside.split_once("*/")?;

        if comment.contains(['\n', '\r']) {
            return None;
        }
        rest = after;
    }

    let inside = rest.strip_prefix('"')?;
    let mut is_escaped = false;
    let length = inside.find(|character| {
        let is_end = matches!(character, '\n' | '\r') || (character == '"' && !is_escaped);

        is_escaped = character == '\\' && !is_escaped;
        is_end
    })?;

    inside[length..]
        .starts_with('"')
        .then(|| (&inside[..length], source.len() - inside.len() + length + 1))
}

/// Un archivo que ve un documento.
#[derive(Debug, Clone)]
pub struct SeenFile {
    /// Su ruta única.
    pub path: String,
    /// Cómo se nombra desde el documento.
    pub name: String,
    /// Lo que tiene.
    pub text: String,
}

/// Los archivos que incluye un documento, también a través de otros, leyendo sólo las cabeceras. Sirve cuando el documento
/// tiene errores de sintaxis. Lo que incluye un archivo va antes que él.
pub fn follow_includes(path: &str, source: &str, sources: &dyn Sources) -> Vec<SeenFile> {
    let mut seen = HashSet::from([path.to_owned()]);
    let mut files: Vec<SeenFile> = Vec::new();
    let mut next = 0;
    let mut current = (path.to_owned(), read_includes(source));

    loop {
        for include in &current.1 {
            let Some(target) = find_included(&current.0, &include.path, sources) else {
                continue;
            };

            if seen.insert(target.clone())
                && let Ok(text) = sources.read(&target)
            {
                files.push(SeenFile {
                    name: relative_path(path, &target),
                    path: target,
                    text,
                });
            }
        }

        let Some(file) = files.get(next) else {
            break;
        };

        current = (file.path.clone(), read_includes(&file.text));
        next += 1;
    }
    files.reverse();
    files
}

/// El archivo que nombra una inclusión. Nada, si es una biblioteca, la ruta está mal escrita o no existe.
pub fn find_included(from: &str, written: &str, sources: &dyn Sources) -> Option<String> {
    if Library::is_library(written) || path_problem(written).is_some() {
        return None;
    }
    sources.find(&resolve_path(from, written)?)
}

/// Las bibliotecas que incluyen unos textos.
pub fn included_libraries<'a>(texts: impl IntoIterator<Item = &'a str>) -> Vec<Library> {
    let mut libraries: Vec<_> = texts
        .into_iter()
        .flat_map(read_includes)
        .filter_map(|include| Library::from_name(&include.path))
        .collect();

    libraries.sort_by_key(|library| *library as u8);
    libraries.dedup();
    libraries
}

/// Dónde y cómo se añade una inclusión.
#[derive(Debug)]
pub struct IncludePlace {
    start: usize,
    end: usize,
    before: String,
    after: String,
}

impl IncludePlace {
    /// Al final de la cabecera. Si no hay, al inicio del programa, después de un comentario que presente el archivo.
    pub fn find(source: &str) -> Self {
        match read_includes(source).last() {
            Some(last) => Self::after(source, last.end),
            None => Self::at_start(source),
        }
    }

    /// El cambio que añade una inclusión.
    pub fn add(&self, path: &str) -> Edit {
        Edit {
            start: self.start,
            end: self.end,
            text: format!("{}{WORD} \"{path}\"{}", self.before, self.after),
        }
    }

    /// Después de la última inclusión.
    fn after(source: &str, last: usize) -> Self {
        let line_break = line_break(source);
        let line = line_after(source, last);
        let is_open = find_comments(line)
            .last()
            .is_some_and(|comment| !comment.is_closed);

        if mask_comments(line).trim_matches(is_space).is_empty() && !is_open {
            // Tras el comentario que acompañe a la última inclusión.
            return Self {
                start: last + line.len(),
                end: last + line.len(),
                before: line_break.to_owned(),
                after: String::new(),
            };
        }

        // Sigue otra instrucción o un comentario de varias líneas: la nueva va justo después y el resto baja de línea.
        Self {
            start: last,
            end: last + line.len() - line.trim_start_matches(is_space).len(),
            before: line_break.to_owned(),
            after: line_break.to_owned(),
        }
    }

    /// Una cabecera nueva.
    fn at_start(source: &str) -> Self {
        let line_break = line_break(source);
        let code = skip_space_and_comments(source, 0);
        let comments = find_comments(&source[..code]);
        let insert = |at: usize, before: String, after: String| Self {
            start: at,
            end: at,
            before,
            after,
        };

        if !comments.is_empty() {
            if code == source.len() {
                // Sólo hay comentarios: la cabecera va al final.
                let before = if source.ends_with('\n') { 1 } else { 2 };

                return insert(code, line_break.repeat(before), line_break.to_owned());
            }
            // Un comentario separado del código por una línea en blanco presenta el archivo y se queda arriba. Uno pegado al
            // código le pertenece.
            for comment in comments {
                if let Some(length) = blank_line_after(&source[comment.end..code]) {
                    return insert(comment.end + length, String::new(), line_break.repeat(2));
                }
            }
        }

        let is_apart = source.is_empty() || skip_line_end(source).is_some();

        insert(
            0,
            String::new(),
            line_break.repeat(if is_apart { 1 } else { 2 }),
        )
    }
}

fn line_break(source: &str) -> &'static str {
    if source.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

/// Lo que queda de una línea, sin su salto.
fn line_after(source: &str, from: usize) -> &str {
    let rest = &source[from..];

    match rest.find('\n') {
        Some(end) => rest[..end].strip_suffix('\r').unwrap_or(&rest[..end]),
        None => rest,
    }
}

/// Cuánto ocupa el final de una línea, si no le queda nada más que espacios.
fn skip_line_end(text: &str) -> Option<usize> {
    let rest = text.trim_start_matches([' ', '\t']);

    ["\r\n", "\n"]
        .iter()
        .find_map(|end| rest.strip_prefix(end))
        .map(|after| text.len() - after.len())
}

/// Cuánto ocupan el final de una línea y la línea en blanco que le sigue.
fn blank_line_after(text: &str) -> Option<usize> {
    let first = skip_line_end(text)?;

    Some(first + skip_line_end(&text[first..])?)
}

#[cfg(test)]
mod tests {
    use super::{IncludePlace, read_includes};

    fn paths(source: &str) -> Vec<String> {
        read_includes(source)
            .into_iter()
            .map(|include| include.path)
            .collect()
    }

    fn add(source: &str) -> String {
        let edit = IncludePlace::find(source).add("clrs.lib.std");

        format!(
            "{}{}{}",
            &source[..edit.start],
            edit.text,
            &source[edit.end..]
        )
    }

    #[test]
    fn a_header_is_read_with_errors_below() {
        assert_eq!(
            paths("// a\nincluir \"./a.clrs\" /* b */ incluir /* c */\"clrs.lib.std\"\nx = ("),
            ["./a.clrs", "clrs.lib.std"]
        );
        assert_eq!(paths("incluir \"./a\\\"b\"\n"), ["./a\\\"b"]);
        for none in [
            "incluir \"./a",
            "incluir\n\"./a\"",
            "x = 1\nincluir \"./a\"",
            "incluir",
        ] {
            assert!(paths(none).is_empty(), "{none}");
        }
    }

    #[test]
    fn a_new_include_goes_where_it_belongs() {
        for (source, expected) in [
            ("", "incluir \"clrs.lib.std\"\n"),
            ("x = 1", "incluir \"clrs.lib.std\"\n\nx = 1"),
            ("\nx = 1", "incluir \"clrs.lib.std\"\n\nx = 1"),
            (
                "incluir \"./a.clrs\" // a\r\nx = 1",
                "incluir \"./a.clrs\" // a\r\nincluir \"clrs.lib.std\"\r\nx = 1",
            ),
            (
                "incluir \"./a.clrs\" x = 1",
                "incluir \"./a.clrs\"\nincluir \"clrs.lib.std\"\nx = 1",
            ),
            (
                "// Mi programa\n\n// suma\nx = 1",
                "// Mi programa\n\nincluir \"clrs.lib.std\"\n\n// suma\nx = 1",
            ),
            (
                "// suma\nx = 1",
                "incluir \"clrs.lib.std\"\n\n// suma\nx = 1",
            ),
            ("// sólo", "// sólo\n\nincluir \"clrs.lib.std\"\n"),
        ] {
            assert_eq!(add(source), expected, "{source}");
        }
    }
}
