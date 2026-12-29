//! Los arreglos del almacén.

use std::collections::BTreeMap;

use crate::value::Packed;

/// Hasta dónde se puede saltar sin que las posiciones intermedias ocupen memoria.
const MAXIMUM_GAP: usize = 1 << 16;

/// Un arreglo. Guardar más allá del final lo alarga, y las posiciones que quedan en medio no tienen valor.
#[derive(Debug)]
pub(crate) enum Array {
    Dense(Vec<Packed>),
    /// Casi todas sus posiciones están vacías: `A[4000000000] = 1` no puede reservar cuatro mil millones.
    Sparse {
        length: usize,
        items: BTreeMap<usize, Packed>,
    },
}

impl Array {
    pub fn len(&self) -> usize {
        match self {
            Self::Dense(items) => items.len(),
            Self::Sparse { length, .. } => *length,
        }
    }

    /// El valor de una posición. Más allá del final tampoco hay ninguno.
    pub fn get(&self, index: usize) -> Packed {
        match self {
            Self::Dense(items) => items.get(index).copied(),
            Self::Sparse { items, .. } => items.get(&index).copied(),
        }
        .unwrap_or(Packed::UNSET)
    }

    /// Guarda un valor. Devuelve cuánta memoria más ocupa el arreglo.
    pub fn set(&mut self, index: usize, value: Packed) -> usize {
        let before = self.size();

        match self {
            Self::Dense(items) if index < items.len() => items[index] = value,
            Self::Dense(items) if index - items.len() <= MAXIMUM_GAP.max(items.len()) => {
                items.resize(index, Packed::UNSET);
                items.push(value);
            }
            Self::Dense(items) => {
                let mut sparse: BTreeMap<_, _> = std::mem::take(items)
                    .into_iter()
                    .enumerate()
                    .filter(|(_, value)| *value != Packed::UNSET)
                    .collect();

                sparse.insert(index, value);
                *self = Self::Sparse {
                    length: index + 1,
                    items: sparse,
                };
            }
            Self::Sparse { length, items } => {
                items.insert(index, value);
                *length = (*length).max(index + 1);
                // Cuando ya hay bastantes, ocupa menos tenerlos todos seguidos.
                if *length <= items.len() * 8 {
                    let mut dense = vec![Packed::UNSET; *length];

                    for (&index, &value) in &*items {
                        dense[index] = value;
                    }
                    *self = Self::Dense(dense);
                }
            }
        }
        self.size().saturating_sub(before)
    }

    /// Todas sus posiciones, también las que no tienen valor.
    pub fn iter(&self) -> impl Iterator<Item = Packed> {
        (0..self.len()).map(|index| self.get(index))
    }

    /// Las que tienen valor, en cualquier orden.
    pub fn values(&self) -> impl Iterator<Item = Packed> {
        let (dense, sparse) = match self {
            Self::Dense(items) => (items.as_slice(), None),
            Self::Sparse { items, .. } => (&[][..], Some(items)),
        };

        dense
            .iter()
            .chain(sparse.into_iter().flat_map(BTreeMap::values))
            .copied()
    }

    /// Cuánta memoria ocupa, más o menos.
    pub fn size(&self) -> usize {
        match self {
            Self::Dense(items) => items.capacity() * size_of::<Packed>(),
            Self::Sparse { items, .. } => items.len() * 48,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Array;
    use crate::value::Packed;

    const ONE: Packed = Packed::number(1.0);

    #[test]
    fn storing_past_the_end_leaves_empty_positions() {
        let mut array = Array::Dense(Vec::new());

        array.set(2, ONE);
        assert_eq!(
            array.iter().collect::<Vec<_>>(),
            [Packed::UNSET, Packed::UNSET, ONE]
        );
        assert_eq!(array.get(9), Packed::UNSET);
    }

    #[test]
    fn a_far_position_does_not_take_memory() {
        let mut array = Array::Dense(vec![Packed::NULL]);

        array.set(4_294_967_294, Packed::number(7.0));
        assert_eq!(array.len(), 4_294_967_295);
        assert!(array.size() < 1000);
        assert_eq!(array.get(4_294_967_294), Packed::number(7.0));
        assert_eq!((array.get(0), array.get(1)), (Packed::NULL, Packed::UNSET));
        assert_eq!(array.values().count(), 2);
    }

    #[test]
    fn an_array_filled_from_the_end_becomes_dense() {
        let mut array = Array::Dense(Vec::new());

        for index in (0..200_000).rev() {
            array.set(index, ONE);
        }
        assert!(matches!(&array, Array::Dense(items) if items.len() == 200_000));
        assert!(array.iter().all(|value| value == ONE));
    }
}
