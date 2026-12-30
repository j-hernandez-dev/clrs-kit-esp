//! Los menús, `BotonMenu`, `MigasPan` y `AyudaEmergente`.

use crate::gui::Written;
use crate::gui::datum::{Admitted, AsDatum, Datum};

use super::{Button, Properties};

/// Un `Menu` o un `MenuContextual`.
#[derive(Debug, Clone)]
pub struct Options {
    /// El título de un `Menu`.
    pub title: String,
    /// Los textos que ofrece.
    pub options: Vec<String>,
}

impl Properties for Options {
    fn read(&self, property: &str) -> Datum {
        match property {
            "titulo" => self.title.datum(),
            _ => self.options.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "titulo" => self.title = value.text(),
            _ => self.options = value.texts(),
        }
        Ok(())
    }
}

/// Un `BotonMenu`.
#[derive(Debug, Clone)]
pub struct MenuButton {
    /// Cómo es el botón.
    pub face: Button,
    /// Los textos que ofrece.
    pub options: Vec<String>,
}

impl Properties for MenuButton {
    fn read(&self, property: &str) -> Datum {
        match property {
            "opciones" => self.options.datum(),
            _ => self.face.read(property),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        if property == "opciones" {
            self.options = value.texts();
            return Ok(());
        }
        self.face.write(property, value)
    }
}

/// Unas `MigasPan`.
#[derive(Debug, Clone)]
pub struct Breadcrumbs {
    /// Los textos, desde la raíz hasta el lugar actual.
    pub route: Vec<String>,
}

impl Properties for Breadcrumbs {
    fn read(&self, property: &str) -> Datum {
        match property {
            "ruta" => self.route.datum(),
            _ => self.route.last().cloned().datum(),
        }
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        self.route = value.texts();
        Ok(())
    }
}

/// Una `AyudaEmergente`.
#[derive(Debug, Clone)]
pub struct Tooltip {
    /// Lo que dice. Vacía, no se ve.
    pub text: String,
}

impl Properties for Tooltip {
    fn read(&self, _: &str) -> Datum {
        self.text.datum()
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        self.text = value.text();
        Ok(())
    }
}
