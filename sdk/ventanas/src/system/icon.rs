//! El icono de las ventanas: el de CLRS.

use std::sync::OnceLock;

use winit::window::Icon;

/// El de la barra de título. En X11 hay uno solo, y es el grande.
#[cfg(any(windows, test))]
pub fn small() -> Option<Icon> {
    static OWN: OnceLock<Option<Icon>> = OnceLock::new();

    OWN.get_or_init(|| read(include_bytes!("../../icono/clrs-32.png")))
        .clone()
}

/// El de la barra de tareas y el del cambio de una ventana a otra.
pub fn large() -> Option<Icon> {
    static OWN: OnceLock<Option<Icon>> = OnceLock::new();

    OWN.get_or_init(|| read(include_bytes!("../../icono/clrs-128.png")))
        .clone()
}

/// Sin icono, la ventana se abre igual.
fn read(bytes: &[u8]) -> Option<Icon> {
    let picture = image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
        .ok()?
        .into_rgba8();
    let (width, height) = picture.dimensions();

    Icon::from_rgba(picture.into_raw(), width, height).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_can_be_read() {
        assert!(small().is_some() && large().is_some());
    }
}
