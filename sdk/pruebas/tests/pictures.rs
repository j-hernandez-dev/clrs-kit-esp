//! Compara cómo se ven los componentes con sus imágenes de referencia, en claro y en oscuro.
//!
//! Si el cambio es a propósito, se actualizan con la variable `ACTUALIZAR_IMAGENES`, y después se miran.

use std::path::{Path, PathBuf};

use pruebas::play_in;
use ventanas::offscreen::Picture;

fn folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("ventanas")
}

#[test]
fn components_look_as_approved() {
    let source = include_str!("../ventanas/galeria.clrs");
    let mut problems = Vec::new();
    let played = play_in(Some(&folder()), source, |person| {
        person.expect_written("listo");
        person.window("¿Guardar los cambios?");
        for (is_dark, name) in [(false, "galeria-claro"), (true, "galeria-oscuro")] {
            person.viewer.is_dark = is_dark;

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
    });

    assert_eq!(played.error, None);
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}
