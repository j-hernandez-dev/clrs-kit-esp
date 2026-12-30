//! Las rutas de `incluir`: a qué archivo llevan y qué se puede escribir en ellas. Salen de la cabecera, aunque lo demás tenga
//! errores.

use catalogo::Library;
use clrsc::{Location, Sources, normalize_path, relative_path};

use crate::document::Document;
use crate::header::{find_included, read_includes};
use crate::suggestions::{Suggestion, SuggestionKind};
use crate::text::Position;

/// Una inclusión y su archivo.
#[derive(Debug, PartialEq, Eq)]
pub struct IncludeLink {
    /// El lugar de la ruta, sin sus comillas.
    pub location: Location,
    /// La ruta completa del archivo.
    pub target: String,
    /// Cómo se nombra desde el documento.
    pub name: String,
}

/// Las inclusiones cuyo archivo existe.
pub fn include_links(document: &Document, sources: &dyn Sources) -> Vec<IncludeLink> {
    let Some(path) = document.path() else {
        return Vec::new();
    };
    let text = document.text();

    read_includes(text.as_str())
        .into_iter()
        .filter_map(|include| {
            let target = find_included(path, &include.path, sources)?;
            let end = include.end - 1;

            Some(IncludeLink {
                location: text.locate(end - include.path.len(), end),
                name: relative_path(path, &target),
                target,
            })
        })
        .collect()
}

/// Algo que hay en una carpeta.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderEntry {
    /// Su nombre.
    pub name: String,
    /// Si es otra carpeta.
    pub is_folder: bool,
}

/// Lo que se puede escribir dentro de `incluir "…"`: las bibliotecas y los inicios de ruta y, después, lo que hay en la
/// carpeta escrita, que da `list`. Un documento sin guardar sólo puede incluir bibliotecas.
pub fn suggest_paths(
    document: &Document,
    position: Position,
    list: impl FnOnce(&str) -> Vec<FolderEntry>,
) -> Vec<Suggestion> {
    let text = document.text();
    let line = text.line(position.line);
    let offset = text.offset_at(position);
    let start = text.line_start(offset);
    let Some((written, rest)) = line.split_at_checked(offset - start) else {
        return Vec::new();
    };
    let Some(typed) = typed_path(written) else {
        return Vec::new();
    };
    let replace = |suggestion: Suggestion, before: usize, after: usize| Suggestion {
        replaces: Some((offset - before, offset + after)),
        ..suggestion
    };
    let until = |ends: &[char]| rest.find(ends).unwrap_or(rest.len());
    // Una carpeta o un archivo ocupa el lugar del que ya esté escrito en esa parte de la ruta.
    let entry = |name: &str, typed: &str| {
        let end = until(&['"', '/']);

        if name.ends_with('/') {
            let after = end + usize::from(rest[end..].starts_with('/'));

            replace(
                Suggestion::new(name, SuggestionKind::Folder, "", ""),
                typed.len(),
                after,
            )
        } else {
            replace(
                Suggestion::new(name, SuggestionKind::File, "", ""),
                typed.len(),
                end,
            )
        }
    };

    if !["./", "../", "/"]
        .iter()
        .any(|start| typed.starts_with(start))
    {
        let starts: &[&str] = if document.path().is_some() {
            &["./", "../"]
        } else {
            &[]
        };
        let included = read_includes(text.as_str());
        let libraries = Library::ALL
            .into_iter()
            .filter(|library| {
                let name = library.name();

                name.starts_with(typed)
                    && (name == typed || included.iter().all(|include| include.path != name))
            })
            .map(|library| {
                replace(
                    Suggestion::new(library.name(), SuggestionKind::Library, "", library.help()),
                    typed.len(),
                    until(&['"']),
                )
            });

        return starts
            .iter()
            .filter(|start| start.starts_with(typed))
            .map(|start| entry(start, typed))
            .chain(libraries)
            .collect();
    }

    let Some(path) = document.path() else {
        return Vec::new();
    };
    let (folder, partial) = typed.split_at(typed.rfind('/').map_or(0, |slash| slash + 1));
    let Some(directory) = clrsc::resolve_path(path, folder) else {
        return Vec::new();
    };
    let is_own = |name: &str| {
        normalize_path(&format!("{directory}/{name}")).is_some_and(|other| is_same(&other, path))
    };

    list(&directory)
        .into_iter()
        .filter(|found| {
            found.name.starts_with(partial)
                && (found.is_folder || (found.name.ends_with(".clrs") && !is_own(&found.name)))
        })
        .map(|found| {
            if found.is_folder {
                entry(&format!("{}/", found.name), partial)
            } else {
                entry(&found.name, partial)
            }
        })
        .collect()
}

/// Lo que se lleva escrito de la ruta de un `incluir`.
fn typed_path(written: &str) -> Option<&str> {
    let rest = written.trim_start().strip_prefix("incluir")?;
    let path = rest.trim_start().strip_prefix('"')?;

    (rest.starts_with(char::is_whitespace) && !path.contains(['"', '\\'])).then_some(path)
}

/// Windows no distingue las mayúsculas en una ruta.
fn is_same(left: &str, right: &str) -> bool {
    if right.starts_with('/') {
        left == right
    } else {
        left.to_lowercase() == right.to_lowercase()
    }
}
