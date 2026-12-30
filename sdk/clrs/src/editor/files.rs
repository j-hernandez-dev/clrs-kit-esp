//! De dónde salen los archivos que incluye un documento: del editor, si están abiertos, con sus cambios sin guardar; si no, del
//! disco.
//!
//! Qué archivo es cada ruta lo decide el disco, pero se nombra como lo muestra el editor. Si el proyecto se abrió por un enlace,
//! la ruta real sería otro documento para él.

use std::cell::RefCell;
use std::collections::HashMap;
use std::io;

use clrsc::Sources;

use super::uris;
use crate::disk::Disk;

/// Los archivos que conoce el servidor.
#[derive(Debug, Default)]
pub struct Files {
    /// El texto de cada documento abierto, por su ruta.
    open: HashMap<String, OpenFile>,
    /// Las carpetas del editor y la ruta real de cada una, de la más profunda a la más general.
    folders: Vec<(String, String)>,
    /// La ruta que se dio a cada archivo de fuera de esas carpetas. Vale la primera.
    outside: RefCell<HashMap<String, String>>,
}

#[derive(Debug)]
struct OpenFile {
    /// Como lo nombra el editor.
    path: String,
    /// El nombre que le da en los mensajes.
    uri: String,
    /// Su ruta real, si está en el disco.
    real: Option<String>,
    text: String,
    /// Si el editor avisó de que se borró del disco, aunque él lo conserve.
    is_deleted: bool,
}

