//! Lo que maneja un número: `CampoNumerico`, `Deslizador`, `BarraDesplazamiento` y `BarraProgreso`.

use crate::gui::choices::{Orientation, Side};
use crate::gui::datum::{Admitted, AsDatum, Datum, choice_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Dos números más cercanos son el mismo para un `CampoNumerico`.
const EPSILON: f64 = 1e-10;

/// Cuántos decimales muestra como mucho cada uno.
const FIELD_DECIMALS: i32 = 20;
const SLIDER_DECIMALS: i32 = 64;

/// Un número con sus límites.
#[derive(Debug, Clone, Copy)]
pub struct Scale {
    value: f64,
    minimum: f64,
    maximum: f64,
    /// Cuánto avanza.
    pub step: f64,
    /// Con cuántos decimales se escribe.
    pub decimals: i32,
}

impl Scale {
    fn new(minimum: f64, maximum: f64, step: f64, most_decimals: i32) -> Self {
        let decimals = if step.abs() >= 1.0 {
            0
        } else {
            #[allow(
                clippy::cast_possible_truncation,
                reason = "su exponente cabe de sobra"
            )]
            let exponent = step.abs().log10().floor() as i32;

            exponent.abs().min(most_decimals)
        };

        Self {
            value: minimum,
            minimum,
            maximum,
            step,
            decimals,
        }
    }

    /// El número.
    pub const fn value(&self) -> f64 {
        self.value
    }

    /// El menor que admite.
    pub const fn minimum(&self) -> f64 {
        self.minimum
    }

    /// El mayor que admite.
    pub const fn maximum(&self) -> f64 {
        self.maximum
    }

    /// Lo cambia por el más cercano que admite.
    pub(in crate::gui) fn move_to(&mut self, value: f64) {
        self.value = value.min(self.maximum).max(self.minimum);
    }

    fn set_value(&mut self, value: f64) -> Written {
        if (self.minimum..=self.maximum).contains(&value) {
            self.value = value;
            Ok(())
        } else {
            Err(Problem::InvalidValue)
        }
    }

    fn set_limits(&mut self, minimum: f64, maximum: f64) -> Written {
        if minimum > maximum {
            return Err(Problem::InvalidValue);
        }
        (self.minimum, self.maximum) = (minimum, maximum);
        self.move_to(self.value);
        Ok(())
    }

    fn read(&self, property: &str) -> Option<Datum> {
        Some(match property {
            "valor" => self.value.datum(),
            "minimo" => self.minimum.datum(),
            "maximo" => self.maximum.datum(),
            "paso" => self.step.datum(),
            "decimales" => self.decimals.datum(),
            _ => return None,
        })
    }

    /// Dice si la propiedad era suya.
    fn write(
        &mut self,
        property: &str,
        value: &Datum,
        most_decimals: i32,
    ) -> Result<bool, Problem> {
        match property {
            "valor" => self.set_value(value.number())?,
            "minimo" => self.set_limits(value.number(), self.maximum)?,
            "maximo" => self.set_limits(self.minimum, value.number())?,
            "paso" => self.step = value.number(),
            "decimales" => {
                let decimals = value.integer()?;

                if decimals > most_decimals {
                    return Err(Problem::InvalidValue);
                }
                self.decimals = decimals;
            }
            _ => return Ok(false),
        }
        Ok(true)
    }
}

/// Un `CampoNumerico`.
#[derive(Debug, Clone)]
pub struct NumberField {
    /// Su número.
    pub scale: Scale,
    /// Si sólo admite escribir números.
    pub is_numeric: bool,
    /// Si el número siempre está a un número entero de pasos del mínimo.
    pub snaps: bool,
    /// Si después del máximo sigue el mínimo.
    pub wraps: bool,
}

impl NumberField {
    pub(super) fn new(minimum: f64, maximum: f64, step: f64) -> Self {
        Self {
            scale: Scale::new(minimum, maximum, step, FIELD_DECIMALS),
            is_numeric: true,
            snaps: false,
            wraps: false,
        }
    }

    /// El paso más cercano a un número.
    pub(in crate::gui) fn snapped(&self, value: f64) -> f64 {
        let Scale { minimum, step, .. } = self.scale;
        let steps = (value - minimum) / step;
        let nearest = if steps - steps.floor() < steps.ceil() - steps {
            steps.floor()
        } else {
            steps.ceil()
        };

        nearest.mul_add(step, minimum)
    }
}

impl Properties for NumberField {
    fn read(&self, property: &str) -> Datum {
        self.scale.read(property).unwrap_or_else(|| {
            match property {
                "solo_numeros" => self.is_numeric,
                "ajustar_saltos" => self.snaps,
                _ => self.wraps,
            }
            .datum()
        })
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        let before = self.scale.value;

        if self.scale.write(property, value, FIELD_DECIMALS)? {
            if property == "valor" && (self.scale.value - before).abs() <= EPSILON {
                self.scale.value = before;
            }
            return Ok(());
        }
        match property {
            "solo_numeros" => self.is_numeric = value.boolean(),
            "ajustar_saltos" => {
                let is_new = value.boolean() && !self.snaps;

                self.snaps = value.boolean();
                if is_new {
                    self.scale.move_to(self.snapped(self.scale.value));
                }
            }
            _ => self.wraps = value.boolean(),
        }
        Ok(())
    }
}

/// Un `Deslizador`.
#[derive(Debug, Clone)]
#[allow(clippy::struct_excessive_bools, reason = "son sus propiedades")]
pub struct Slider {
    /// Su número.
    pub scale: Scale,
    /// Hacia dónde se extiende.
    pub orientation: Orientation,
    /// Si se ve el número.
    pub shows_value: bool,
    /// De qué lado se ve.
    pub value_side: Side,
    /// Si se resalta desde el principio hasta donde está.
    pub shows_origin: bool,
    /// Si crece al revés.
    pub is_inverted: bool,
}

