//! Un almacén de cosas de una clase, cada una con su número. Un sitio que queda libre se vuelve a usar.

/// Lo que ocupa en el almacén una cosa, aparte de su contenido.
pub(crate) const SLOT_SIZE: usize = 40;

pub(crate) struct Pool<T> {
    slots: Vec<Option<T>>,
    free: Vec<u32>,
    marks: Vec<bool>,
}

impl<T> Pool<T> {
    pub const fn new() -> Self {
        Self {
            slots: Vec::new(),
            free: Vec::new(),
            marks: Vec::new(),
        }
    }

    pub fn add(&mut self, item: T) -> u32 {
        if let Some(index) = self.free.pop() {
            self.slots[index as usize] = Some(item);
            return index;
        }

        self.slots.push(Some(item));
        u32::try_from(self.slots.len() - 1).expect("la memoria se acaba antes que los números")
    }

    #[inline]
    pub fn get(&self, index: u32) -> &T {
        self.slots[index as usize]
            .as_ref()
            .expect("lo que se usa sigue en el almacén")
    }

    #[inline]
    pub fn get_mut(&mut self, index: u32) -> &mut T {
        self.slots[index as usize]
            .as_mut()
            .expect("lo que se usa sigue en el almacén")
    }

    /// Marca una cosa. Dice si no lo estaba. Un registro que ya no se usa puede nombrar un sitio libre.
    pub fn mark(&mut self, index: u32) -> bool {
        let index = index as usize;

        self.slots[index].is_some() && !std::mem::replace(&mut self.marks[index], true)
    }

    /// Prepara las marcas de una limpieza.
    pub fn clear_marks(&mut self) {
        self.marks.clear();
        self.marks.resize(self.slots.len(), false);
    }

    /// Quita lo que no se marcó y devuelve cuánto ocupa lo que queda.
    pub fn sweep(&mut self, size: impl Fn(&T) -> usize) -> usize {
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

    #[cfg(test)]
    pub fn free_count(&self) -> usize {
        self.free.len()
    }

    #[cfg(test)]
    pub fn slot_count(&self) -> usize {
        self.slots.len()
    }
}
