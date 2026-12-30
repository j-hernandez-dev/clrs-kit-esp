//! Compara cómo se ven los componentes con sus imágenes de referencia, en claro y en oscuro.
//!
//! Si el cambio es a propósito, se actualizan con la variable `ACTUALIZAR_IMAGENES`, y después se miran.

use std::path::{Path, PathBuf};

use pruebas::{Person, play, play_in};
use ventanas::egui::accesskit::Role;
use ventanas::offscreen::Picture;

fn folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("ventanas")
}

/// Compara lo que se ve con sus imágenes de referencia. Da en qué se distingue.
fn compare(person: &mut Person<'_>, name: &str) -> Vec<String> {
    let mut problems = Vec::new();

    for (is_dark, theme) in [(false, "claro"), (true, "oscuro")] {
        person.viewer.is_dark = is_dark;

        let name = format!("{name}-{theme}");
        let picture = person.picture();
        let path = folder().join(format!("{name}.png"));

        if std::env::var_os("ACTUALIZAR_IMAGENES").is_some() {
            picture.save(&path).expect("se puede guardar la imagen");
            continue;
        }

        let approved = Picture::read(&path).expect("está la imagen de referencia");
        let count = picture.differences(&approved);

        if count.is_none_or(|count| count * 2000 > picture.pixels.len()) {
            let own = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("{name}.png"));

            picture.save(&own).expect("se puede guardar la imagen");
            problems.push(format!(
                "{name} no se ve igual: {count:?} puntos distintos. Está en {}",
                own.display()
            ));
        }
    }
    problems
}

#[test]
fn components_look_as_approved() {
    let source = include_str!("../ventanas/galeria.clrs");
    let mut problems = Vec::new();
    let played = play_in(Some(&folder()), source, |person| {
        person.expect_written("listo");
        person.window("¿Guardar los cambios?");
        problems = compare(person, "galeria");
    });

    assert_eq!(played.error, None);
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn what_opens_looks_as_approved() {
    let source = r##"incluir "clrs.lib.gui"

Principal()
    Ventana("v", "Abierto")
    Caja("c", "vertical", 8)
    SelectorColor("color")
    Establecer("color", "color", "#1F6CC9")
    Anexar("c", "color")
    Contener("v", "c")
    Establecer("v", "alto", 300)
    Mostrar("v")
"##;
    let mut problems = Vec::new();
    let played = play(source, |person| {
        let window = person.window("Abierto");

        person.click(window, Role::ColorWell, "color");
        // Aparece poco a poco.
        person.viewer.wait(1.0);
        problems = compare(person, "color");
    });

    assert_eq!(played.error, None);
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}
