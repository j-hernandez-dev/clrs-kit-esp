//! Los límites entre las piezas del SDK, según el plan de la 4.0.0:
//!
//! - cada pieza sólo usa las que tiene permitidas;
//! - toda dependencia externa está aprobada, con una licencia compatible con MIT;
//! - nada del SDK usa archivos de fuera de `sdk/`.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Cada pieza y las que puede usar.
const PIECES: &[(&str, &[&str])] = &[
    ("bytecode", &[]),
    ("catalogo", &[]),
    ("clrsc", &["bytecode", "catalogo"]),
    ("clrs-vm", &["bytecode", "catalogo"]),
    ("servicio-lenguaje", &["catalogo", "clrsc"]),
    // Dibuja los componentes que guarda CLRS VM. Es la única que usa bibliotecas de fuera.
    ("ventanas", &["clrs-vm"]),
    (
        "clrs",
        &[
            "bytecode",
            "catalogo",
            "clrs-vm",
            "clrsc",
            "servicio-lenguaje",
            "ventanas",
        ],
    ),
    // Copia los programas ya compilados: no usa ninguna pieza.
    ("instalador", &[]),
    // Compara lo que hacen las demás con la 3.0.0. Ninguna la usa: no llega a quien instala el SDK.
    (
        "pruebas",
        &[
            "bytecode",
            "catalogo",
            "clrs",
            "clrs-vm",
            "clrsc",
            "servicio-lenguaje",
            "ventanas",
        ],
    ),
];

/// Las dependencias externas aprobadas: quién las usa, cómo se llaman y su licencia. Al añadir una se comprueban también las
/// de lo que trae.
const EXTERNAL: &[(&str, &str, &str)] = &[
    ("clrs", "libc", "MIT o Apache-2.0"),
    ("clrs", "windows", "MIT o Apache-2.0"),
    ("instalador", "windows", "MIT o Apache-2.0"),
    ("ventanas", "egui", "MIT o Apache-2.0"),
    ("ventanas", "egui-wgpu", "MIT o Apache-2.0"),
    ("ventanas", "egui-winit", "MIT o Apache-2.0"),
    ("ventanas", "egui_glow", "MIT o Apache-2.0"),
    ("ventanas", "egui_system_font_provider", "MIT o Apache-2.0"),
    (
        "ventanas",
        "epaint_default_fonts",
        "MIT o Apache-2.0; la letra Hack, MIT",
    ),
    ("ventanas", "glow", "MIT, Apache-2.0 o Zlib"),
    ("ventanas", "glutin", "Apache-2.0"),
    ("ventanas", "glutin-winit", "MIT"),
    ("ventanas", "image", "MIT o Apache-2.0"),
    ("ventanas", "libc", "MIT o Apache-2.0"),
    ("ventanas", "pollster", "MIT o Apache-2.0"),
    ("ventanas", "resvg", "MIT o Apache-2.0"),
    ("ventanas", "wgpu", "MIT o Apache-2.0"),
    ("ventanas", "windows", "MIT o Apache-2.0"),
    ("ventanas", "winit", "Apache-2.0"),
    ("ventanas", "zbus", "MIT"),
];

fn sdk() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("clrs está dentro de sdk")
        .to_path_buf()
}

/// Las carpetas de `sdk/` que tienen un `Cargo.toml`.
fn existing_pieces() -> BTreeSet<String> {
    fs::read_dir(sdk())
        .expect("sdk se puede leer")
        .map(|entry| entry.expect("la carpeta se puede leer"))
        .filter(|entry| entry.path().join("Cargo.toml").is_file())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect()
}

/// Los nombres declarados en las secciones de dependencias de un `Cargo.toml`.
fn dependencies(manifest: &str) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    let mut inside = false;

    for line in manifest.lines().map(str::trim) {
        if let Some(section) = line
            .strip_prefix('[')
            .and_then(|rest| rest.strip_suffix(']'))
        {
            inside = section.ends_with("dependencies");
            // `[dependencies.nombre]` declara una sola dependencia.
            if let Some((_, name)) = section.rsplit_once("dependencies.") {
                names.insert(name.to_owned());
            }
        } else if inside
            // Una lista de rasgos puede ocupar varias líneas.
            && line.starts_with(|first: char| first.is_ascii_alphabetic())
        {
            let name = line.split(['=', '.', ' ']).next().unwrap_or_default();
            names.insert(name.to_owned());
        }
    }

    names
}

