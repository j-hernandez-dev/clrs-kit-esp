//! Prepara el enlace de los programas y, en Windows, les pone su icono.

use std::path::PathBuf;
use std::{env, fs};

include!("../ventanas/enlace.rs");
include!("recursos.rs");

fn main() {
    delay_graphics();
    println!("cargo:rerun-if-changed=recursos.rs");
    println!("cargo:rerun-if-changed=icono/clrs.ico");
    println!("cargo:rerun-if-changed=icono/clrs.manifest");
    if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let read = |path: &str| fs::read(path).expect("está el archivo");
        let write = |name: &str, content: Vec<u8>| {
            let path = PathBuf::from(env::var_os("OUT_DIR").expect("la da Cargo")).join(name);

            fs::write(&path, content).expect("se puede escribir en la carpeta de Cargo");
            path.display().to_string()
        };
        let look = write(
            "clrs.res",
            icon_and_manifest(&read("icono/clrs.ico"), &read("icono/clrs.manifest")),
        );
        let about = write(
            "acerca.res",
            description("CLRS SDK", env!("CARGO_PKG_VERSION")),
        );

        println!("cargo:rustc-link-arg-bins={look}");
        // Un programa exportado no es CLRS SDK: Windows lo nombra por su archivo.
        println!("cargo:rustc-link-arg-bin=clrs={about}");
    }
}