impl Slider {
    pub(super) fn new(orientation: Orientation, minimum: f64, maximum: f64, step: f64) -> Self {
        Self {
            scale: Scale::new(minimum, maximum, step, SLIDER_DECIMALS),
            orientation,
            shows_value: false,
            value_side: Side::Top,
            shows_origin: true,
            is_inverted: false,
        }
    }
}

impl Properties for Slider {
    fn read(&self, property: &str) -> Datum {
        self.scale.read(property).unwrap_or_else(|| match property {
            "orientacion" => choice_datum(self.orientation),
            "mostrar_valor" => self.shows_value.datum(),
            "posicion_valor" => choice_datum(self.value_side),
            "mostrar_origen" => self.shows_origin.datum(),
            _ => self.is_inverted.datum(),
        })
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        if self.scale.write(property, value, SLIDER_DECIMALS)? {
            return Ok(());
        }
        match property {
            "orientacion" => self.orientation = value.choice(),
            "mostrar_valor" => self.shows_value = value.boolean(),
            "posicion_valor" => self.value_side = value.choice(),
            "mostrar_origen" => self.shows_origin = value.boolean(),
            _ => self.is_inverted = value.boolean(),
        }
        Ok(())
    }
}

/// Una `BarraDesplazamiento`.
#[derive(Debug, Clone)]
pub struct Scrollbar {
    /// Hacia dónde se extiende.
    pub orientation: Orientation,
    minimum: f64,
    maximum: f64,
    value: f64,
    /// Cuánto avanza.
    pub step: f64,
    /// Cuánto se ve a la vez, que es lo que mide su tirador.
    pub page: f64,
}

impl Scrollbar {
    pub(super) const fn new(orientation: Orientation) -> Self {
        Self {
            orientation,
            minimum: 0.0,
            maximum: 100.0,
            value: 0.0,
            step: 1.0,
            page: 10.0,
        }
    }

    /// El menor que admite.
    pub const fn minimum(&self) -> f64 {
        self.minimum
    }

    /// El mayor que admite.
    pub const fn maximum(&self) -> f64 {
        self.maximum
    }

    /// Dónde está.
    pub fn value(&self) -> f64 {
        self.inside(self.value)
    }

    fn inside(&self, value: f64) -> f64 {
        value.max(self.minimum).min(self.maximum)
    }

    /// La mueve lo más cerca que puede. Su final es donde el tirador llega al borde, con el redondeo de esa resta.
    pub(in crate::gui) fn move_to(&mut self, value: f64) {
        let last = self.maximum + self.page - self.page;

        self.value = self.inside(value).min(last).max(self.minimum);
    }
}

impl Properties for Scrollbar {
    fn read(&self, property: &str) -> Datum {
        match property {
            "orientacion" => choice_datum(self.orientation),
            "minimo" => self.minimum.datum(),
            "maximo" => self.maximum.datum(),
            "valor" => self.value().datum(),
            "paso" => self.step.datum(),
            _ => self.page.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        if property == "orientacion" {
            self.orientation = value.choice();
            return Ok(());
        }

        let number = value.number();

        match property {
            "valor" => {
                if !(self.minimum..=self.maximum).contains(&number) {
                    return Err(Problem::InvalidValue);
                }
                self.move_to(number);
            }
            "paso" => self.step = number,
            "pagina" => {
                self.page = number;
                self.move_to(self.value());
            }
            limit => {
                let (minimum, maximum) = if limit == "minimo" {
                    (number, self.maximum)
                } else {
                    (self.minimum, number)
                };

                if minimum > maximum {
                    return Err(Problem::InvalidValue);
                }
                (self.minimum, self.maximum) = (minimum, maximum);
                self.move_to(self.value);
            }
        }
        Ok(())
    }
}

/// Una `BarraProgreso`.
#[derive(Debug, Clone)]
pub struct Progress {
    /// Hacia dónde se extiende.
    pub orientation: Orientation,
    /// Cuánto lleva: de 0 a 1.
    pub fraction: f64,
    /// Lo que dice, si no es el porcentaje.
    pub text: Option<String>,
    /// Si se ve el texto.
    pub shows_text: bool,
    /// Si crece al revés.
    pub is_inverted: bool,
    /// Cuánto avanza cada pulso.
    pub pulse_step: f64,
    /// Cuántos pulsos lleva, si no se sabe cuánto falta.
    pub pulses: Option<u32>,
}

impl Progress {
    pub(super) const fn new() -> Self {
        Self {
            orientation: Orientation::Horizontal,
            fraction: 0.0,
            text: None,
            shows_text: false,
            is_inverted: false,
            pulse_step: 0.1,
            pulses: None,
        }
    }
}

impl Properties for Progress {
    fn read(&self, property: &str) -> Datum {
        match property {
            "orientacion" => choice_datum(self.orientation),
            "progreso" => self.fraction.datum(),
            "texto" => self.text.datum(),
            "mostrar_texto" => self.shows_text.datum(),
            "invertido" => self.is_inverted.datum(),
            _ => self.pulse_step.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "orientacion" => self.orientation = value.choice(),
            "progreso" => {
                self.fraction = value.number();
                self.pulses = None;
            }
            "texto" => self.text = value.optional_text(),
            "mostrar_texto" => self.shows_text = value.boolean(),
            "invertido" => self.is_inverted = value.boolean(),
            _ => self.pulse_step = value.number(),
        }
        Ok(())
    }
}
