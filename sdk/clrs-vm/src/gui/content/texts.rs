//! Lo que se lee y lo que se escribe: `Etiqueta`, `Encabezado`, `Insignia`, los campos de texto y `AreaTexto`.

use crate::gui::Written;
use crate::gui::choices::{BadgePlace, Ellipsis, Justification, Wrap};
use crate::gui::datum::{Admitted, AsDatum, Datum, choice_datum};

use super::Properties;

/// Cuántos caracteres caben en un campo de una línea.
const MAXIMUM_LENGTH: usize = 65_535;

/// Una `Etiqueta`.
#[derive(Debug, Clone)]
#[allow(clippy::struct_excessive_bools, reason = "son sus propiedades")]
pub struct Label {
    /// Lo que dice.
    pub text: String,
    /// Si se puede seleccionar para copiarlo.
    pub is_selectable: bool,
    /// Si salta de línea al no caber.
    pub wraps: bool,
    /// Por dónde salta.
    pub wrap: Wrap,
    /// Cómo se alinean sus líneas.
    pub justification: Justification,
    /// Por dónde se recorta si no cabe.
    pub ellipsis: Ellipsis,
    /// Cuántos caracteres ocupa como mínimo. Con -1, los que tenga.
    pub width: i32,
}

impl Label {
    pub(super) const fn new(text: String) -> Self {
        Self {
            text,
            is_selectable: false,
            wraps: false,
            wrap: Wrap::Word,
            justification: Justification::Left,
            ellipsis: Ellipsis::None,
            width: -1,
        }
    }
}

impl Properties for Label {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            "seleccionable" => self.is_selectable.datum(),
            "ajuste_linea" => self.wraps.datum(),
            "modo_ajuste" => choice_datum(if self.wraps { self.wrap } else { Wrap::None }),
            "justificacion" => choice_datum(self.justification),
            "elipsis" => choice_datum(self.ellipsis),
            _ => self.width.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "texto" => self.text = value.text(),
            "seleccionable" => self.is_selectable = value.boolean(),
            "ajuste_linea" => self.wraps = value.boolean(),
            "modo_ajuste" => {
                let wrap = value.choice();

                self.wraps = wrap != Wrap::None;
                if self.wraps {
                    self.wrap = wrap;
                }
            }
            "justificacion" => self.justification = value.choice(),
            "elipsis" => self.ellipsis = value.choice(),
            _ => self.width = value.integer()?,
        }
        Ok(())
    }
}

/// Un `Encabezado`.
#[derive(Debug, Clone)]
pub struct Heading {
    /// Lo que dice.
    pub text: String,
    /// De 1, el más grande, a 3.
    pub level: i32,
}

impl Properties for Heading {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            _ => self.level.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "texto" => self.text = value.text(),
            _ => self.level = value.integer()?,
        }
        Ok(())
    }
}

/// Una `Insignia`.
#[derive(Debug, Clone)]
pub struct Badge {
    /// Lo que dice. Vacía, no se ve.
    pub text: String,
    /// En qué esquina va, si acompaña a un componente.
    pub place: BadgePlace,
}

impl Properties for Badge {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            _ => choice_datum(self.place),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "texto" => self.text = value.text(),
            _ => self.place = value.choice(),
        }
        Ok(())
    }
}

/// Un `CampoEntrada` o un `CampoContrasena`.
#[derive(Debug, Clone)]
#[allow(clippy::struct_excessive_bools, reason = "son sus propiedades")]
pub struct Entry {
    text: String,
    /// Si la persona puede cambiarlo.
    pub is_editable: bool,
    /// Lo que se ve mientras está vacío.
    pub placeholder: Option<String>,
    /// Cuántos caracteres admite. Con 0, no hay límite propio.
    pub maximum_length: i32,
    /// Cuántos caracteres ocupa como mínimo. Con -1, decide él.
    pub width: i32,
    /// Dónde va el texto: 0 es al principio y 1, al final.
    pub alignment: f64,
    /// Si tiene borde.
    pub has_frame: bool,
    /// Si oculta lo que se escribe.
    pub is_password: bool,
    /// Si ofrece un botón para verlo.
    pub can_reveal: bool,
    /// Si `Entrar` pulsa el botón predeterminado de la ventana.
    pub activates_default: bool,
}

