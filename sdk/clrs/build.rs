//! Prepara el enlace de los programas y, en Windows, les pone su icono.

use std::path::{Path, PathBuf};
use std::{env, fs};

include!("../ventanas/enlace.rs");

/// Las clases de recurso de Windows que se usan.
const ICON: u16 = 3;
const ICON_GROUP: u16 = 14;
const MANIFEST: u16 = 24;

fn main() {
    delay_graphics();
    println!("cargo:rerun-if-changed=icono/clrs.ico");
    println!("cargo:rerun-if-changed=icono/clrs.manifest");
    if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let folder = PathBuf::from(env::var_os("OUT_DIR").expect("la da Cargo"));
        let path = folder.join("clrs.res");

        fs::write(&path, resources()).expect("se puede escribir en la carpeta de Cargo");
        println!("cargo:rustc-link-arg-bins={}", path.display());
    }
}

/// Los recursos, como los entiende el enlazador de Microsoft: así no hace falta su compilador de recursos.
fn resources() -> Vec<u8> {
    let read = |name: &str| fs::read(Path::new("icono").join(name)).expect("está el archivo");
    let icon = read("clrs.ico");
    let number = |at: usize| u16::from_le_bytes([icon[at], icon[at + 1]]);
    let long = |at: usize| {
        u32::from_le_bytes([icon[at], icon[at + 1], icon[at + 2], icon[at + 3]]) as usize
    };
    // Un `.res` empieza con un recurso vacío.
    let mut file = Vec::new();
    let mut group = icon[..6].to_vec();

    add(&mut file, 0, 0, &[]);
    for image in 0..number(4) {
        // Cada dibujo del icono es un recurso, y el grupo dice cuáles son.
        let entry = 6 + 16 * usize::from(image);
        let (size, start) = (long(entry + 8), long(entry + 12));

        add(&mut file, ICON, image + 1, &icon[start..start + size]);
        group.extend_from_slice(&icon[entry..entry + 12]);
        group.extend_from_slice(&(image + 1).to_le_bytes());
    }
    add(&mut file, ICON_GROUP, 1, &group);
    add(&mut file, MANIFEST, 1, &read("clrs.manifest"));
    file
}

fn add(file: &mut Vec<u8>, kind: u16, name: u16, content: &[u8]) {
    const HEADER: u32 = 32;

    for number in [content.len() as u32, HEADER] {
        file.extend_from_slice(&number.to_le_bytes());
    }
    for number in [0xFFFF, kind, 0xFFFF, name] {
        file.extend_from_slice(&number.to_le_bytes());
    }
    // Su versión, sus características y su idioma: no importan.
    file.extend_from_slice(&[0; 16]);
    file.extend_from_slice(content);
    file.resize(file.len().next_multiple_of(4), 0);
}
