//! Si un archivo tiene una imagen, sin abrirla entera.

use std::fs::File;
use std::io::Read;
use std::path::Path;

/// Cuánto se mira de un archivo. Un SVG puede empezar con comentarios.
const HEAD: u64 = 4096;

/// Cómo empieza cada clase de imagen.
const SIGNATURES: &[&[u8]] = &[
    b"\x89PNG\r\n\x1a\n",
    b"\xff\xd8\xff",
    b"GIF87a",
    b"GIF89a",
    b"BM",
];

/// Si un archivo parece una imagen de las que se pueden mostrar.
pub(super) fn is_image(path: &Path) -> bool {
    let mut head = Vec::new();
    let is_read = File::open(path).and_then(|file| file.take(HEAD).read_to_end(&mut head));

    is_read.is_ok()
        && (SIGNATURES.iter().any(|start| head.starts_with(start))
            || String::from_utf8_lossy(&head).contains("<svg"))
}
