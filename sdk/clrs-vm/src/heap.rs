//! El almacén: los textos, los arreglos, las cajas y las funciones que crea un programa.
//!
//! Cada cosa tiene un número, y se queda en el almacén hasta que ya nada la usa. Cada cierto tiempo la máquina marca lo que
//! alcanza desde sus registros y quita lo demás. Así también desaparece lo que se apunta entre sí, como los nodos de una
//! lista doble, que contando usos no se liberaría nunca.

use crate::array::Array;
use crate::text::{MAXIMUM_LENGTH, Text, Units};
use crate::value::{ArrayRef, CellRef, ClosureRef, Packed, TextRef, Value};

/// Cuánta memoria nueva hay que pedir, como poco, antes de buscar lo que ya no se usa.
const MINIMUM_COLLECTION: usize = 16 << 20;

/// Lo que ocupa en el almacén una cosa, aparte de su contenido.
const SLOT_SIZE: usize = 40;

/// Hasta esta longitud, dos textos se unen copiándolos.
const SHORT_TEXT: usize = 24;

/// Una función con las cajas de las variables que usa.
#[derive(Debug)]
pub(crate) struct Closure {
    pub function: u32,
    pub cells: Box<[CellRef]>,
}

pub(crate) struct Heap {
    texts: Pool<Text>,
    arrays: Pool<Array>,
    cells: Pool<Value>,
    closures: Pool<Closure>,
    /// Los textos de una sola letra, que aparecen al recorrer una cadena.
    letters: [Option<TextRef>; 256],
    /// Lo pedido desde la última limpieza y cuánto se admite antes de la siguiente.
    allocated: usize,
    limit: usize,
}

/// Las cosas de una clase. Un sitio que queda libre se vuelve a usar.
struct Pool<T> {
    slots: Vec<Option<T>>,
    free: Vec<u32>,
    marks: Vec<bool>,
}

/// Lo que falta por recorrer al marcar lo que se usa.
#[derive(Default)]
pub(crate) struct Pending(Vec<Value>);

impl<T> Pool<T> {
    const fn new() -> Self {
        Self {
            slots: Vec::new(),
            free: Vec::new(),
            marks: Vec::new(),
        }
    }

    fn add(&mut self, item: T) -> u32 {
        if let Some(index) = self.free.pop() {
            self.slots[index as usize] = Some(item);
            return index;
        }

        self.slots.push(Some(item));
        u32::try_from(self.slots.len() - 1).expect("la memoria se acaba antes que los números")
    }

    #[inline]
    fn get(&self, index: u32) -> &T {
        self.slots[index as usize]
            .as_ref()
            .expect("lo que se usa sigue en el almacén")
    }

    #[inline]
    fn get_mut(&mut self, index: u32) -> &mut T {
        self.slots[index as usize]
            .as_mut()
            .expect("lo que se usa sigue en el almacén")
    }

    /// Marca una cosa. Dice si no lo estaba. Un registro que ya no se usa puede nombrar un sitio libre.
    fn mark(&mut self, index: u32) -> bool {
        let index = index as usize;

        self.slots[index].is_some() && !std::mem::replace(&mut self.marks[index], true)
    }

    /// Prepara las marcas de una limpieza.
    fn clear_marks(&mut self) {
        self.marks.clear();
        self.marks.resize(self.slots.len(), false);
    }

    /// Quita lo que no se marcó y devuelve cuánto ocupa lo que queda.
    fn sweep(&mut self, size: impl Fn(&T) -> usize) -> usize {
        let mut used = 0;

        for (index, slot) in self.slots.iter_mut().enumerate() {
            if self.marks[index] {
                used += slot.as_ref().map_or(0, &size) + SLOT_SIZE;
            } else if slot.take().is_some() {
                self.free
                    .push(u32::try_from(index).expect("ya cabía en un número"));
            }
        }
        used
    }
}

impl Heap {
    pub const fn new() -> Self {
        Self {
            texts: Pool::new(),
            arrays: Pool::new(),
            cells: Pool::new(),
            closures: Pool::new(),
            letters: [None; 256],
            allocated: 0,
            limit: MINIMUM_COLLECTION,
        }
    }