impl Entry {
    pub(super) const fn new(is_password: bool) -> Self {
        Self {
            text: String::new(),
            is_editable: true,
            placeholder: None,
            maximum_length: 0,
            width: -1,
            alignment: 0.0,
            has_frame: true,
            is_password,
            can_reveal: false,
            activates_default: false,
        }
    }

    /// Lo que tiene escrito.
    pub fn text(&self) -> &str {
        &self.text
    }

    /// Cuántos caracteres caben.
    pub fn capacity(&self) -> usize {
        match usize::try_from(self.maximum_length) {
            Ok(length) if length > 0 => length,
            _ => MAXIMUM_LENGTH,
        }
    }

    /// Cambia lo que tiene escrito. Lo que no cabe se descarta.
    pub(in crate::gui) fn set_text(&mut self, text: &str) {
        self.text = text.chars().take(self.capacity()).collect();
    }
}

impl Properties for Entry {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            "editable" => self.is_editable.datum(),
            "marcador" => self.placeholder.datum(),
            "longitud_maxima" => self.maximum_length.datum(),
            "ancho_caracteres" => self.width.datum(),
            "alineacion_texto" => self.alignment.datum(),
            "marco" => self.has_frame.datum(),
            "mostrar_revelar" => self.can_reveal.datum(),
            _ => self.activates_default.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "texto" => self.set_text(&value.text()),
            "editable" => self.is_editable = value.boolean(),
            "marcador" => self.placeholder = value.optional_text(),
            "longitud_maxima" => {
                self.maximum_length = value.integer()?;
                self.set_text(&self.text.clone());
            }
            "ancho_caracteres" => self.width = value.integer()?,
            "alineacion_texto" => self.alignment = value.number(),
            "marco" => self.has_frame = value.boolean(),
            "mostrar_revelar" => self.can_reveal = value.boolean(),
            _ => self.activates_default = value.boolean(),
        }
        Ok(())
    }
}

/// Un `AreaTexto`.
#[derive(Debug, Clone)]
#[allow(clippy::struct_excessive_bools, reason = "son sus propiedades")]
pub struct TextArea {
    /// Lo que tiene escrito.
    pub text: String,
    /// Si la persona puede cambiarlo.
    pub is_editable: bool,
    /// Por dónde saltan sus líneas.
    pub wrap: Wrap,
    /// Si todas sus letras miden lo mismo.
    pub is_monospaced: bool,
    /// Si el tabulador escribe en ella, en vez de pasar al control siguiente.
    pub accepts_tab: bool,
    /// Si se ve dónde se escribe.
    pub shows_cursor: bool,
    /// Si lo que se escribe reemplaza lo que había.
    pub overwrites: bool,
}

impl TextArea {
    pub(super) const fn new() -> Self {
        Self {
            text: String::new(),
            is_editable: true,
            wrap: Wrap::None,
            is_monospaced: false,
            accepts_tab: true,
            shows_cursor: true,
            overwrites: false,
        }
    }
}

impl Properties for TextArea {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            "editable" => self.is_editable.datum(),
            "modo_ajuste" => choice_datum(self.wrap),
            "monoespaciado" => self.is_monospaced.datum(),
            "acepta_tabulador" => self.accepts_tab.datum(),
            "cursor_visible" => self.shows_cursor.datum(),
            _ => self.overwrites.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "texto" => self.text = value.text(),
            "editable" => self.is_editable = value.boolean(),
            "modo_ajuste" => self.wrap = value.choice(),
            "monoespaciado" => self.is_monospaced = value.boolean(),
            "acepta_tabulador" => self.accepts_tab = value.boolean(),
            "cursor_visible" => self.shows_cursor = value.boolean(),
            _ => self.overwrites = value.boolean(),
        }
        Ok(())
    }
}
