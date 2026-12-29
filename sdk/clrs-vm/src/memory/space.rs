//! El reparto de las direcciones: qué partes de la memoria están libres. No sabe qué se guarda en ellas.
//!
//! Todas las partes empiezan y miden un múltiplo de 16, como en un equipo de 64 bits. Dos huecos seguidos siempre son
//! uno solo.
//!
//! Los huecos van por dirección y en grupos. Así, aunque haya muchos, abrir o cerrar uno sólo mueve los de su grupo, y
//! buscar sitio se salta los grupos donde ninguno es bastante grande.

/// Lo que mide la parte más pequeña.
pub(super) const UNIT: u32 = 16;

/// Los bytes que nunca se superan. Es una protección: un ciclo que reserva sin fin ocuparía todo el equipo.
pub(super) const LIMIT: u32 = 1 << 30;

/// La dirección 0 es NULO, y los sistemas operativos tampoco dan las primeras.
const FIRST_ADDRESS: u32 = 4096;

const FIRST_CAPACITY: u32 = 65_536;

/// Cuántos huecos tiene un grupo.
const GROUP_LIMIT: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Hole {
    address: u32,
    size: u32,
}

impl Hole {
    const fn end(self) -> u32 {
        self.address + self.size
    }
}

/// Unos huecos seguidos. Sólo está vacío si no hay ningún hueco, y entonces es el único grupo.
struct Group {
    holes: Vec<Hole>,
    /// Ninguno mide más, y puede que todos midan menos.
    largest: u32,
}

impl Group {
    /// La posición del primero que empieza en esa dirección o después.
    fn position(&self, address: u32) -> usize {
        self.holes.partition_point(|hole| hole.address < address)
    }

    fn change(&mut self, index: usize, hole: Hole) {
        self.holes[index] = hole;
        self.largest = self.largest.max(hole.size);
    }
}

pub(super) struct Space {
    groups: Vec<Group>,
    /// Lo que mide la memoria.
    capacity: u32,
}

/// Lo que ocupa de verdad un bloque de esos bytes.
pub(super) const fn round_up(size: u32) -> u32 {
    size.next_multiple_of(UNIT)
}

impl Space {
    pub fn new() -> Self {
        let hole = Hole {
            address: FIRST_ADDRESS,
            size: FIRST_CAPACITY - FIRST_ADDRESS,
        };

        Self {
            groups: vec![Group {
                holes: vec![hole],
                largest: hole.size,
            }],
            capacity: FIRST_CAPACITY,
        }
    }

    /// Ocupa el primer hueco donde cabe algo. Nada, si no hay memoria.
    pub fn reserve(&mut self, size: u32, alignment: u32) -> Option<u32> {
        self.take_first_fit(size, alignment).or_else(|| {
            self.grow(size, alignment)
                .then(|| self.take_first_fit(size, alignment))
                .flatten()
        })
    }

    fn take_first_fit(&mut self, size: u32, alignment: u32) -> Option<u32> {
        for at in 0..self.groups.len() {
            if self.groups[at].largest < size {
                continue;
            }

            let found = self.groups[at]
                .holes
                .iter()
                .enumerate()
                .filter(|(_, hole)| hole.size >= size)
                .find_map(|(index, hole)| {
                    let address = align_up(hole.address, alignment);

                    (address + u64::from(size) <= u64::from(hole.end()))
                        .then(|| (index, low(address)))
                });

            if let Some((index, address)) = found {
                self.occupy(at, index, address, size);
                return Some(address);
            }

            let group = &mut self.groups[at];

            group.largest = group.holes.iter().map(|hole| hole.size).max().unwrap_or(0);
        }
        None
    }

    /// Ocupa una parte de un hueco. Lo que sobra a cada lado sigue libre.
    fn occupy(&mut self, at: usize, index: usize, address: u32, size: u32) {
        let hole = self.groups[at].holes[index];
        let before = Hole {
            address: hole.address,
            size: address - hole.address,
        };
        let after = Hole {
            address: address + size,
            size: hole.end() - (address + size),
        };

        match (before.size > 0, after.size > 0) {
            (true, has_after) => {
                self.groups[at].change(index, before);
                if has_after {
                    self.insert(at, index + 1, after);
                }
            }
            (false, true) => self.groups[at].change(index, after),
            (false, false) => self.remove(at, index),
        }
    }