    // ---- Textos

    pub fn add_text(&mut self, units: Units) -> TextRef {
        self.allocated += units.len() + SLOT_SIZE;
        TextRef(self.texts.add(Text::Flat(units)))
    }

    pub fn text_value(&mut self, text: &str) -> Value {
        Value::Text(self.add_text(Units::from(text)))
    }

    /// Un texto de una sola unidad.
    pub fn letter(&mut self, unit: u16) -> TextRef {
        let Ok(byte) = u8::try_from(unit) else {
            return self.add_text(Units::Wide([unit].into()));
        };

        if let Some(known) = self.letters[usize::from(byte)] {
            return known;
        }

        let text = self.add_text(Units::Narrow([byte].into()));

        self.letters[usize::from(byte)] = Some(text);
        text
    }

    /// Un texto de una sola unidad, si ya existe.
    pub fn known_letter(&self, unit: u16) -> Option<TextRef> {
        self.letters.get(usize::from(unit)).copied().flatten()
    }

    pub fn text_length(&self, text: TextRef) -> usize {
        self.texts.get(text.0).len()
    }

    /// Las unidades de un texto, juntándolas si todavía estaban repartidas.
    pub fn units(&mut self, text: TextRef) -> &Units {
        if matches!(self.texts.get(text.0), Text::Joined { .. }) {
            self.flatten(text);
        }
        self.flat_units(text)
    }

    /// Las de dos textos a la vez.
    pub fn both_units(&mut self, left: TextRef, right: TextRef) -> (&Units, &Units) {
        self.units(left);
        self.units(right);
        (self.flat_units(left), self.flat_units(right))
    }

    fn flat_units(&self, text: TextRef) -> &Units {
        match self.texts.get(text.0) {
            Text::Flat(units) => units,
            Text::Joined { .. } => unreachable!("el texto ya se juntó"),
        }
    }

    fn flatten(&mut self, text: TextRef) {
        let whole = self.texts.get(text.0);
        let (length, is_wide) = (whole.len(), whole.is_wide());
        let mut narrow = Vec::new();
        let mut wide = Vec::new();
        // De izquierda a derecha, sin recursión: puede haber miles de uniones seguidas.
        let mut pending = vec![text];

        if is_wide {
            wide.reserve_exact(length);
        } else {
            narrow.reserve_exact(length);
        }
        while let Some(next) = pending.pop() {
            match self.texts.get(next.0) {
                Text::Joined { left, right, .. } => pending.extend([*right, *left]),
                Text::Flat(units) if is_wide => wide.extend(units.iter()),
                Text::Flat(Units::Narrow(units)) => narrow.extend_from_slice(units),
                Text::Flat(Units::Wide(_)) => unreachable!("todas sus partes caben en un byte"),
            }
        }

        let units = if is_wide {
            Units::Wide(wide.into())
        } else {
            Units::Narrow(narrow.into())
        };

        self.allocated += length;
        *self.texts.get_mut(text.0) = Text::Flat(units);
    }

    /// Un texto seguido de otro. Nada, si es demasiado largo.
    pub fn join(&mut self, left: TextRef, right: TextRef) -> Option<TextRef> {
        let (first, second) = (self.texts.get(left.0), self.texts.get(right.0));
        let length = first.len() + second.len();

        if second.len() == 0 {
            return Some(left);
        }
        if first.len() == 0 {
            return Some(right);
        }
        if length > MAXIMUM_LENGTH {
            return None;
        }
        if length <= SHORT_TEXT
            && let (Text::Flat(first), Text::Flat(second)) = (first, second)
        {
            let units = match (first, second) {
                (Units::Narrow(first), Units::Narrow(second)) => {
                    Units::Narrow([&**first, &**second].concat().into())
                }
                _ => Units::Wide(first.iter().chain(second.iter()).collect()),
            };

            return Some(self.add_text(units));
        }

        let joined = Text::Joined {
            left,
            right,
            length,
            is_wide: first.is_wide() || second.is_wide(),
        };

        self.allocated += SLOT_SIZE;
        Some(TextRef(self.texts.add(joined)))
    }