/// Los problemas de una pieza que declara estas dependencias.
fn violations(piece: &str, manifest: &str) -> Vec<String> {
    let Some((_, allowed)) = PIECES.iter().find(|(name, _)| *name == piece) else {
        return vec![format!("{piece} no está en la lista de piezas")];
    };

    dependencies(manifest)
        .into_iter()
        .filter(|name| {
            let is_approved = EXTERNAL
                .iter()
                .any(|(user, own, _)| *user == piece && own == name);

            !allowed.contains(&name.as_str()) && !is_approved
        })
        .map(|name| format!("{piece} no puede usar {name}"))
        .collect()
}

/// Si una ruta relativa a `directory` sale de `sdk/`.
fn leaves_the_sdk(directory: &Path, relative: &str) -> bool {
    let mut depth = directory
        .strip_prefix(sdk())
        .expect("la carpeta está en sdk")
        .components()
        .count();

    for component in Path::new(relative).components() {
        match component {
            Component::Normal(_) => depth += 1,
            Component::CurDir => {}
            Component::ParentDir if depth > 0 => depth -= 1,
            _ => return true,
        }
    }

    false
}

/// Los textos entre comillas que suben de carpeta.
fn upward_paths(source: &str) -> impl Iterator<Item = &str> {
    source
        .split('"')
        .skip(1)
        .step_by(2)
        .filter(|text| text.starts_with("../"))
}

fn files(directory: &Path, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(directory).expect("la carpeta se puede leer") {
        let path = entry.expect("el archivo se puede leer").path();

        if path.is_dir() {
            files(&path, found);
        } else if path
            .extension()
            .is_some_and(|kind| kind == "rs" || kind == "toml")
        {
            found.push(path);
        }
    }
}

#[test]
fn each_piece_only_uses_what_it_may() {
    let problems: Vec<_> = existing_pieces()
        .iter()
        .flat_map(|piece| {
            let manifest = fs::read_to_string(sdk().join(piece).join("Cargo.toml"))
                .expect("Cargo.toml se puede leer");
            violations(piece, &manifest)
        })
        .collect();

    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn nothing_uses_files_outside_the_sdk() {
    let mut sources = Vec::new();

    for piece in existing_pieces() {
        files(&sdk().join(piece), &mut sources);
    }

    let own = Path::new(file!()).file_name();

    for path in sources.iter().filter(|path| path.file_name() != own) {
        let source = fs::read_to_string(path).expect("el archivo se puede leer");
        let directory = path.parent().expect("el archivo está en una carpeta");

        for relative in upward_paths(&source) {
            assert!(
                !leaves_the_sdk(directory, relative),
                "{} usa {relative}",
                path.display()
            );
        }
    }
}

#[test]
fn the_check_finds_each_kind_of_violation() {
    assert_eq!(
        violations("clrs-vm", "[dependencies]\nclrsc.workspace = true\n"),
        ["clrs-vm no puede usar clrsc"]
    );
    assert_eq!(
        violations(
            "clrsc",
            "[dev-dependencies]\nserde = \"1\"\n[lints]\nworkspace = true\n"
        ),
        ["clrsc no puede usar serde"]
    );
    assert_eq!(
        violations(
            "bytecode",
            "[dependencies.catalogo]\npath = \"../catalogo\"\n"
        ),
        ["bytecode no puede usar catalogo"]
    );
    assert_eq!(
        violations("otra", ""),
        ["otra no está en la lista de piezas"]
    );
    assert!(
        violations(
            "clrsc",
            "[dependencies]\n# nota\nbytecode.workspace = true\n"
        )
        .is_empty()
    );

    let source = sdk().join("clrsc").join("src");

    assert!(leaves_the_sdk(
        &source,
        "../../../src/ast/core/NodeTypes.js"
    ));
    assert!(!leaves_the_sdk(&source, "../../pruebas/hola.clrs"));
    assert_eq!(
        upward_paths("include_str!(\"../a.txt\"); \"b\"").collect::<Vec<_>>(),
        ["../a.txt"]
    );
}
