//! Los arreglos del almacén.

use std::collections::BTreeMap;
use std::ops::Range;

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

    /// Dónde está el primer valor que cumple algo. Las posiciones sin valor no se miran.
    pub fn find(&self, matches: impl Fn(Packed) -> bool) -> Option<usize> {
        self.entries()
            .find(|(_, value)| matches(*value))
            .map(|(index, _)| index)
    }

    /// Las posiciones que tienen valor, en orden.
    pub fn entries(&self) -> impl Iterator<Item = (usize, Packed)> {
        let (dense, sparse) = match self {
            Self::Dense(items) => (items.as_slice(), None),
            Self::Sparse { items, .. } => (&[][..], Some(items)),
        };

        dense
            .iter()
            .copied()
            .enumerate()
            .chain(
                sparse
                    .into_iter()
                    .flatten()
                    .map(|(&index, &value)| (index, value)),
            )
            .filter(|(_, value)| *value != Packed::UNSET)
    }

    /// Un arreglo de esa longitud, con unos valores al principio.
    pub fn with_length(values: Vec<Packed>, length: usize) -> Self {
        let mut array = Self::Dense(values);

        array.set_length(length);
        array
    }

    /// Lo alarga con posiciones sin valor.
    fn set_length(&mut self, length: usize) {
        let missing = length.saturating_sub(self.len());

        match self {
            Self::Dense(items) if missing <= MAXIMUM_GAP.max(items.len()) => {
                items.resize(items.len() + missing, Packed::UNSET);
            }
            Self::Dense(_) => {
                *self = Self::Sparse {
                    length,
                    items: self.entries().collect(),
                };
            }
            Self::Sparse { length: known, .. } => *known = length.max(*known),
        }
    }

    /// Una parte del arreglo, en otro.
    pub fn slice(&self, range: Range<usize>) -> Self {
        match self {
            Self::Dense(items) => Self::Dense(items[range].to_vec()),
            Self::Sparse { items, .. } => {
                let mut part = Self::Sparse {
                    length: 0,
                    items: items
                        .range(range.clone())
                        .map(|(index, value)| (index - range.start, *value))
                        .collect(),
                };

                part.set_length(range.len());
                part
            }
        }
    }

    /// Quita una posición, y las siguientes se corren.
    pub fn remove(&mut self, index: usize) {
        match self {
            Self::Dense(items) => {
                items.remove(index);
            }
            Self::Sparse { length, items } => {
                let rest = items.split_off(&index);

                *length -= 1;
                items.extend(
                    rest.into_iter()
                        .filter(|(place, _)| *place != index)
                        .map(|(place, value)| (place - 1, value)),
                );
            }
        }
    }

    /// Hace sitio en una posición, y las siguientes se corren.
    pub fn insert(&mut self, index: usize, value: Packed) {
        match self {
            Self::Dense(items) => items.insert(index, value),
            Self::Sparse { length, items } => {
                let rest = items.split_off(&index);

                *length += 1;
                items.insert(index, value);
                items.extend(rest.into_iter().map(|(place, value)| (place + 1, value)));
            }
        }
    }

    /// Le da la vuelta.
    pub fn reverse(&mut self) {
        match self {
            Self::Dense(items) => items.reverse(),
            Self::Sparse { length, items } => {
                let last = *length - 1;

                *items = std::mem::take(items)
                    .into_iter()
                    .map(|(index, value)| (last - index, value))
                    .collect();
            }
        }
    }

    /// Las que tienen valor, en orden.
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
    fn a_change_is_the_same_with_and_without_empty_positions() {
        let changes: [fn(&mut Array); 5] = [
            |array| array.insert(1, ONE),
            |array| array.remove(0),
            |array| array.remove(3),
            Array::reverse,
            |array| *array = array.slice(1..4),
        ];
        let filled = |values: &[(usize, f64)]| {
            values
                .iter()
                .map(|&(index, value)| (index, Packed::number(value)))
                .collect()
        };

        for change in changes {
            let mut sparse = Array::Sparse {
                length: 5,
                items: filled(&[(0, 5.0), (3, 7.0)]),
            };
            let mut dense = Array::Dense(sparse.iter().collect());

            change(&mut sparse);
            change(&mut dense);
            assert_eq!(
                sparse.iter().collect::<Vec<_>>(),
                dense.iter().collect::<Vec<_>>()
            );
            assert!(sparse.entries().eq(dense.entries()));
        }
    }

    #[test]
    fn a_part_of_a_huge_array_does_not_take_memory() {
        let mut array = Array::Dense(Vec::new());

        array.set(4_000_000_000, ONE);
        assert_eq!(array.slice(1..4_000_000_000).len(), 3_999_999_999);
        assert_eq!(array.slice(4_000_000_000..4_000_000_001).get(0), ONE);

        let sorted = Array::with_length(vec![ONE], array.len());

        assert_eq!((sorted.len(), sorted.get(0)), (4_000_000_001, ONE));
        assert!(sorted.size() < 1000);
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
