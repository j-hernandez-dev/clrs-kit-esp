//! Pone el icono y la descripción del instalador, y busca lo que lleva dentro.

use std::path::PathBuf;
use std::{env, fs};

include!("../clrs/recursos.rs");

/// Dónde se dice qué archivo lleva dentro el instalador: el que crea `empaquetar`.
const PACKAGE: &str = "CLRS_SDK_PAQUETE";

fn main() {
    let folder = PathBuf::from(env::var_os("OUT_DIR").expect("la da Cargo"));
    let write = |name: &str, content: &[u8]| {
        let path = folder.join(name);

        fs::write(&path, content).expect("se puede escribir en la carpeta de Cargo");
        path
    };
    // Al compilarlo para probarlo no lleva nada.
    let package = env::var_os(PACKAGE).map_or_else(|| write("nada", &[]), PathBuf::from);

    println!("cargo:rerun-if-env-changed={PACKAGE}");
    println!("cargo:rerun-if-changed={}", package.display());
    println!("cargo:rustc-env={PACKAGE}={}", package.display());

    println!("cargo:rerun-if-changed=../clrs/recursos.rs");
    println!("cargo:rerun-if-changed=../clrs/icono/clrs.ico");
    println!("cargo:rerun-if-changed=instalador.manifest");
    if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let read = |path: &str| fs::read(path).expect("está el archivo");
        let look = icon_and_manifest(
            &read("../clrs/icono/clrs.ico"),
            &read("instalador.manifest"),
        );

        // Se abre desde la carpeta de descargas: sólo carga las bibliotecas de Windows, y no una que alguien haya dejado a su lado.
        println!("cargo:rustc-link-arg-bins=/DEPENDENTLOADFLAG:0x800");
        // También a las pruebas: sin el manifiesto, Windows no encuentra los diálogos y no se abren.
        println!(
            "cargo:rustc-link-arg={}",
            write("instalador.res", &look).display()
        );
        for (name, text) in [
            ("instalar", "Instalador de CLRS SDK"),
            ("desinstalar", "Desinstalador de CLRS SDK"),
        ] {
            let about = description(text, env!("CARGO_PKG_VERSION"));
            let path = write(&format!("{name}.res"), &about);

            println!("cargo:rustc-link-arg-bin={name}={}", path.display());
        }
    }
}
