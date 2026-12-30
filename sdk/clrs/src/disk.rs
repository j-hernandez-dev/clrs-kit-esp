//! Los archivos de código del disco.

use std::{fs, io};

use clrsc::{Sources, normalize_path};

/// Los archivos de código, con sus rutas normalizadas: con `/`, y como se llaman de verdad en el disco.
pub struct Disk;

impl Sources for Disk {
    fn find(&self, path: &str) -> Option<String> {
        let real = fs::canonicalize(path).ok()?;

        if !real.is_file() {
            return None;
        }

        let real = real.to_str()?;

        // Windows da así las rutas largas. La de una unidad de red lleva el nombre de su servidor, que no es ninguna unidad: se
        // deja con su letra.
        match real.strip_prefix(r"\\?\") {
            Some(network) if network.starts_with(r"UNC\") => {
                normalize_path(std::path::absolute(path).ok()?.to_str()?)
            }
            Some(own) => normalize_path(own),
            None => normalize_path(real),
        }
    }

    fn read(&self, path: &str) -> io::Result<String> {
        fs::read(path).map(|bytes| to_text(&bytes))
    }
}

/// El texto de un archivo, sin la marca invisible con la que algunos programas empiezan los suyos.
pub fn to_text(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);

    text.strip_prefix('\u{FEFF}').unwrap_or(&text).to_owned()
}