    fn insert(&mut self, at: usize, index: usize, hole: Hole) {
        let group = &mut self.groups[at];

        if group.holes.len() < GROUP_LIMIT {
            group.holes.insert(index, hole);
            group.largest = group.largest.max(hole.size);
            return;
        }

        // La segunda mitad pasa a otro grupo.
        let half = group.holes.len() / 2;
        let rest = Group {
            holes: group.holes.split_off(half),
            largest: group.largest,
        };

        self.groups.insert(at + 1, rest);
        if index > half {
            self.insert(at + 1, index - half, hole);
        } else {
            self.insert(at, index, hole);
        }
    }

    fn remove(&mut self, at: usize, index: usize) {
        self.groups[at].holes.remove(index);
        if self.groups[at].holes.is_empty() && self.groups.len() > 1 {
            self.groups.remove(at);
        }
    }

    /// El grupo donde está, o estaría, el hueco que empieza en una dirección.
    fn group_of(&self, address: u32) -> usize {
        self.groups
            .partition_point(|group| {
                group
                    .holes
                    .first()
                    .is_some_and(|hole| hole.address <= address)
            })
            .saturating_sub(1)
    }

    /// Una parte vuelve a estar libre, y se une a los huecos de al lado.
    pub fn release(&mut self, address: u32, size: u32) {
        let at = self.group_of(address);
        let index = self.groups[at].position(address);
        let previous = index
            .checked_sub(1)
            .map(|index| self.groups[at].holes[index])
            .filter(|hole| hole.end() == address);
        // El hueco anterior siempre está en este grupo; el siguiente puede ser el primero de otro.
        let next = if index == self.groups[at].holes.len() {
            (at + 1, 0)
        } else {
            (at, index)
        };
        let following = self
            .groups
            .get(next.0)
            .and_then(|group| group.holes.get(next.1))
            .copied()
            .filter(|hole| hole.address == address + size);

        match (previous, following) {
            (Some(previous), following) => {
                self.groups[at].change(
                    index - 1,
                    Hole {
                        address: previous.address,
                        size: previous.size + size + following.map_or(0, |hole| hole.size),
                    },
                );
                if following.is_some() {
                    self.remove(next.0, next.1);
                }
            }
            (None, Some(following)) => self.groups[next.0].change(
                next.1,
                Hole {
                    address,
                    size: size + following.size,
                },
            ),
            (None, None) => self.insert(at, index, Hole { address, size }),
        }
    }

    /// Desde dónde está libre el final de la memoria.
    fn last_free(&self) -> u32 {
        self.groups
            .last()
            .and_then(|group| group.holes.last())
            .filter(|hole| hole.end() == self.capacity)
            .map_or(self.capacity, |hole| hole.address)
    }

    /// Hace crecer la memoria hasta que quepa algo después de lo último ocupado. Falso, si no se puede.
    fn grow(&mut self, size: u32, alignment: u32) -> bool {
        let needed = align_up(self.last_free(), alignment) + u64::from(size);

        if needed > u64::from(LIMIT) {
            return false;
        }

        let previous = self.capacity;

        self.capacity = low(needed).max(previous.saturating_mul(2)).min(LIMIT);
        self.release(previous, self.capacity - previous);
        true
    }

    /// Cambia el tamaño de una parte sin moverla. Falso, si lo que sigue está ocupado.
    pub fn resize(&mut self, address: u32, size: u32, next: u32) -> bool {
        let end = address + size;

        if next <= size {
            if next < size {
                self.release(address + next, size - next);
            }
            return true;
        }

        let extra = next - size;

        self.occupy_from(end, extra)
            || (self.last_free() == end && self.grow(extra, UNIT) && self.occupy_from(end, extra))
    }

    /// Ocupa justo desde una dirección, si ahí empieza un hueco donde cabe.
    fn occupy_from(&mut self, address: u32, size: u32) -> bool {
        let at = self.group_of(address);
        let index = self.groups[at].position(address);
        let fits = self.groups[at]
            .holes
            .get(index)
            .is_some_and(|hole| hole.address == address && hole.size >= size);

        if fits {
            self.occupy(at, index, address, size);
        }
        fits
    }
}

/// El primer múltiplo desde una dirección. Uno muy grande puede no caber en la memoria.
fn align_up(address: u32, alignment: u32) -> u64 {
    u64::from(address).next_multiple_of(u64::from(alignment))
}

/// Una dirección que ya se sabe que cabe.
fn low(address: u64) -> u32 {
    u32::try_from(address).expect("está dentro del límite")
}

