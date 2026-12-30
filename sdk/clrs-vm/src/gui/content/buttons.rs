//! Lo que se pulsa: los botones, `Enlace`, `Casilla`, `BotonRadio` e `Interruptor`.

use crate::gui::Written;
use crate::gui::datum::{Admitted, AsDatum, Datum};

use super::Properties;

/// Un `Boton`, un `BotonAlternable` o un `Enlace`.
#[derive(Debug, Clone)]
pub struct Button {
    /// Lo que dice. Vacío, si muestra un icono.
    pub text: String,
    /// El icono que muestra en lugar del texto.
    pub icon: Option<String>,
    /// Si tiene borde.
    pub has_frame: bool,
    /// Si está activado. Sólo cambia en un `BotonAlternable`.
    pub is_active: bool,
    /// La dirección de un `Enlace`.
    pub link: Option<Link>,
}

/// A dónde lleva un `Enlace`.
#[derive(Debug, Clone)]
pub struct Link {
    /// La dirección.
    pub address: String,
    /// Si ya se abrió.
    pub is_visited: bool,
}

impl Button {
    pub(super) const fn new(text: String, link: Option<Link>) -> Self {
        Self {
            text,
            icon: None,
            has_frame: link.is_none(),
            is_active: false,
            link,
        }
    }
}

impl Properties for Button {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            "icono" => self.icon.datum(),
            "marco" => self.has_frame.datum(),
            "activo" => self.is_active.datum(),
            "uri" => self.link.as_ref().map(|link| link.address.clone()).datum(),
            _ => self
                .link
                .as_ref()
                .is_some_and(|link| link.is_visited)
                .datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            // Muestra una cosa o la otra.
            "texto" => {
                self.text = value.text();
                self.icon = None;
            }
            "icono" => {
                let icon = value.optional_text();

                if icon.is_some() {
                    self.text.clear();
                }
                self.icon = icon;
            }
            "marco" => self.has_frame = value.boolean(),
            "activo" => self.is_active = value.boolean(),
            property => {
                if let Some(link) = &mut self.link {
                    if property == "uri" {
                        link.address = value.text();
                        link.is_visited = false;
                    } else {
                        link.is_visited = value.boolean();
                    }
                }
            }
        }
        Ok(())
    }
}

/// Una `Casilla` o un `BotonRadio`.
#[derive(Debug, Clone)]
pub struct Check {
    /// Lo que dice.
    pub text: String,
    /// Si está marcada.
    pub is_active: bool,
    /// Si no se ve ni marcada ni sin marcar.
    pub is_undecided: bool,
    /// El nombre que comparten las opciones de un `BotonRadio`. Nada, si es una `Casilla`.
    pub group: Option<String>,
}

impl Check {
    pub(super) const fn new(text: String, group: Option<String>) -> Self {
        Self {
            text,
            is_active: false,
            is_undecided: false,
            group,
        }
    }
}

impl Properties for Check {
    fn read(&self, property: &str) -> Datum {
        match property {
            "texto" => self.text.datum(),
            "activo" => self.is_active.datum(),
            "indeterminado" => self.is_undecided.datum(),
            _ => self.group.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "texto" => self.text = value.text(),
            "activo" => self.is_active = value.boolean(),
            _ => self.is_undecided = value.boolean(),
        }
        Ok(())
    }
}

/// Un `Interruptor`.
#[derive(Debug, Clone, Default)]
pub struct Switch {
    /// Si está encendido.
    pub is_active: bool,
}

impl Properties for Switch {
    fn read(&self, _: &str) -> Datum {
        self.is_active.datum()
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        self.is_active = value.boolean();
        Ok(())
    }
}
