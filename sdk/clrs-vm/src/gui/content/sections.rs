//! Los contenedores de secciones: `Pestanas` y `Acordeon`.

use crate::gui::datum::{AsDatum, Datum, chosen_index, index_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Unas `Pestanas` o un `Acordeon`. Cada sección es un hijo, en el mismo orden.
#[derive(Debug, Clone)]
pub struct Sections {
    /// Sus títulos.
    pub titles: Vec<String>,
    /// La que se ve.
    pub selected: Option<usize>,
    /// Si siempre se ve una, como en `Pestanas`.
    pub is_tabbed: bool,
    /// Cuántas veces ocupó otra página el lugar de la elegida: su número es el mismo, pero ya no es la misma.
    pub turn: u32,
}

impl Sections {
    pub(super) const fn new(is_tabbed: bool) -> Self {
        Self {
            titles: Vec::new(),
            selected: None,
            is_tabbed,
            turn: 0,
        }
    }

    pub(in crate::gui) fn add(&mut self, title: String) {
        self.titles.push(title);
        if self.is_tabbed && self.selected.is_none() {
            self.selected = Some(0);
        }
    }

    pub(in crate::gui) fn remove(&mut self, index: usize) {
        self.titles.remove(index);
        self.selected = match self.selected {
            Some(selected) if selected == index => {
                self.turn += 1;
                // La siguiente ocupa su lugar y, si era la última, la anterior.
                (self.is_tabbed && !self.titles.is_empty())
                    .then(|| index.min(self.titles.len() - 1))
            }
            Some(selected) if selected > index => Some(selected - 1),
            selected => selected,
        };
    }
}

impl Properties for Sections {
    fn read(&self, property: &str) -> Datum {
        match property {
            "cantidad" => self.titles.len().datum(),
            _ => index_datum(self.selected),
        }
    }

    fn write(&mut self, _: &str, value: &Datum) -> Written {
        let selected = chosen_index(value, self.titles.len())?;

        if self.is_tabbed && selected.is_none() && !self.titles.is_empty() {
            return Err(Problem::InvalidValue);
        }
        self.selected = selected;
        Ok(())
    }
}