#[cfg(test)]
mod tests {
    use super::{FIRST_ADDRESS, FIRST_CAPACITY, LIMIT, Space, UNIT};

    /// Los huecos, comprobando que estén en orden y que no haya dos seguidos.
    fn holes(space: &Space) -> Vec<(u32, u32)> {
        let holes: Vec<_> = space
            .groups
            .iter()
            .flat_map(|group| {
                assert!(group.holes.iter().all(|hole| hole.size <= group.largest));
                &group.holes
            })
            .map(|hole| (hole.address, hole.size))
            .collect();

        assert!(
            holes
                .windows(2)
                .all(|pair| pair[0].0 + pair[0].1 < pair[1].0)
        );
        holes
    }

    #[test]
    fn it_takes_the_first_hole_where_something_fits() {
        let mut space = Space::new();
        let [first, second, third] = [32, 16, 48].map(|size| space.reserve(size, UNIT).unwrap());

        assert_eq!(
            (first, second, third),
            (FIRST_ADDRESS, FIRST_ADDRESS + 32, FIRST_ADDRESS + 48)
        );
        space.release(first, 32);
        // No cabe en el hueco de 32, y en él sí cabe el siguiente.
        assert_eq!(space.reserve(48, UNIT), Some(third + 48));
        assert_eq!(space.reserve(16, UNIT), Some(first));
        assert_eq!(space.reserve(64, 256), Some(4352));
        space.release(second, 16);
        assert_eq!(holes(&space)[0], (first + 16, 32));
    }

    #[test]
    fn memory_grows_up_to_its_limit() {
        let mut space = Space::new();
        let large = space.reserve(LIMIT / 2, UNIT).unwrap();

        assert_eq!(large, FIRST_ADDRESS);
        assert_eq!(space.reserve(LIMIT / 2, UNIT), None);
        assert_eq!(
            space.reserve(LIMIT / 2 - FIRST_ADDRESS, UNIT),
            Some(LIMIT / 2 + FIRST_ADDRESS)
        );
        assert_eq!(space.reserve(16, UNIT), None);
        assert_eq!(space.reserve(16, 1 << 31), None);
        space.release(large, LIMIT / 2);
        assert_eq!(holes(&space), [(FIRST_ADDRESS, LIMIT / 2)]);
    }

    #[test]
    fn a_part_grows_in_place_only_if_there_is_room() {
        let mut space = Space::new();
        let first = space.reserve(16, UNIT).unwrap();
        let second = space.reserve(16, UNIT).unwrap();

        assert!(!space.resize(first, 16, 32));
        assert!(space.resize(second, 16, 64));
        assert!(space.resize(second, 64, 32));
        // El último puede crecer más allá de lo que mide la memoria.
        assert!(space.resize(second, 32, FIRST_CAPACITY * 4));
        space.release(first, 16);
        space.release(second, FIRST_CAPACITY * 4);
        assert_eq!(holes(&space).len(), 1);
    }

    #[test]
    fn it_does_the_same_as_a_simple_model_with_thousands_of_parts() {
        let mut space = Space::new();
        // Qué ocupa cada 16 bytes.
        let mut model = vec![false; 1 << 16];
        let mut parts: Vec<(u32, u32)> = Vec::new();
        let mut state = 5_u32;
        let mut random = |limit: u32| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 8) % limit
        };

        for step in 0..30_000 {
            // Primero se llena, y después se vacía en cualquier orden.
            let reserves = random(10) < if step < 15_000 { 7 } else { 3 };

            if reserves || parts.is_empty() {
                let units = 1 + random(4);
                let expected = (0..)
                    .find(|&start| (start..start + units).all(|at| !model[at as usize]))
                    .unwrap();
                let address = space.reserve(units * UNIT, UNIT).unwrap();

                assert_eq!(address, FIRST_ADDRESS + expected * UNIT);
                model[expected as usize..(expected + units) as usize].fill(true);
                parts.push((expected, units));
            } else {
                let (start, units) =
                    parts.swap_remove(random(u32::try_from(parts.len()).unwrap()) as usize);

                model[start as usize..(start + units) as usize].fill(false);
                space.release(FIRST_ADDRESS + start * UNIT, units * UNIT);
            }
        }
        holes(&space);
        for (start, units) in parts {
            space.release(FIRST_ADDRESS + start * UNIT, units * UNIT);
        }
        assert_eq!(holes(&space).len(), 1);
    }
}
