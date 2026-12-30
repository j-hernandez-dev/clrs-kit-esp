//! Los archivos que lleva el instalador, uno detrás de otro: cuánto ocupan su nombre y su contenido, y después los dos.

use std::fs;
use std::io;
use std::path::Path;

/// Un archivo que se instala.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct File {
    /// Dónde va, desde la carpeta del SDK, con `/`.
    pub name: String,
    /// Lo que tiene.
    pub content: Vec<u8>,
}

/// Los de una carpeta, en orden.
pub fn collect(folder: &Path) -> io::Result<Vec<File>> {
    let mut files = Vec::new();

    add(folder, "", &mut files)?;
    files.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(files)
}

fn add(folder: &Path, prefix: &str, files: &mut Vec<File>) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        let own = path
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or(io::ErrorKind::InvalidFilename)?;
        let name = format!("{prefix}{own}");

        if path.is_dir() {
            add(&path, &format!("{name}/"), files)?;
        } else {
            files.push(File {
                name,
                content: fs::read(&path)?,
            });
        }
    }
    Ok(())
}

/// Los junta.
pub fn join(files: &[File]) -> Vec<u8> {
    let mut bytes = Vec::new();

    for File { name, content } in files {
        for size in [name.len(), content.len()] {
            bytes.extend_from_slice(&(size as u64).to_le_bytes());
        }
        bytes.extend_from_slice(name.as_bytes());
        bytes.extend_from_slice(content);
    }
    bytes
}

/// Los separa. Nada, si están dañados o alguno saldría de su carpeta.
pub fn split(mut bytes: &[u8]) -> Option<Vec<File>> {
    let mut files = Vec::new();

    while !bytes.is_empty() {
        let mut size = || {
            let (size, rest) = bytes.split_first_chunk()?;

            bytes = rest;
            usize::try_from(u64::from_le_bytes(*size)).ok()
        };
        let (name, content) = (size()?, size()?);
        let (name, rest) = bytes.split_at_checked(name)?;
        let (content, rest) = rest.split_at_checked(content)?;
        let name = std::str::from_utf8(name).ok()?;

        if !is_inside(name) {
            return None;
        }
        files.push(File {
            name: name.to_owned(),
            content: content.to_vec(),
        });
        bytes = rest;
    }
    Some(files)
}

/// Si un nombre no sale de la carpeta a la que se añade.
pub fn is_inside(name: &str) -> bool {
    name.split('/')
        .all(|part| !matches!(part, "" | "." | "..") && !part.contains(['\\', ':']))
}

#[cfg(test)]
mod tests {
    use super::{File, is_inside, join, split};

    #[test]
    fn what_is_joined_is_split_the_same_way() {
        let files = [
            ("LEEME.txt", &b"Hola"[..]),
            ("bin/clrs.exe", &[0, 255, 10]),
            ("vacío", &[]),
        ]
        .map(|(name, content)| File {
            name: name.to_owned(),
            content: content.to_vec(),
        });
        let bytes = join(&files);

        assert_eq!(split(&bytes).as_deref(), Some(&files[..]));
        assert_eq!(split(&[]), Some(Vec::new()));
        // Cortado por cualquier sitio que no sea entre dos.
        for end in 1..20 {
            assert_eq!(split(&bytes[..end]), None, "{end}");
        }
    }

    #[test]
    fn nothing_leaves_its_folder() {
        for name in ["a", "a/b.txt", "..a/b"] {
            assert!(is_inside(name), "{name}");
        }
        for name in [
            "",
            "/a",
            "a//b",
            "../a",
            "a/../../b",
            "C:/a",
            "a\\..\\b",
            "a/",
        ] {
            assert!(!is_inside(name), "{name}");

            let file = File {
                name: name.to_owned(),
                content: Vec::new(),
            };

            assert_eq!(split(&join(&[file])), None, "{name}");
        }
    }
}
