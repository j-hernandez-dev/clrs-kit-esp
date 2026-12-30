//! Lo que ofrece opciones: `ListaDesplegable`, `CuadroCombinado`, `SelectorFecha`, `SelectorHora` y `SelectorColor`.

use std::collections::{BTreeSet, HashMap};

use catalogo::Accepts;

use crate::gui::datum::{Admitted, AsDatum, Datum, chosen_index, index_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Una `ListaDesplegable`.
#[derive(Debug, Clone)]
pub struct DropDown {
    /// Sus opciones.
    pub options: Vec<String>,
    /// La elegida.
    pub selected: Option<usize>,
    /// Si deja buscar entre ellas.
    pub has_search: bool,
    /// Si se ve la flecha.
    pub shows_arrow: bool,
}

impl DropDown {
    pub(super) fn new(options: Vec<String>) -> Self {
        Self {
            selected: (!options.is_empty()).then_some(0),
            options,
            has_search: false,
            shows_arrow: true,
        }
    }
}

impl Properties for DropDown {
    fn read(&self, property: &str) -> Datum {
        match property {
            "opciones" => self.options.datum(),
            "seleccion" => index_datum(self.selected),
            "valor" => self
                .selected
                .map(|index| self.options[index].clone())
                .datum(),
            "busqueda" => self.has_search.datum(),
            _ => self.shows_arrow.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "opciones" => {
                self.options = value.texts();
                self.selected = self.selected.filter(|&index| index < self.options.len());
            }
            "seleccion" => self.selected = chosen_index(value, self.options.len())?,
            "busqueda" => self.has_search = value.boolean(),
            _ => self.shows_arrow = value.boolean(),
        }
        Ok(())
    }
}

/// Cuántos caracteres caben en un campo de una línea.
const MAXIMUM_LENGTH: usize = 65_535;

/// Un `CuadroCombinado`: un campo de texto que sugiere opciones.
#[derive(Debug, Clone)]
pub struct ComboBox {
    options: Vec<String>,
    /// Dónde está la primera opción con cada texto. Así no hay que recorrerlas cada vez que se escribe.
    positions: HashMap<String, usize>,
    text: String,
    /// Lo que se ve mientras está vacío.
    pub placeholder: Option<String>,
    selected: Option<usize>,
}

impl ComboBox {
    pub(super) fn new(options: Vec<String>) -> Self {
        let mut own = Self {
            options: Vec::new(),
            positions: HashMap::new(),
            text: String::new(),
            placeholder: None,
            selected: None,
        };

        own.set_options(options);
        own
    }

    /// Sus opciones.
    pub fn options(&self) -> &[String] {
        &self.options
    }

    /// Lo que tiene escrito.
    pub fn text(&self) -> &str {
        &self.text
    }

    /// La opción que coincide con lo escrito.
    pub const fn selected(&self) -> Option<usize> {
        self.selected
    }

    fn set_options(&mut self, options: Vec<String>) {
        self.options = options;
        self.positions.clear();
        for (index, option) in self.options.iter().enumerate() {
            self.positions.entry(option.clone()).or_insert(index);
        }
    }

    /// Con textos repetidos, conserva el índice elegido mientras siga teniendo ese texto.
    fn find_selected(&mut self) {
        let is_same = self
            .selected
            .and_then(|index| self.options.get(index))
            .is_some_and(|option| *option == self.text);

        if !is_same {
            self.selected = self.positions.get(&self.text).copied();
        }
    }

    /// Cambia lo que tiene escrito.
    pub(in crate::gui) fn set_text(&mut self, text: &str) {
        self.text = text.chars().take(MAXIMUM_LENGTH).collect();
        self.find_selected();
    }

    /// Elige una opción: su texto pasa al campo.
    pub(in crate::gui) fn select(&mut self, index: Option<usize>) {
        if let Some(option) = index.and_then(|index| self.options.get(index)) {
            self.text = option.chars().take(MAXIMUM_LENGTH).collect();
        }
        self.selected = index;
    }
}

impl Properties for ComboBox {
    fn read(&self, property: &str) -> Datum {
        match property {
            "opciones" => self.options.datum(),
            "texto" => self.text.datum(),
            "marcador" => self.placeholder.datum(),
            _ => index_datum(self.selected),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "opciones" => {
                self.set_options(value.texts());
                self.find_selected();
            }
            "texto" => self.set_text(&value.text()),
            "marcador" => self.placeholder = value.optional_text(),
            _ => self.select(chosen_index(value, self.options.len())?),
        }
        Ok(())
    }
}

/// Un `SelectorFecha`.
#[derive(Debug, Clone)]
pub struct Calendar {
    /// Año, mes y día.
    pub date: [i32; 3],
    /// Los días marcados, del mes que sea.
    pub marks: BTreeSet<i32>,
    /// Si se ven los nombres de los días.
    pub shows_day_names: bool,
    /// Si se ven el mes y el año.
    pub shows_heading: bool,
    /// Si se ve el número de cada semana.
    pub shows_week_numbers: bool,
}

impl Calendar {
    pub(super) const fn new(today: [i32; 3]) -> Self {
        Self {
            date: today,
            marks: BTreeSet::new(),
            shows_day_names: true,
            shows_heading: true,
            shows_week_numbers: false,
        }
    }
}

impl Properties for Calendar {
    fn read(&self, property: &str) -> Datum {
        match property {
            "fecha" => self.date[..].datum(),
            "mostrar_dias_semana" => self.shows_day_names.datum(),
            "mostrar_encabezado" => self.shows_heading.datum(),
            _ => self.shows_week_numbers.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "fecha" => {
                let date = value.items();
                let year = date[0].integer()?;

                if !(1..=9999).contains(&year) {
                    return Err(Problem::Failed);
                }
                self.date = [year, date[1].integer()?, date[2].integer()?];
            }
            "mostrar_dias_semana" => self.shows_day_names = value.boolean(),
            "mostrar_encabezado" => self.shows_heading = value.boolean(),
            _ => self.shows_week_numbers = value.boolean(),
        }
        Ok(())
    }
}

/// Un `SelectorHora`.
#[derive(Debug, Clone, Copy, Default)]
pub struct TimePicker {
    /// Hora, minuto y segundo.
    pub time: [i32; 3],
    /// Si se ven los segundos.
    pub has_seconds: bool,
}

impl TimePicker {
    /// Las partes que se ven.
    pub fn parts(&self) -> &[i32] {
        &self.time[..if self.has_seconds { 3 } else { 2 }]
    }
}

impl Properties for TimePicker {
    fn read(&self, _: &str) -> Datum {
        self.parts().datum()
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        let parts = value.items();

        for (place, part) in self.time.iter_mut().enumerate() {
            *part = parts.get(place).map_or(Ok(0), Admitted::integer)?;
        }
        self.has_seconds = parts.len() == 3;
        Ok(())
    }
}

/// Un `SelectorColor`.
#[derive(Debug, Clone, Copy, Default)]
pub struct ColorPicker {
    /// Rojo, verde y azul.
    pub color: [u8; 3],
}

impl ColorPicker {
    /// El código de un color, en mayúsculas.
    pub fn code([red, green, blue]: [u8; 3]) -> String {
        format!("#{red:02X}{green:02X}{blue:02X}")
    }

    /// El color que tiene ese código. Nada, si no es uno.
    pub fn read_code(code: &str) -> Option<[u8; 3]> {
        if !Accepts::Color.admits(&code.datum()) {
            return None;
        }

        let part = |at: usize| u8::from_str_radix(code.get(at..at + 2)?, 16).ok();

        Some([part(1)?, part(3)?, part(5)?])
    }
}

impl Properties for ColorPicker {
    fn read(&self, _: &str) -> Datum {
        Self::code(self.color).datum()
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        self.color = Self::read_code(&value.text()).ok_or(Problem::InvalidValue)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_color_is_read_in_capitals() {
        let mut picker = ColorPicker::default();

        assert_eq!(picker.read("color"), "#000000".datum());
        assert_eq!(picker.write("color", &"#1f6cc9".datum()), Ok(()));
        assert_eq!(picker.color, [0x1F, 0x6C, 0xC9]);
        assert_eq!(picker.read("color"), "#1F6CC9".datum());
        assert_eq!(
            picker.write("color", &"azul".datum()),
            Err(Problem::InvalidValue)
        );
        assert_eq!(picker.color, [0x1F, 0x6C, 0xC9]);
    }
}
