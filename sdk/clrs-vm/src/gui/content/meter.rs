//! `Medidor`: un valor dentro de un rango, y si es bueno.

use crate::gui::choices::{Level, Orientation};
use crate::gui::datum::{Admitted, AsDatum, Datum, choice_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Un `Medidor`.
#[derive(Debug, Clone)]
pub struct Meter {
    value: f64,
    minimum: f64,
    maximum: f64,
    /// Hasta dónde llega la zona baja, y desde dónde empieza la alta. Entre las dos está la de en medio.
    limits: [Option<f64>; 2],
    /// Un valor de la zona buena. Sin él, es la de en medio.
    best: Option<f64>,
    /// Lo que dice, si no es el porcentaje.
    pub text: Option<String>,
    /// Si se ve el texto.
    pub shows_text: bool,
    /// Hacia dónde se extiende.
    pub orientation: Orientation,
}

impl Meter {
    pub(super) const fn new(minimum: f64, maximum: f64) -> Self {
        Self {
            value: minimum,
            minimum,
            maximum,
            limits: [None; 2],
            best: None,
            text: None,
            shows_text: false,
            orientation: Orientation::Horizontal,
        }
    }

    /// El valor.
    pub const fn value(&self) -> f64 {
        self.value
    }

    /// El menor y el mayor que admite.
    pub const fn range(&self) -> [f64; 2] {
        [self.minimum, self.maximum]
    }

    /// Dónde está un valor en el rango, de 0 a 1.
    pub fn portion(&self, value: f64) -> f64 {
        // Por mitades: la distancia entre dos números enormes no siempre cabe en otro.
        let from = self.minimum / 2.0;

        ((value / 2.0 - from) / (self.maximum / 2.0 - from)).clamp(0.0, 1.0)
    }

    /// Los límites de sus zonas que tenga.
    pub fn limits(&self) -> impl Iterator<Item = f64> {
        self.limits.into_iter().flatten()
    }

    /// Cómo está el valor: depende de lo lejos que quede su zona de la buena.
    pub fn level(&self) -> Level {
        if self.limits == [None; 2] {
            return Level::Normal;
        }

        let zone = |value: f64| -> i32 {
            match self.limits {
                [Some(low), _] if value < low => 0,
                [_, Some(high)] if value > high => 2,
                _ => 1,
            }
        };

        match (zone(self.value) - self.best.map_or(1, zone)).abs() {
            0 => Level::Normal,
            1 => Level::Attention,
            _ => Level::Critical,
        }
    }

    /// Lo que dice.
    pub fn shown_text(&self) -> String {
        self.text
            .clone()
            .unwrap_or_else(|| format!("{} %", (self.portion(self.value) * 100.0).round()))
    }

    /// Si cada número está donde le toca.
    fn is_ordered(&self) -> bool {
        let is_inside = |value: f64| (self.minimum..=self.maximum).contains(&value);

        self.minimum < self.maximum
            && self.limits().chain(self.best).all(is_inside)
            && !matches!(self.limits, [Some(low), Some(high)] if low > high)
    }
}

impl Properties for Meter {
    fn read(&self, property: &str) -> Datum {
        match property {
            "valor" => self.value.datum(),
            "minimo" => self.minimum.datum(),
            "maximo" => self.maximum.datum(),
            "bajo" => self.limits[0].datum(),
            "alto" => self.limits[1].datum(),
            "optimo" => self.best.datum(),
            "nivel" => choice_datum(self.level()),
            "texto" => self.text.datum(),
            "mostrar_texto" => self.shows_text.datum(),
            _ => choice_datum(self.orientation),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        let mut next = self.clone();
        let optional = || (*value != Datum::Null).then(|| value.number());

        match property {
            "valor" => {
                next.value = value.number();
                if !(self.minimum..=self.maximum).contains(&next.value) {
                    return Err(Problem::InvalidValue);
                }
            }
            "minimo" => next.minimum = value.number(),
            "maximo" => next.maximum = value.number(),
            "bajo" => next.limits[0] = optional(),
            "alto" => next.limits[1] = optional(),
            "optimo" => next.best = optional(),
            "texto" => next.text = value.optional_text(),
            "mostrar_texto" => next.shows_text = value.boolean(),
            _ => next.orientation = value.choice(),
        }
        if !next.is_ordered() {
            return Err(Problem::InvalidValue);
        }
        // Al cambiar el rango, el valor se queda en el extremo más cercano, como en los demás controles.
        next.value = next.value.clamp(next.minimum, next.maximum);
        *self = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un medidor de 0 a 100 con esos límites y ese valor bueno.
    fn meter(limits: [Option<f64>; 2], best: Option<f64>) -> Meter {
        Meter {
            limits,
            best,
            ..Meter::new(0.0, 100.0)
        }
    }

    #[test]
    fn the_level_depends_on_how_far_the_good_zone_is() {
        use Level::{Attention, Critical, Normal};

        let both = [Some(60.0), Some(85.0)];

        for (limits, best, levels) in [
            // Sin límites, siempre es normal.
            ([None; 2], Some(0.0), [Normal; 5]),
            // Cuanto menos, mejor.
            (
                both,
                Some(0.0),
                [Normal, Attention, Attention, Critical, Critical],
            ),
            // Cuanto más, mejor.
            (
                both,
                Some(100.0),
                [Critical, Attention, Attention, Normal, Normal],
            ),
            // Sin valor bueno, la zona de en medio. Un valor igual a un límite está en ella.
            (
                both,
                None,
                [Attention, Normal, Normal, Attention, Attention],
            ),
            // Con un solo límite hay dos zonas.
            (
                [Some(60.0), None],
                None,
                [Attention, Normal, Normal, Normal, Normal],
            ),
            (
                [None, Some(85.0)],
                None,
                [Normal, Normal, Normal, Attention, Attention],
            ),
        ] {
            let mut meter = meter(limits, best);

            for (value, level) in [40.0, 60.0, 85.0, 86.0, 100.0].into_iter().zip(levels) {
                meter.value = value;
                assert_eq!(meter.level(), level, "{value} con {limits:?} y {best:?}");
            }
        }
    }

    #[test]
    fn its_numbers_keep_their_order() {
        let mut meter = meter([Some(20.0), Some(80.0)], Some(50.0));
        let number = Datum::Number;

        for (property, value) in [
            ("valor", 101.0),
            ("valor", -1.0),
            ("minimo", 100.0),
            ("minimo", 21.0),
            ("maximo", 79.0),
            ("bajo", 81.0),
            ("bajo", -1.0),
            ("alto", 19.0),
            ("optimo", 101.0),
        ] {
            let before = format!("{meter:?}");

            assert_eq!(
                meter.write(property, &number(value)),
                Err(Problem::InvalidValue),
                "{property} = {value}"
            );
            // Lo que falla no cambia nada.
            assert_eq!(format!("{meter:?}"), before);
        }

        // El valor se ajusta al rango nuevo.
        assert_eq!(meter.write("valor", &number(100.0)), Ok(()));
        assert_eq!(meter.write("maximo", &number(90.0)), Ok(()));
        assert_eq!(meter.read("valor"), number(90.0));
        assert_eq!(meter.write("bajo", &Datum::Null), Ok(()));
        assert_eq!(meter.read("bajo"), Datum::Null);
    }

    #[test]
    fn it_says_how_full_it_is() {
        let mut meter = Meter::new(-10.0, 30.0);

        meter.value = 0.0;
        assert_eq!(meter.shown_text(), "25 %");
        meter.text = Some("0 °C".to_owned());
        assert_eq!(meter.shown_text(), "0 °C");

        // También con un rango que no cabe en un número.
        let huge = Meter::new(f64::MIN, f64::MAX);

        assert!((huge.portion(0.0) - 0.5).abs() < 1e-9);
    }
}
