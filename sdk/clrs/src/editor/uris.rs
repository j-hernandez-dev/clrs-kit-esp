//! Cómo se nombra un archivo en los mensajes: `file:///c%3A/carpeta/programa.clrs`.

use std::fmt::Write;

use clrsc::normalize_path;

/// La ruta normalizada de un archivo. Nada, si no está en el disco, como un documento sin guardar.
pub fn to_path(uri: &str) -> Option<String> {
    let path = decode(uri.strip_prefix("file://")?)?;
    let bytes = path.as_bytes();
    // En Windows, la unidad va después de una barra.
    let has_drive = bytes.len() > 2 && bytes[1].is_ascii_alphabetic() && bytes[2] == b':';

    normalize_path(if has_drive { &path[1..] } else { &path })
}

/// El nombre de un archivo por su ruta normalizada. La unidad va en minúscula, como en VS Code.
pub fn from_path(path: &str) -> String {
    let mut uri = String::from("file://");
    let mut rest = path;

    if !path.starts_with('/') {
        uri.push('/');
        uri.push_str(&path[..1].to_ascii_lowercase());
        rest = &path[1..];
    }
    for byte in rest.bytes() {
        if byte.is_ascii_alphanumeric() || b"/-._~".contains(&byte) {
            uri.push(char::from(byte));
        } else {
            write!(uri, "%{byte:02X}").expect("un texto siempre admite más");
        }
    }
    uri
}

fn decode(text: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.as_bytes();

    while let Some((&first, after)) = rest.split_first() {
        if first == b'%'
            && let Some(digits) = after.get(..2)
            && let Ok(digits) = std::str::from_utf8(digits)
            && let Ok(byte) = u8::from_str_radix(digits, 16)
        {
            bytes.push(byte);
            rest = &after[2..];
        } else {
            bytes.push(first);
            rest = after;
        }
    }
    String::from_utf8(bytes).ok()
}

#[cfg(test)]
mod tests {
    use super::{from_path, to_path};

    #[test]
    fn a_path_survives_the_trip() {
        for path in ["C:/a b/ñ.clrs", "/p/100%.clrs", "/p/a#b?.clrs"] {
            assert_eq!(to_path(&from_path(path)).as_deref(), Some(path));
        }
        assert_eq!(
            to_path("file:///c%3A/p/a.clrs").as_deref(),
            Some("C:/p/a.clrs")
        );
        assert_eq!(to_path("untitled:Untitled-1"), None);
        assert_eq!(to_path("file://servidor/a.clrs"), None);
    }
}
