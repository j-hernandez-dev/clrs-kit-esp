//! Lo que tiene filas que se eligen: `CuadroLista` y `Tabla`.

use std::collections::BTreeSet;

use crate::gui::choices::SelectionMode;
use crate::gui::datum::{Admitted, AsDatum, Datum, choice_datum, index_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Las filas elegidas.
#[derive(Debug, Clone)]
pub struct Selection {
    /// Cuántas se pueden elegir.
    pub mode: SelectionMode,
    rows: BTreeSet<usize>,
}

impl Selection {
    const fn new() -> Self {
        Self {
            mode: SelectionMode::Single,
            rows: BTreeSet::new(),
        }
    }

    /// Las elegidas, en orden.
    pub const fn rows(&self) -> &BTreeSet<usize> {
        &self.rows
    }

    /// Si una lo está.
    pub fn contains(&self, row: usize) -> bool {
        self.rows.contains(&row)
    }

    /// Elige unas filas. De las que no caben en su modo, vale la primera.
    pub(in crate::gui) fn set(&mut self, rows: impl IntoIterator<Item = usize>) {
        let most = match self.mode {
            SelectionMode::None => 0,
            SelectionMode::Multiple => usize::MAX,
            SelectionMode::Single | SelectionMode::Browse => 1,
        };

        self.rows = rows.into_iter().take(most).collect();
    }

    /// Una fila nueva se mete en un lugar.
    fn insert(&mut self, at: usize) {
        self.rows = self
            .rows
            .iter()
            .map(|&row| if row >= at { row + 1 } else { row })
            .collect();
    }

    /// Una fila se quita.
    fn remove(&mut self, at: usize) {
        self.rows = self
            .rows
            .iter()
            .filter(|&&row| row != at)
            .map(|&row| if row > at { row - 1 } else { row })
            .collect();
    }

    fn read(&self) -> Datum {
        match self.mode {
            SelectionMode::None => Datum::Null,
            SelectionMode::Multiple => Datum::Array(self.rows.iter().map(AsDatum::datum).collect()),
            SelectionMode::Single | SelectionMode::Browse => {
                index_datum(self.rows.first().copied())
            }
        }
    }

    fn write(&mut self, value: &Datum, count: usize) -> Written {
        let indexes = match (self.mode, value) {
            (SelectionMode::None, _) => return Err(Problem::NoAction),
            (SelectionMode::Multiple, Datum::Array(items)) => items.as_slice(),
            (SelectionMode::Single | SelectionMode::Browse, Datum::Number(-1.0)) => &[],
            (SelectionMode::Single | SelectionMode::Browse, Datum::Number(_)) => {
                std::slice::from_ref(value)
            }
            _ => return Err(Problem::InvalidValue),
        };
        let rows = indexes
            .iter()
            .map(|index| {
                usize::try_from(index.integer().unwrap_or(-1))
                    .ok()
                    .filter(|&index| index < count)
                    .ok_or(Problem::InvalidValue)
            })
            .collect::<Result<BTreeSet<_>, _>>()?;

        self.rows = rows;
        Ok(())
    }

    fn set_mode(&mut self, mode: SelectionMode) {
        self.mode = mode;
        self.set(self.rows.clone());
    }
}

/// Un `CuadroLista`. Cada fila es un hijo, en el mismo orden.
#[derive(Debug, Clone)]
pub struct List {
    /// Las filas elegidas.
    pub selection: Selection,
    /// Cuántas filas tiene.
    count: usize,
    /// Si basta un clic para activar una fila. Si no, hacen falta dos.
    pub activates_on_click: bool,
    /// Si hay una línea entre sus filas.
    pub has_separators: bool,
}

impl List {
    pub(super) const fn new() -> Self {
        Self {
            selection: Selection::new(),
            count: 0,
            activates_on_click: true,
            has_separators: false,
        }
    }

    pub(in crate::gui) fn insert(&mut self, at: usize) {
        self.count += 1;
        self.selection.insert(at);
    }

    pub(in crate::gui) fn remove(&mut self, at: usize) {
        self.count -= 1;
        self.selection.remove(at);
    }
}

impl Properties for List {
    fn read(&self, property: &str) -> Datum {
        match property {
            "modo_seleccion" => choice_datum(self.selection.mode),
            "activar_un_clic" => self.activates_on_click.datum(),
            "separadores" => self.has_separators.datum(),
            _ => self.selection.read(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "modo_seleccion" => self.selection.set_mode(value.choice()),
            "activar_un_clic" => self.activates_on_click = value.boolean(),
            "separadores" => self.has_separators = value.boolean(),
            _ => return self.selection.write(value, self.count),
        }
        Ok(())
    }
}

/// Una `Tabla`.
#[derive(Debug, Clone)]
#[allow(clippy::struct_excessive_bools, reason = "son sus propiedades")]
pub struct Table {
    /// Los títulos de sus columnas.
    pub columns: Vec<String>,
    /// Sus filas, con un dato por columna.
    rows: Vec<Vec<Datum>>,
    /// Las elegidas.
    pub selection: Selection,
    /// Si la persona puede cambiar el orden de las columnas.
    pub is_reorderable: bool,
    /// Si hay una línea entre sus filas.
    pub has_row_separators: bool,
    /// Si hay una línea entre sus columnas.
    pub has_column_separators: bool,
    /// Si basta un clic para activar una fila.
    pub activates_on_click: bool,
    /// Si arrastrando se eligen varias.
    pub selects_by_dragging: bool,
    /// En qué orden se ven las columnas.
    pub order: Vec<usize>,
}

impl Table {
    pub(super) fn new(columns: Vec<String>) -> Self {
        Self {
            order: (0..columns.len()).collect(),
            columns,
            rows: Vec::new(),
            selection: Selection::new(),
            is_reorderable: true,
            has_row_separators: false,
            has_column_separators: false,
            activates_on_click: false,
            selects_by_dragging: false,
        }
    }

    /// Sus filas.
    pub fn rows(&self) -> &[Vec<Datum>] {
        &self.rows
    }

    pub(in crate::gui) fn add_row(&mut self, row: &Datum) -> Written {
        let cells = row.items();

        if cells.len() != self.columns.len() {
            return Err(Problem::InvalidValue);
        }
        self.rows.push(cells.to_vec());
        Ok(())
    }

    pub(in crate::gui) fn remove_row(&mut self, index: &Datum) -> Written {
        match usize::try_from(index.integer()?) {
            Ok(index) if index < self.rows.len() => {
                self.rows.remove(index);
                self.selection.remove(index);
                Ok(())
            }
            _ => Err(Problem::InvalidArgument),
        }
    }

    pub(in crate::gui) fn clear(&mut self) {
        self.rows.clear();
        self.selection.set([]);
    }
}

impl Properties for Table {
    fn read(&self, property: &str) -> Datum {
        match property {
            "columnas" => self.columns.datum(),
            "datos" => Datum::Array(
                self.rows
                    .iter()
                    .map(|row| Datum::Array(row.clone()))
                    .collect(),
            ),
            "modo_seleccion" => choice_datum(self.selection.mode),
            "seleccion" => self.selection.read(),
            "reordenable" => self.is_reorderable.datum(),
            "separadores_filas" => self.has_row_separators.datum(),
            "separadores_columnas" => self.has_column_separators.datum(),
            "activar_un_clic" => self.activates_on_click.datum(),
            _ => self.selects_by_dragging.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "columnas" => {
                let columns = value.texts();

                if self.rows.iter().any(|row| row.len() != columns.len()) {
                    return Err(Problem::InvalidValue);
                }
                self.order = (0..columns.len()).collect();
                self.columns = columns;
            }
            "datos" => {
                let rows = value.items();

                if rows
                    .iter()
                    .any(|row| row.items().len() != self.columns.len())
                {
                    return Err(Problem::InvalidValue);
                }
                self.rows = rows.iter().map(|row| row.items().to_vec()).collect();

                // Sigue elegido lo que estaba y todavía existe.
                let kept: Vec<_> = self
                    .selection
                    .rows
                    .range(..self.rows.len())
                    .copied()
                    .collect();

                self.selection.set(kept);
            }
            "modo_seleccion" => self.selection.set_mode(value.choice()),
            "seleccion" => return self.selection.write(value, self.rows.len()),
            "reordenable" => self.is_reorderable = value.boolean(),
            "separadores_filas" => self.has_row_separators = value.boolean(),
            "separadores_columnas" => self.has_column_separators = value.boolean(),
            "activar_un_clic" => self.activates_on_click = value.boolean(),
            _ => self.selects_by_dragging = value.boolean(),
        }
        Ok(())
    }
}