    // ---- Arreglos

    pub fn add_array(&mut self, items: Vec<Packed>) -> ArrayRef {
        self.allocated += items.len() * size_of::<Packed>() + SLOT_SIZE;
        ArrayRef(self.arrays.add(Array::Dense(items)))
    }

    /// Un arreglo que ya está hecho.
    pub fn add_whole_array(&mut self, array: Array) -> ArrayRef {
        self.allocated += array.size() + SLOT_SIZE;
        ArrayRef(self.arrays.add(array))
    }

    /// Cambia un arreglo entero por otro.
    pub fn replace_array(&mut self, array: ArrayRef, with: Array) {
        self.allocated += with.size();
        *self.arrays.get_mut(array.0) = with;
    }

    pub fn insert_item(&mut self, array: ArrayRef, index: usize, value: Packed) {
        self.allocated += size_of::<Packed>();
        self.arrays.get_mut(array.0).insert(index, value);
    }

    #[inline]
    pub fn array(&self, array: ArrayRef) -> &Array {
        self.arrays.get(array.0)
    }

    #[inline]
    pub fn array_mut(&mut self, array: ArrayRef) -> &mut Array {
        self.arrays.get_mut(array.0)
    }

    pub fn set_item(&mut self, array: ArrayRef, index: usize, value: Packed) {
        self.allocated += self.arrays.get_mut(array.0).set(index, value);
    }

    pub fn extend_array(&mut self, array: ArrayRef, items: &[Packed]) {
        self.allocated += size_of_val(items);
        match self.arrays.get_mut(array.0) {
            Array::Dense(known) => known.extend_from_slice(items),
            sparse @ Array::Sparse { .. } => {
                for item in items {
                    sparse.set(sparse.len(), *item);
                }
            }
        }
    }

    // ---- Cajas y funciones

    pub fn add_cell(&mut self, value: Value) -> CellRef {
        self.allocated += SLOT_SIZE;
        CellRef(self.cells.add(value))
    }

    pub fn cell(&self, cell: CellRef) -> Value {
        *self.cells.get(cell.0)
    }

    pub fn set_cell(&mut self, cell: CellRef, value: Value) {
        *self.cells.get_mut(cell.0) = value;
    }

    pub fn add_closure(&mut self, function: u32, cells: Box<[CellRef]>) -> ClosureRef {
        self.allocated += cells.len() * size_of::<CellRef>() + SLOT_SIZE;
        ClosureRef(self.closures.add(Closure { function, cells }))
    }

    pub fn closure(&self, closure: ClosureRef) -> &Closure {
        self.closures.get(closure.0)
    }

    // ---- Limpieza

    /// Si conviene buscar lo que ya no se usa.
    #[inline]
    pub const fn is_full(&self) -> bool {
        self.allocated >= self.limit
    }

    /// Empieza una limpieza. Después se marca con [`mark`](Self::mark) todo lo que alcanza la máquina, y se acaba con
    /// [`finish_collection`](Self::finish_collection).
    pub fn start_collection(&mut self) -> Pending {
        self.texts.clear_marks();
        self.arrays.clear_marks();
        self.cells.clear_marks();
        self.closures.clear_marks();

        let mut pending = Pending::default();

        for letter in self.letters.into_iter().flatten() {
            self.mark(Value::Text(letter), &mut pending);
        }
        pending
    }

    /// Marca un valor como usado.
    pub fn mark(&mut self, value: Value, pending: &mut Pending) {
        let is_new = match value {
            Value::Text(text) => self.texts.mark(text.0),
            Value::Array(array) => self.arrays.mark(array.0),
            Value::Closure(closure) => self.closures.mark(closure.0),
            Value::Cell(cell) => self.cells.mark(cell.0),
            Value::Unset
            | Value::Null
            | Value::Boolean(_)
            | Value::Number(_)
            | Value::Function(_)
            | Value::Library(_) => false,
        };

        if is_new {
            pending.0.push(value);
        }
    }

