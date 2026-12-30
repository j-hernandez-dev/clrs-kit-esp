//! Lo que reparte el espacio o lo separa, y las imágenes.

use std::path::PathBuf;

use crate::gui::choices::{Orientation, ScrollPolicy};
use crate::gui::datum::{Admitted, AsDatum, Datum, choice_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Una `Caja` o una `BarraHerramientas`.
#[derive(Debug, Clone)]
pub struct Stack {
    /// Hacia dónde van sus hijos.
    pub orientation: Orientation,
    /// Cuánto hay entre uno y otro.
    pub spacing: i32,
    /// Si todos ocupan lo mismo.
    pub is_homogeneous: bool,
}

impl Properties for Stack {
    fn read(&self, property: &str) -> Datum {
        match property {
            "orientacion" => choice_datum(self.orientation),
            "separacion" => self.spacing.datum(),
            _ => self.is_homogeneous.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "orientacion" => self.orientation = value.choice(),
            "separacion" => self.spacing = value.integer()?,
            _ => self.is_homogeneous = value.boolean(),
        }
        Ok(())
    }
}

/// Una `Cuadricula`.
#[derive(Debug, Clone, Default)]
pub struct Grid {
    /// Cuánto hay entre una columna y otra, y entre una fila y otra.
    pub spacing: [i32; 2],
    /// Si todas las columnas miden lo mismo, y si lo miden todas las filas.
    pub is_homogeneous: [bool; 2],
}

impl Properties for Grid {
    fn read(&self, property: &str) -> Datum {
        match property {
            "separacion_filas" => self.spacing[1].datum(),
            "separacion_columnas" => self.spacing[0].datum(),
            "filas_homogeneas" => self.is_homogeneous[1].datum(),
            _ => self.is_homogeneous[0].datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "separacion_filas" => self.spacing[1] = value.integer()?,
            "separacion_columnas" => self.spacing[0] = value.integer()?,
            "filas_homogeneas" => self.is_homogeneous[1] = value.boolean(),
            _ => self.is_homogeneous[0] = value.boolean(),
        }
        Ok(())
    }
}

/// Un `ContenedorDesplazable`.
#[derive(Debug, Clone)]
pub struct ScrollArea {
    /// Cuándo se ve cada barra: la horizontal y la vertical.
    pub policies: [ScrollPolicy; 2],
    /// Si sigue moviéndose al soltarlo.
    pub is_kinetic: bool,
    /// Si sus barras van encima de lo que contiene.
    pub overlays_bars: bool,
    /// Si tiene borde.
    pub has_frame: bool,
    /// Lo que debe verse como mínimo de lo que contiene. Con -1, decide él.
    pub minimum: [i32; 2],
    /// Lo que puede ocupar como máximo. Con -1, lo que haga falta.
    pub maximum: [i32; 2],
}

impl ScrollArea {
    pub(super) const fn new() -> Self {
        Self {
            policies: [ScrollPolicy::Automatic; 2],
            is_kinetic: true,
            overlays_bars: true,
            has_frame: false,
            minimum: [-1; 2],
            maximum: [-1; 2],
        }
    }
}

/// Qué medida nombra una propiedad: si es la mínima, y su eje.
fn content_size(property: &str) -> Option<(bool, usize)> {
    Some(match property {
        "ancho_contenido_minimo" => (true, 0),
        "alto_contenido_minimo" => (true, 1),
        "ancho_contenido_maximo" => (false, 0),
        "alto_contenido_maximo" => (false, 1),
        _ => return None,
    })
}

impl Properties for ScrollArea {
    fn read(&self, property: &str) -> Datum {
        match (property, content_size(property)) {
            (_, Some((true, axis))) => self.minimum[axis].datum(),
            (_, Some((false, axis))) => self.maximum[axis].datum(),
            ("politica_horizontal", _) => choice_datum(self.policies[0]),
            ("politica_vertical", _) => choice_datum(self.policies[1]),
            ("desplazamiento_cinetico", _) => self.is_kinetic.datum(),
            ("desplazamiento_superpuesto", _) => self.overlays_bars.datum(),
            _ => self.has_frame.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        if let Some((is_minimum, axis)) = content_size(property) {
            let size = value.integer()?;
            let (minimum, maximum) = if is_minimum {
                (size, self.maximum[axis])
            } else {
                (self.minimum[axis], size)
            };

            if minimum != -1 && maximum != -1 && minimum > maximum {
                return Err(Problem::InvalidValue);
            }
            (self.minimum[axis], self.maximum[axis]) = (minimum, maximum);
            return Ok(());
        }
        match property {
            "politica_horizontal" => self.policies[0] = value.choice(),
            "politica_vertical" => self.policies[1] = value.choice(),
            "desplazamiento_cinetico" => self.is_kinetic = value.boolean(),
            "desplazamiento_superpuesto" => self.overlays_bars = value.boolean(),
            _ => self.has_frame = value.boolean(),
        }
        Ok(())
    }
}

/// Un `Grupo` o un `Expandible`.
#[derive(Debug, Clone)]
pub struct Titled {
    /// Su título.
    pub title: String,
    /// Si está abierto. Un `Grupo` lo está siempre.
    pub is_open: bool,
}

impl Properties for Titled {
    fn read(&self, property: &str) -> Datum {
        match property {
            "titulo" => self.title.datum(),
            _ => self.is_open.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "titulo" => self.title = value.text(),
            _ => self.is_open = value.boolean(),
        }
        Ok(())
    }
}

/// Un `Separador`.
#[derive(Debug, Clone)]
pub struct Separator {
    /// Hacia dónde se extiende la línea.
    pub orientation: Orientation,
}

impl Properties for Separator {
    fn read(&self, _: &str) -> Datum {
        choice_datum(self.orientation)
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        self.orientation = value.choice();
        Ok(())
    }
}

/// Una `BarraEstado`. Lo que informa a la derecha son sus hijos.
#[derive(Debug, Clone, Default)]
pub struct StatusBar {
    /// Lo que cuenta.
    pub text: String,
}

impl Properties for StatusBar {
    fn read(&self, _: &str) -> Datum {
        self.text.datum()
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        self.text = value.text();
        Ok(())
    }
}

/// Un `IndicadorCarga`.
#[derive(Debug, Clone, Default)]
pub struct Spinner {
    /// Si está girando.
    pub is_active: bool,
}

impl Properties for Spinner {
    fn read(&self, _: &str) -> Datum {
        self.is_active.datum()
    }

    fn write(&mut self, _: &str, _: &Datum) -> Written {
        Err(Problem::ReadOnly)
    }
}

/// El icono que ocupa el lugar de una imagen que no se pudo abrir.
pub const MISSING_ICON: &str = "image-missing";

/// Una `Imagen`.
#[derive(Debug, Clone)]
pub struct Image {
    /// Lo que muestra.
    pub source: ImageSource,
    /// Cuánto mide. Con -1, lo que mida la imagen.
    pub size: i32,
}

/// Lo que muestra una `Imagen`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImageSource {
    /// Nada.
    Empty,
    /// Un archivo.
    File(PathBuf),
    /// Un icono, por su nombre.
    Icon(String),
}

impl Properties for Image {
    fn read(&self, property: &str) -> Datum {
        match (property, &self.source) {
            ("icono", ImageSource::Icon(name)) => name.datum(),
            ("icono", _) => Datum::Null,
            _ => self.size.datum(),
        }
    }

    // Abrir un archivo es cosa del modelo, que sabe en qué carpeta está el programa.
    fn write(&mut self, property: &str, value: &Datum) -> Written {
        if property == "tamano_pixel" {
            self.size = value.integer()?;
            return Ok(());
        }
        match (value.optional_text(), &self.source) {
            (Some(name), _) => self.source = ImageSource::Icon(name),
            // Sólo quita un icono: un archivo se queda.
            (None, ImageSource::Icon(_)) => self.source = ImageSource::Empty,
            (None, _) => {}
        }
        Ok(())
    }
}
