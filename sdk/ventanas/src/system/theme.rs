//! Lo que prefiere la persona en su sistema: los colores y el movimiento.

use super::Proxy;

pub const fn of(theme: winit::window::Theme) -> egui::Theme {
    match theme {
        winit::window::Theme::Dark => egui::Theme::Dark,
        winit::window::Theme::Light => egui::Theme::Light,
    }
}

/// Windows ya avisa a cada ventana.
#[cfg(windows)]
pub fn watch(_: Proxy) {}

/// Si el sistema pide menos movimiento.
#[cfg(windows)]
#[allow(unsafe_code, reason = "sólo pregunta al sistema")]
pub fn is_calm() -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{
        SPI_GETCLIENTAREAANIMATION, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, SystemParametersInfoW,
    };

    let mut has_animations = windows::core::BOOL(1);
    // SAFETY: recibe un lugar válido donde escribir, que sólo se usa aquí.
    let answer = unsafe {
        SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            Some((&raw mut has_animations).cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };

    answer.is_ok() && !has_animations.as_bool()
}

/// Si el sistema pide menos movimiento.
#[cfg(not(windows))]
pub fn is_calm() -> bool {
    super::files::portal::IS_CALM.load(std::sync::atomic::Ordering::Relaxed)
}

/// Pregunta al escritorio, y sigue atento por si cambia. Si no contesta, no se sabe.
#[cfg(not(windows))]
pub fn watch(proxy: Proxy) {
    // Si no se puede, se usan los colores oscuros.
    let _ = std::thread::Builder::new()
        .name("colores".to_owned())
        .spawn(move || {
            super::files::portal::watch_theme(|theme| {
                proxy.send_event(super::Notice::Theme(theme)).is_ok()
            })
        });
}