impl Files {
    /// Las carpetas que muestra el editor.
    pub fn set_folders(&mut self, folders: impl IntoIterator<Item = String>) {
        self.folders = folders
            .into_iter()
            .map(|opened| {
                let real = std::fs::canonicalize(&opened)
                    .ok()
                    .and_then(|real| {
                        let real = real.to_str()?;

                        clrsc::normalize_path(real.strip_prefix(r"\\?\").unwrap_or(real))
                    })
                    .unwrap_or_else(|| opened.clone());

                (with_slash(opened), with_slash(real))
            })
            .collect();
        self.folders
            .sort_by_key(|(_, real)| std::cmp::Reverse(real.len()));
    }

    /// Un documento abierto, o su texto nuevo.
    pub fn open(&mut self, path: &str, uri: &str, text: &str) {
        let entry = self.open.entry(key(path)).or_insert_with(|| OpenFile {
            path: path.to_owned(),
            uri: uri.to_owned(),
            real: Disk.find(path),
            text: String::new(),
            is_deleted: false,
        });

        text.clone_into(&mut entry.text);
    }

    /// Cómo se nombra un archivo en los mensajes. Uno abierto, como lo nombró el editor.
    pub fn uri_of(&self, path: &str) -> String {
        self.open
            .get(&key(path))
            .map_or_else(|| uris::from_path(path), |open| open.uri.clone())
    }

    /// Un archivo se borró del disco, o volvió a él. Un editor puede conservar un tiempo el documento de uno borrado.
    pub fn set_deleted(&mut self, path: &str, is_deleted: bool) {
        if let Some(open) = self.open.get_mut(&key(path)) {
            open.is_deleted = is_deleted;
        }
    }

    /// Un documento que se cierra: vuelve a valer lo que hay en el disco.
    pub fn close(&mut self, path: &str) {
        self.open.remove(&key(path));
    }

    fn opened_path(&self, path: &str, real: String) -> String {
        if let Some(open) = self.open.get(&key(path)).or_else(|| {
            self.open
                .values()
                .find(|open| open.real.as_ref() == Some(&real))
        }) {
            return open.path.clone();
        }
        if real == path {
            return real;
        }
        if let Some((opened, folder)) = self
            .folders
            .iter()
            .find(|(_, folder)| real.starts_with(folder.as_str()))
        {
            return format!("{opened}{}", &real[folder.len()..]);
        }

        let opened = with_disk_case(path, &real);

        self.outside
            .borrow_mut()
            .entry(real)
            .or_insert(opened)
            .clone()
    }

    /// `../otro.clrs` desde una carpeta enlazada: el sistema sube desde la carpeta real, así que el archivo puede estar junto a
    /// ella y no junto al enlace.
    fn find_above(&self, path: &str) -> Option<String> {
        let linked = self.folders.iter().filter(|(opened, real)| opened != real);

        for (opened, real) in linked {
            let mut pair = (opened.as_str(), real.as_str());

            while let Some((opened, real)) = parent(pair.0).zip(parent(pair.1)) {
                pair = (opened, real);
                if let Some(rest) = path.strip_prefix(opened)
                    && let Some(found) = Disk.find(&format!("{real}{rest}"))
                {
                    return Some(found);
                }
            }
        }
        None
    }
}

impl Sources for Files {
    fn find(&self, path: &str) -> Option<String> {
        match Disk.find(path).or_else(|| self.find_above(path)) {
            Some(real) => Some(self.opened_path(path, real)),
            None => self
                .open
                .get(&key(path))
                .filter(|open| !open.is_deleted)
                .map(|open| open.path.clone()),
        }
    }

    fn read(&self, path: &str) -> io::Result<String> {
        match self.open.get(&key(path)) {
            Some(open) => Ok(open.text.clone()),
            None => Disk.read(path),
        }
    }
}

/// Lo que distingue a un archivo de otro. Windows no distingue las mayúsculas.
pub fn key(path: &str) -> String {
    if path.starts_with('/') {
        path.to_owned()
    } else {
        path.to_lowercase()
    }
}

fn with_slash(path: String) -> String {
    if path.ends_with('/') {
        path
    } else {
        path + "/"
    }
}

/// La carpeta que contiene a otra. Las dos terminan en `/`.
fn parent(folder: &str) -> Option<&str> {
    let inside = folder.strip_suffix('/')?;

    Some(&folder[..=inside.rfind('/')?])
}

/// Una ruta con las mayúsculas del disco.
fn with_disk_case(path: &str, real: &str) -> String {
    if path.starts_with('/') {
        return path.to_owned();
    }

    let mut parts: Vec<_> = path.split('/').collect();
    let stored: Vec<_> = real.split('/').collect();

    for (part, stored) in parts.iter_mut().rev().zip(stored.into_iter().rev()) {
        if part.to_lowercase() != stored.to_lowercase() {
            break;
        }
        *part = stored;
    }
    parts.join("/")
}

#[cfg(test)]
mod tests {
    use clrsc::Sources;

    use super::{Files, key, parent, with_disk_case};

    #[test]
    fn an_open_file_wins_over_the_disk() {
        let mut files = Files::default();

        files.open("/no/existe.clrs", "file:///no/existe.clrs", "x = 1");
        assert_eq!(
            files.find("/no/existe.clrs").as_deref(),
            Some("/no/existe.clrs")
        );
        assert_eq!(files.read("/no/existe.clrs").unwrap(), "x = 1");
        files.set_deleted("/no/existe.clrs", true);
        files.open("/no/existe.clrs", "file:///no/existe.clrs", "x = 2");
        assert_eq!(files.find("/no/existe.clrs"), None);
        files.set_deleted("/no/existe.clrs", false);
        assert!(files.find("/no/existe.clrs").is_some());
        files.close("/no/existe.clrs");
        assert_eq!(files.find("/no/existe.clrs"), None);
    }

    #[test]
    fn a_path_takes_its_case_from_the_disk() {
        assert_eq!(
            with_disk_case("X:/enlace/LIB/a.CLRS", "C:/real/lib/A.clrs"),
            "X:/enlace/lib/A.clrs"
        );
        assert_eq!(with_disk_case("/a/B", "/c/b"), "/a/B");
        assert_eq!(key("C:/A.clrs"), key("c:/a.clrs"));
        assert_ne!(key("/A.clrs"), key("/a.clrs"));
        assert_eq!(parent("C:/a/b/"), Some("C:/a/"));
        assert_eq!(parent("/"), None);
    }
}
