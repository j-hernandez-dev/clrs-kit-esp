//! Lo que hacen las operaciones y las posiciones cuando no es lo corriente, que ya está en el ciclo principal.

use bytecode::TextId;
use catalogo::values::{explain_index_kind, explain_not_indexable, explain_number_index, is_index};

use super::memory::row_name;
use super::{DAMAGED, Machine, whole};
use crate::array::Array;
use crate::convert::{TOO_LONG, to_number};
use crate::memory::{Memory, Name, Pointer};
use crate::value::{Packed, Value};

impl Machine<'_> {
    // ---- Sumar, restar y avanzar

    /// `a + b`: suma números o une textos.
    #[inline(never)]
    pub(super) fn add(&mut self, left: Value, right: Value) -> Result<Value, String> {
        let is_scalar = |value| {
            matches!(
                value,
                Value::Number(_) | Value::Boolean(_) | Value::Null | Value::Unset
            )
        };

        if is_scalar(left) && is_scalar(right) {
            let left = to_number(&mut self.heap, left)?;

            return Ok(Value::Number(left + to_number(&mut self.heap, right)?));
        }

        // `p + 1` avanza un puntero; unido a una cadena, cuenta el texto de su dirección.
        match (self.heap.memory.view(left), self.heap.memory.view(right)) {
            (Some(_), Some(_)) => {
                return Err("Dos punteros no se pueden sumar. \
                     Restarlos da los elementos que hay entre ellos."
                    .to_owned());
            }
            (Some(pointer), None) if !matches!(right, Value::Text(_)) => {
                return self.advance_by(&pointer, right.into());
            }
            (None, Some(pointer)) if !matches!(left, Value::Text(_)) => {
                return self.advance_by(&pointer, left.into());
            }
            _ => {}
        }

        let [left, right] = [left, right].map(|value| match value {
            Value::Text(text) => text,
            value => {
                let text = self.show(value);

                self.heap.add_text(text.as_str().into())
            }
        });

        self.heap
            .join(left, right)
            .map(Value::Text)
            .ok_or_else(|| TOO_LONG.to_owned())
    }

    /// `a - b`: resta números, mide lo que hay entre dos punteros o retrocede uno.
    #[inline(never)]
    pub(super) fn subtract(&mut self, left: Packed, right: Packed) -> Result<Value, String> {
        let (first, second) = (left.value(), right.value());

        match (self.heap.memory.view(first), self.heap.memory.view(second)) {
            (Some(left), Some(right)) => {
                self.heap.memory.distance(&left, &right).map(Value::Number)
            }
            (Some(pointer), None) => {
                let count = right
                    .as_number()
                    .map_or(right, |count| Packed::number(-count));

                self.advance_by(&pointer, count)
            }
            _ => {
                let left = to_number(&mut self.heap, first)?;

                Ok(Value::Number(left - to_number(&mut self.heap, second)?))
            }
        }
    }

    /// Avanza un puntero unos elementos.
    pub(super) fn advance_by(&mut self, pointer: &Pointer, count: Packed) -> Result<Value, String> {
        let count = count
            .as_number()
            .ok_or_else(|| count.value().kind().describe().to_owned());
        let moved = self
            .heap
            .memory
            .advance(pointer, count, Name::Unknown, false)?;

        Ok(self.heap.memory.pointer_value(moved))
    }

    /// Lo mismo en un ciclo, que siempre da un paso más allá de su límite.
    pub(super) fn advance(
        &mut self,
        pointer: &Pointer,
        step: Packed,
        is_back: bool,
    ) -> Result<Value, String> {
        let count = step
            .as_number()
            .map(|step| if is_back { -step } else { step })
            .ok_or_else(|| step.value().kind().describe().to_owned());
        let moved = self
            .heap
            .memory
            .advance(pointer, count, Name::Unknown, true)?;

        Ok(self.heap.memory.pointer_value(moved))
    }

    // ---- Posiciones

    /// Si algo es de la memoria. En un programa que la usa, NULO suele ser una reserva que no se hizo.
    pub(super) fn is_memory(&self, value: Value) -> bool {
        match value {
            Value::Pointer(_) | Value::Tracked(_) => true,
            Value::Null | Value::Unset => self.program.uses_memory,
            _ => false,
        }
    }

    pub(super) fn explain_null(name: Name<'_>) -> String {
        Memory::explain_null(name)
    }

    /// `nombre[índice]`. `name` es cómo se nombra lo que tiene las posiciones, si hay que explicar un error.
    #[inline(never)]
    pub(super) fn read_item(
        &mut self,
        array: Value,
        index: Value,
        name: Name<'_>,
    ) -> Result<Value, String> {
        if self.is_memory(array) {
            return self.heap.read_element(array, index.into(), name, None);
        }
        match (array, index) {
            (Value::Array(items), Value::Number(number)) if is_index(number) => {
                Ok(self.heap.array(items).get(whole(number)).or_null().value())
            }
            (Value::Text(text), Value::Number(number)) if is_index(number) => {
                let unit = self.heap.units(text).at(whole(number));

                Ok(unit.map_or(Value::Null, |unit| Value::Text(self.heap.letter(unit))))
            }
            (Value::Array(_) | Value::Text(_), _) => {
                Err(self.explain_index(&name.to_string(), index))
            }
            _ => Err(explain_not_indexable(
                &name.to_string(),
                &[array.kind()],
                false,
            )),
        }
    }

    /// `nombre[índice] = valor`: sólo cambia un arreglo que ya existe.
    #[inline(never)]
    pub(super) fn write_item(
        &mut self,
        array: Value,
        index: Value,
        value: Packed,
        name: Name<'_>,
    ) -> Result<(), String> {
        if self.is_memory(array) {
            return self
                .heap
                .write_element(array, index.into(), value, name, None);
        }
        if value.is_pointer() {
            self.heap.memory.require_element(value.value())?;
        }
        match (array, index) {
            (Value::Array(items), Value::Number(number)) if is_index(number) => {
                self.heap.set_item(items, whole(number), value);
                Ok(())
            }
            (Value::Array(_), _) => Err(self.explain_index(&name.to_string(), index)),
            _ => Err(explain_not_indexable(
                &name.to_string(),
                &[array.kind()],
                true,
            )),
        }
    }

    pub(super) fn read_cell(
        &mut self,
        array: Packed,
        indexes: &[Packed],
        name: TextId,
    ) -> Result<Packed, String> {
        let name = self.name(name);

        self.read_cell_of(array, indexes, name)
    }

    /// Lo mismo, con el nombre ya escrito.
    pub(super) fn read_cell_of(
        &mut self,
        array: Packed,
        indexes: &[Packed],
        name: &str,
    ) -> Result<Packed, String> {
        let mut value = array;

        for (depth, &index) in indexes.iter().enumerate() {
            value = if let (Some(items), Some(number)) = (value.as_array(), index.as_number())
                && let Array::Dense(items) = self.heap.array(items)
                && let Some(&item) = items.get(whole(number))
            {
                item.or_null()
            } else {
                self.read_item(
                    value.value(),
                    index.value(),
                    row_name(name, &indexes[..depth]),
                )?
                .into()
            };
        }
        Ok(value)
    }

    /// Cada fila debe ser ya un arreglo: tampoco se crea sola.
    pub(super) fn write_cell(
        &mut self,
        array: Packed,
        indexes: &[Packed],
        value: Packed,
        name: TextId,
    ) -> Result<(), String> {
        let name = self.name(name);

        if self.program.uses_memory {
            let (array, index, name) = self.read_row(array, indexes, name)?;

            return self.write_item(array, index.value(), value, name);
        }

        let (last, path) = indexes.split_last().ok_or(DAMAGED)?;
        let mut row = array;

        for (depth, &index) in path.iter().enumerate() {
            row = match (row.as_array(), index.as_number()) {
                (Some(items), Some(number)) if is_index(number) => {
                    self.heap.array(items).get(whole(number))
                }
                _ => {
                    self.write_item(
                        row.value(),
                        index.value(),
                        Packed::NULL,
                        row_name(name, &indexes[..depth]),
                    )?;
                    unreachable!("guardar ahí siempre falla")
                }
            };
        }
        self.write_item(row.value(), last.value(), value, row_name(name, path))
    }

    pub(super) fn explain_index(&mut self, label: &str, index: Value) -> String {
        match index {
            Value::Number(number) => explain_number_index(label, number),
            Value::Text(text) => {
                let mut content = String::new();

                self.heap.units(text).push_to(&mut content);
                explain_index_kind(label, index.kind(), Some(&content))
            }
            _ => explain_index_kind(label, index.kind(), None),
        }
    }
}
