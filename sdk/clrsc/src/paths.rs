//! Las rutas de los archivos de un programa.
//!
//! Una ruta normalizada es absoluta, separa las carpetas con `/` y no tiene `.` ni `..`. En Windows
//! empieza por su unidad en mayúscula, como `C:/carpeta/main.clrs`; en Linux, por `/`.

use catalogo::Library;

/// Qué tiene mal lo que se escribió en `incluir`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathProblem {
    /// Está vacío.
    Empty,
    /// Separa las carpetas con `\`.
    Backslash,
    /// Empieza por una unidad, como `C:`.
    Drive,
    /// Empieza por `//`.
    Network,
    /// No empieza por `./`, `../` ni `/`.
    Prefix,
    /// No termina en `.clrs`.
    Extension,
    /// Es una biblioteca que no existe.
    Library,
}

/// Qué tiene mal lo que se escribió en `incluir`, si tiene algo. No mira si el archivo existe.
pub(crate) fn path_problem(path: &str) -> Option<PathProblem> {
    Some(if path.trim().is_empty() {
        PathProblem::Empty
    } else if Library::is_library(path) {
        return Library::from_name(path)
            .is_none()
            .then_some(PathProblem::Library);
    } else if path.contains('\\') {
        PathProblem::Backslash
    } else if path.as_bytes()[0].is_ascii_alphabetic() && path.as_bytes().get(1) == Some(&b':') {
        PathProblem::Drive
    } else if path.starts_with("//") {
        PathProblem::Network
    } else if !["./", "../", "/"]
        .iter()
        .any(|start| path.starts_with(start))
    {
        PathProblem::Prefix
    } else if !path.ends_with(".clrs") {
        PathProblem::Extension
    } else {
        return None;
    })
}

/// La ruta normalizada, o nada si no es absoluta o si es de red (`//servidor`).
pub fn normalize(path: &str) -> Option<String> {
    let path = path.replace('\\', "/");
    let (root, rest) = if let Some(rest) = drive_of(&path).and_then(|_| path.get(3..)) {
        (path[..3].to_ascii_uppercase(), rest)
    } else if path.starts_with('/') && !path.starts_with("//") {
        ("/".to_owned(), &path[1..])
    } else {
        return None;
    };
    let mut folders = Vec::new();

    for folder in rest.split('/') {
        match folder {
            "" | "." => {}
            ".." => {
                folders.pop();
            }
            _ => folders.push(folder),
        }
    }

    Some(root + &folders.join("/"))
}

/// La unidad de una ruta, como `C:/`.
fn drive_of(path: &str) -> Option<&str> {
    let bytes = path.as_bytes();

    (bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && &bytes[1..3] == b":/")
        .then(|| &path[..3])
}

/// La raíz de una ruta normalizada: `C:/` o `/`.
fn root_of(path: &str) -> &str {
    drive_of(path).unwrap_or("/")
}

/// La carpeta de un archivo, terminada en `/`.
fn directory_of(path: &str) -> &str {
    let end = path.rfind('/').map_or(0, |slash| slash + 1);

    &path[..end.max(root_of(path).len())]
}

/// La ruta del archivo que se incluye desde otro. Lo escrito debe tener una forma válida.
pub(crate) fn resolve(from: &str, written: &str) -> Option<String> {
    let base = if written.starts_with('/') {
        root_of(from)
    } else {
        directory_of(from)
    };

    normalize(&format!("{base}{}", written.trim_start_matches('/')))
}

/// Cómo se nombra un archivo respecto de la carpeta de otro: `lib/util.clrs` o `../comun/mat.clrs`. Si
/// están en unidades distintas, la ruta completa.
pub(crate) fn relative(from: &str, path: &str) -> String {
    let root = root_of(from);

    if root != root_of(path) {
        return path.to_owned();
    }

    let folders = |path: &str| -> Vec<String> {
        path[root.len()..]
            .split('/')
            .filter(|folder| !folder.is_empty())
            .map(str::to_owned)
            .collect()
    };
    let (from, to) = (folders(directory_of(from)), folders(path));
    let shared = from
        .iter()
        .zip(&to[..to.len().saturating_sub(1)])
        .take_while(|(left, right)| left == right)
        .count();

    from[shared..]
        .iter()
        .map(|_| "..")
        .chain(to[shared..].iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join("/")
}

#[cfg(test)]
mod tests {
    use super::{PathProblem, normalize, path_problem, relative, resolve};

    #[test]
    fn each_wrong_path_has_its_problem() {
        for (path, problem) in [
            ("", Some(PathProblem::Empty)),
            (" \t", Some(PathProblem::Empty)),
            (".\\a.clrs", Some(PathProblem::Backslash)),
            ("C:/a.clrs", Some(PathProblem::Drive)),
            ("//pc/a.clrs", Some(PathProblem::Network)),
            ("lib/a.clrs", Some(PathProblem::Prefix)),
            ("a.clrs", Some(PathProblem::Prefix)),
            ("ñ:", Some(PathProblem::Prefix)),
            ("./a.txt", Some(PathProblem::Extension)),
            ("clrs.lib.nada", Some(PathProblem::Library)),
            ("clrs.lib.std", None),
            ("../a b/ñ.clrs", None),
        ] {
            assert_eq!(path_problem(path), problem, "{path}");
        }
    }

    #[test]
    fn a_path_has_only_one_form() {
        for (path, expected) in [
            ("c:\\a\\..\\b.clrs", Some("C:/b.clrs")),
            ("/a/./b//c.clrs", Some("/a/b/c.clrs")),
            ("/../../a", Some("/a")),
            ("//servidor/a", None),
            ("a/b", None),
            ("C:", None),
            ("ñandú", None),
        ] {
            assert_eq!(normalize(path).as_deref(), expected, "{path}");
        }
    }

    #[test]
    fn an_include_starts_in_the_folder_of_its_file() {
        for (from, written, expected) in [
            ("/p/a.clrs", "./lib/b.clrs", "/p/lib/b.clrs"),
            ("/p/q/a.clrs", "../b.clrs", "/p/b.clrs"),
            ("C:/p/a.clrs", "/b.clrs", "C:/b.clrs"),
            ("/a.clrs", "./b.clrs", "/b.clrs"),
        ] {
            assert_eq!(resolve(from, written).as_deref(), Some(expected));
        }
    }

    #[test]
    fn a_file_is_named_from_the_main_one() {
        for (from, path, expected) in [
            ("/p/main.clrs", "/p/lib/a.clrs", "lib/a.clrs"),
            ("/p/q/main.clrs", "/p/comun/a.clrs", "../comun/a.clrs"),
            ("/p/main.clrs", "/p/main.clrs", "main.clrs"),
            ("/p/p/main.clrs", "/p/p", "../p"),
            ("C:/main.clrs", "D:/a.clrs", "D:/a.clrs"),
        ] {
            assert_eq!(relative(from, path), expected);
        }
    }
}
