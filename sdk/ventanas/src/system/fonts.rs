//! Las letras del sistema, para los caracteres que no tiene la nuestra: japonés, árabe, emojis…

use std::sync::{Arc, OnceLock};

use egui::epaint::text::{FallbackRequest, FontInsert, FontProvider};
use egui_system_font_provider::SystemFontProvider;

/// Buscarlas cuesta tiempo y memoria: se hace la primera vez que falta un carácter.
#[derive(Default)]
struct OnDemand(OnceLock<SystemFontProvider>);

impl FontProvider for OnDemand {
    fn font_for(&self, request: &FallbackRequest<'_>) -> Option<FontInsert> {
        self.0
            .get_or_init(SystemFontProvider::new)
            .font_for(request)
    }
}

/// Las mismas para todas las ventanas.
pub fn system() -> Arc<dyn FontProvider> {
    static FONTS: OnceLock<Arc<OnDemand>> = OnceLock::new();

    Arc::clone(FONTS.get_or_init(Arc::default)) as Arc<dyn FontProvider>
}