    /// Marca lo que se alcanza desde lo ya marcado y quita el resto. Devuelve cuánta memoria queda en uso.
    pub fn finish_collection(&mut self, mut pending: Pending) -> usize {
        while let Some(value) = pending.0.pop() {
            match value {
                Value::Text(text) => {
                    if let Text::Joined { left, right, .. } = *self.texts.get(text.0) {
                        self.mark(Value::Text(left), &mut pending);
                        self.mark(Value::Text(right), &mut pending);
                    }
                }
                Value::Array(array) => {
                    let items: Vec<_> = self
                        .array(array)
                        .values()
                        .map(Packed::value)
                        .filter(|item| item.is_stored())
                        .collect();

                    for item in items {
                        self.mark(item, &mut pending);
                    }
                }
                Value::Cell(cell) => self.mark(self.cell(cell), &mut pending),
                Value::Closure(closure) => {
                    for cell in self.closure(closure).cells.clone() {
                        self.mark(Value::Cell(cell), &mut pending);
                    }
                }
                _ => {}
            }
        }

        let used = self.texts.sweep(Text::size)
            + self.arrays.sweep(Array::size)
            + self.cells.sweep(|_| 0)
            + self
                .closures
                .sweep(|closure| closure.cells.len() * size_of::<CellRef>());

        // Con mucho en uso se limpia menos a menudo: cada limpieza lo recorre entero.
        self.allocated = 0;
        self.limit = used.max(MINIMUM_COLLECTION);
        used
    }
}

#[cfg(test)]
mod tests {
    use super::Heap;
    use crate::text::{MAXIMUM_LENGTH, Units};
    use crate::value::Value;

    fn shown(heap: &mut Heap, value: Value) -> String {
        let Value::Text(text) = value else {
            panic!("es un texto")
        };
        let mut result = String::new();

        heap.units(text).push_to(&mut result);
        result
    }

    fn collect(heap: &mut Heap, roots: &[Value]) -> usize {
        let mut pending = heap.start_collection();

        for &root in roots {
            heap.mark(root, &mut pending);
        }
        heap.finish_collection(pending)
    }

    #[test]
    fn joining_many_texts_keeps_their_order() {
        let mut heap = Heap::new();
        let mut text = heap.add_text(Units::from(""));
        let mut expected = String::new();

        for index in 0..20_000 {
            let part = format!("{index}{}", if index % 700 == 0 { "€" } else { "ñ" });
            let next = heap.add_text(Units::from(part.as_str()));

            text = heap.join(text, next).unwrap();
            expected += &part;
        }
        assert_eq!(shown(&mut heap, Value::Text(text)), expected);
    }

    #[test]
    fn a_text_has_a_maximum_length() {
        let mut heap = Heap::new();
        let mut text = heap.add_text(Units::from("a"));

        while let Some(next) = heap.join(text, text) {
            text = next;
        }
        assert!(heap.text_length(text) * 2 > MAXIMUM_LENGTH);
    }

    #[test]
    fn only_what_is_used_stays() {
        let mut heap = Heap::new();
        let kept = heap.text_value("se queda");
        let array = Value::Array(heap.add_array(vec![kept.into()]));
        let Value::Array(own) = array else {
            unreachable!()
        };

        // Un arreglo que se contiene a sí mismo también se puede quitar.
        heap.set_item(own, 1, array.into());
        heap.text_value("se va");

        let used = collect(&mut heap, &[array]);

        assert_eq!(heap.texts.free.len(), 1);
        assert_eq!(shown(&mut heap, kept), "se queda");
        assert!(collect(&mut heap, &[]) < used);
        assert_eq!((heap.texts.free.len(), heap.arrays.free.len()), (2, 1));
        // El sitio libre se vuelve a usar.
        heap.text_value("otro");
        assert_eq!(heap.texts.slots.len(), 2);
    }

    #[test]
    fn a_closure_keeps_its_variables() {
        let mut heap = Heap::new();
        let text = heap.text_value("capturado");
        let cell = heap.add_cell(text);
        let closure = Value::Closure(heap.add_closure(3, [cell].into()));

        collect(&mut heap, &[closure]);
        assert_eq!(heap.cell(cell), text);
        assert_eq!(shown(&mut heap, text), "capturado");
    }
}
