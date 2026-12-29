//! Los bytes de la memoria: qué hay en cada dirección, y si ya tiene valor.
//!
//! Van en segmentos, que se piden al sistema cuando los ocupa algún bloque y se le devuelven cuando no los ocupa ninguno.
//! Así la memoria crece sin copiar lo que había, y liberar un bloque grande se nota enseguida en lo que ocupa el
//! programa. Un elemento empieza en un múltiplo de lo que mide, y por eso nunca queda entre dos.
//!
//! Detrás de sus bytes, cada segmento tiene un bit por cada uno: si ahí empieza un elemento con valor.
//!
//! Aquí no se comprueba si una dirección es de un bloque: ya se hizo.

use catalogo::memory::Type;

use super::pointers::Link;

const SEGMENT_BITS: u32 = 20;
const SEGMENT: usize = 1 << SEGMENT_BITS;
const MASK: u32 = (1 << SEGMENT_BITS) - 1;

/// Los segmentos vacíos que se guardan, porque pedir otro cuesta tiempo.
const SPARE_LIMIT: usize = 4;

/// Lo que se copia de una vez.
const CHUNK: usize = 4096;

type Content = [u8; SEGMENT + SEGMENT / 8];

struct Segment {
    content: Box<Content>,
    /// Cuántos de sus bytes son de algún bloque.
    used: u32,
    /// Desde dónde no se ha usado nunca: ahí todo es cero y nada tiene valor. No se toca al reservarlo, y así un bloque
    /// enorme sólo ocupa lo que se escribe en él.
    unused: u32,
}

/// Lo que hay en una dirección que tiene valor.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Loaded {
    Number(f64),
    Boolean(bool),
    /// El código de un carácter.
    Character(u32),
    Pointer(Link),
}

pub(super) struct Bytes {
    /// Cada uno en su posición, o nada si no lo ocupa nadie.
    segments: Vec<Option<Segment>>,
    spare: Vec<Segment>,
}

impl Segment {
    /// Nada, si el equipo no tiene más memoria.
    fn new() -> Option<Self> {
        // Pedir ceros no los escribe, pero tampoco avisa si no caben: primero se comprueba.
        Vec::<u8>::new()
            .try_reserve_exact(size_of::<Content>())
            .ok()?;

        let content = vec![0; size_of::<Content>()].into_boxed_slice();

        Some(Self {
            content: content.try_into().expect("mide lo que un segmento"),
            used: 0,
            unused: 0,
        })
    }

    /// Una parte pasa a ser de un bloque. Todavía no tiene valor o, con `is_zeroed`, son ceros que sí lo tienen; lo que
    /// hubiera sigue ahí, pero no se puede leer. Empieza y mide un múltiplo de 16.
    fn occupy(&mut self, start: u32, end: u32, is_zeroed: bool) {
        let dirty = end.min(self.unused);

        self.used += end - start;
        if is_zeroed {
            if start < dirty {
                self.content[start as usize..dirty as usize].fill(0);
            }
            self.mark(start, end, 0xff);
        } else if start < dirty {
            self.mark(start, dirty, 0);
        }
        self.unused = self.unused.max(end);
    }

    /// Da valor, o se lo quita, a todos los bytes de una parte.
    fn mark(&mut self, start: u32, end: u32, bits: u8) {
        self.content[SEGMENT + start as usize / 8..SEGMENT + end as usize / 8].fill(bits);
    }
}

/// Dónde está, en un segmento, el bit que dice si una dirección tiene valor.
const fn bit_of(at: usize) -> (usize, u8) {
    (SEGMENT + at / 8, 1 << (at % 8))
}

impl Bytes {
    pub const fn new() -> Self {
        Self {
            segments: Vec::new(),
            spare: Vec::new(),
        }
    }

    /// Falso, si el equipo no tiene más memoria: entonces no queda ocupado nada.
    pub fn occupy(&mut self, address: u32, size: u32, is_zeroed: bool) -> bool {
        for (index, start, end) in pieces(address, size) {
            if self.segments.len() <= index {
                self.segments.resize_with(index + 1, || None);
            }
            if self.segments[index].is_none() {
                let Some(segment) = self.spare.pop().or_else(Segment::new) else {
                    let done = segment_start(index).max(address) - address;

                    self.vacate(address, done);
                    return false;
                };

                self.segments[index] = Some(segment);
            }
            self.segment_mut(index).occupy(start, end, is_zeroed);
        }
        true
    }

    pub fn vacate(&mut self, address: u32, size: u32) {
        for (index, start, end) in pieces(address, size) {
            let segment = self.segment_mut(index);

            segment.used -= end - start;
            if segment.used == 0 {
                let segment = self.segments[index].take();

                if self.spare.len() < SPARE_LIMIT {
                    self.spare.extend(segment);
                }
            }
        }
    }

    #[inline]
    fn segment(&self, index: usize) -> &Segment {
        self.segments[index]
            .as_ref()
            .expect("algún bloque ocupa ese segmento")
    }

    #[inline]
    fn segment_mut(&mut self, index: usize) -> &mut Segment {
        self.segments[index]
            .as_mut()
            .expect("algún bloque ocupa ese segmento")
    }

    /// El contenido de su segmento y dónde está en él.
    #[inline]
    fn find(&self, address: u32) -> (&Content, usize) {
        let segment = self.segment((address >> SEGMENT_BITS) as usize);

        (&segment.content, (address & MASK) as usize)
    }

    #[inline]
    fn find_mut(&mut self, address: u32) -> (&mut Content, usize) {
        let segment = self.segment_mut((address >> SEGMENT_BITS) as usize);

        (&mut segment.content, (address & MASK) as usize)
    }

    // ---- Qué tiene valor

    #[inline]
    pub fn has_value(&self, address: u32) -> bool {
        let (content, at) = self.find(address);
        let (byte, bit) = bit_of(at);

        content[byte] & bit != 0
    }

    pub fn set_value(&mut self, address: u32, has_value: bool) {
        let (content, at) = self.find_mut(address);
        let (byte, bit) = bit_of(at);

        if has_value {
            content[byte] |= bit;
        } else {
            content[byte] &= !bit;
        }
    }

    // ---- Valores

    /// Lo que hay en una dirección. Nada, si no tiene valor.
    #[inline]
    pub fn load(&self, kind: Type, address: u32) -> Option<Loaded> {
        let (content, at) = self.find(address);
        let (byte, bit) = bit_of(at);

        if content[byte] & bit == 0 {
            return None;
        }

        macro_rules! take {
            ($kind:ty) => {
                <$kind>::from_le_bytes(
                    content[at..at + size_of::<$kind>()]
                        .try_into()
                        .expect("mide lo que su tipo"),
                )
            };
        }

        Some(match kind {
            Type::Integer32 => Loaded::Number(f64::from(take!(i32))),
            Type::Real64 => Loaded::Number(take!(f64)),
            Type::Pointer => Loaded::Pointer(Link::from_bits(take!(u64))),
            Type::Boolean => Loaded::Boolean(content[at] != 0),
            Type::Character => Loaded::Character(take!(u32)),
            Type::Integer8 => Loaded::Number(f64::from(take!(i8))),
            Type::Integer16 => Loaded::Number(f64::from(take!(i16))),
            Type::Natural8 => Loaded::Number(f64::from(content[at])),
            Type::Natural16 => Loaded::Number(f64::from(take!(u16))),
            Type::Natural32 => Loaded::Number(f64::from(take!(u32))),
            Type::Real32 => Loaded::Number(f64::from(take!(f32))),
        })
    }

    /// Escribe unos bytes, que desde ahora son un valor.
    #[inline]
    fn put<const SIZE: usize>(&mut self, address: u32, bytes: [u8; SIZE]) {
        let (content, at) = self.find_mut(address);
        let (byte, bit) = bit_of(at);

        content[at..at + SIZE].copy_from_slice(&bytes);
        content[byte] |= bit;
    }

    /// Guarda un número si cabe en su tipo. Falso, si no: entonces no cambia nada.
    #[inline]
    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        clippy::float_cmp,
        reason = "si al convertirlo cambia, no cabe"
    )]
    pub fn store_number(&mut self, kind: Type, address: u32, number: f64) -> bool {
        macro_rules! whole {
            ($kind:ty) => {{
                let value = number as $kind;

                if f64::from(value) != number {
                    return false;
                }
                self.put(address, value.to_le_bytes());
            }};
        }

        match kind {
            Type::Integer32 => whole!(i32),
            Type::Real64 => self.put(address, number.to_le_bytes()),
            Type::Integer8 => whole!(i8),
            Type::Integer16 => whole!(i16),
            Type::Natural8 => whole!(u8),
            Type::Natural16 => whole!(u16),
            Type::Natural32 => whole!(u32),
            Type::Real32 => {
                let value = number as f32;

                // Uno que al redondearse deja de ser finito.
                if number.is_finite() && !value.is_finite() {
                    return false;
                }
                self.put(address, value.to_le_bytes());
            }
            Type::Boolean | Type::Character | Type::Pointer => return false,
        }
        true
    }

    pub fn store_boolean(&mut self, address: u32, value: bool) {
        self.put(address, [u8::from(value)]);
    }

    pub fn store_character(&mut self, address: u32, code: u32) {
        self.put(address, code.to_le_bytes());
    }

    pub fn store_link(&mut self, address: u32, link: Link) {
        self.put(address, link.to_bits().to_le_bytes());
    }

    /// El puntero que hay en una dirección, o NULO si no tiene valor.
    pub fn link(&self, address: u32) -> Link {
        match self.load(Type::Pointer, address) {
            Some(Loaded::Pointer(link)) => link,
            _ => Link::Null,
        }
    }

    // ---- Copias

    /// Copia unos bytes y qué tiene valor en ellos, aunque las dos partes se pisen. `unit` es cada cuántos bytes puede
    /// empezar un valor.
    pub fn copy(&mut self, target: u32, source: u32, size: u32, unit: u32) {
        // En este orden no se escribe donde falta por leer.
        let is_forward = target <= source;
        let mut done = 0;

        while done < size {
            let rest = size - done;
            // Lo que cabe sin cambiar de segmento, desde el principio o desde el final.
            let length = if is_forward {
                rest.min(MASK + 1 - ((target + done) & MASK))
                    .min(MASK + 1 - ((source + done) & MASK))
            } else {
                rest.min(((target + rest - 1) & MASK) + 1)
                    .min(((source + rest - 1) & MASK) + 1)
            };
            #[allow(clippy::cast_possible_truncation, reason = "es pequeño")]
            let length = length.min(CHUNK as u32);
            let offset = if is_forward { done } else { rest - length };

            self.copy_bytes(target + offset, source + offset, length);
            self.copy_marks(target + offset, source + offset, length, unit);
            done += length;
        }
    }

    /// Sólo los bytes de unas partes pequeñas que no cambian de segmento.
    pub fn copy_bytes(&mut self, target: u32, source: u32, size: u32) {
        let size = size as usize;
        let mut buffer = [0; CHUNK];
        let (content, at) = self.find(source);

        buffer[..size].copy_from_slice(&content[at..at + size]);

        let (content, at) = self.find_mut(target);

        content[at..at + size].copy_from_slice(&buffer[..size]);
    }

    /// Qué tiene valor en unas partes pequeñas que no cambian de segmento.
    fn copy_marks(&mut self, target: u32, source: u32, size: u32, unit: u32) {
        // Si todas van en bytes enteros, se copian de ocho en ocho: es lo normal, porque los bloques empiezan en un
        // múltiplo de 16.
        if (target | source | size).is_multiple_of(8) {
            let size = size as usize / 8;
            let mut buffer = [0; CHUNK / 8];
            let (content, at) = self.find(source);
            let start = SEGMENT + at / 8;

            buffer[..size].copy_from_slice(&content[start..start + size]);

            let (content, at) = self.find_mut(target);
            let start = SEGMENT + at / 8;

            content[start..start + size].copy_from_slice(&buffer[..size]);
            return;
        }

        let mut marks = [false; CHUNK];
        let positions = || (0..size).step_by(unit as usize);

        for offset in positions() {
            marks[offset as usize] = self.has_value(source + offset);
        }
        for offset in positions() {
            self.set_value(target + offset, marks[offset as usize]);
        }
    }
}

fn segment_start(index: usize) -> u32 {
    u32::try_from(index << SEGMENT_BITS).expect("está dentro del límite")
}

/// Una parte de la memoria, segmento a segmento: cuál es, y desde dónde hasta dónde de él.
fn pieces(address: u32, size: u32) -> impl Iterator<Item = (usize, u32, u32)> {
    let end = address + size;
    let mut start = address;

    std::iter::from_fn(move || {
        if start >= end {
            return None;
        }

        let index = (start >> SEGMENT_BITS) as usize;
        let first = segment_start(index);
        let stop = end.min(first + MASK + 1);
        let piece = (index, start - first, stop - first);

        start = stop;
        Some(piece)
    })
}

#[cfg(test)]
mod tests {
    use catalogo::memory::Type;

    use super::{Bytes, Loaded, SEGMENT};
    use crate::memory::pointers::Link;

    #[allow(clippy::cast_possible_truncation, reason = "es un millón")]
    const EDGE: u32 = SEGMENT as u32;

    #[test]
    fn each_type_keeps_its_values() {
        let mut bytes = Bytes::new();

        assert!(bytes.occupy(4096, 64, false));
        for (kind, fits, does_not) in [
            (Type::Integer8, vec![-128.0, 127.0, -0.0], vec![128.0, 0.5]),
            (Type::Integer16, vec![-32_768.0], vec![40_000.0]),
            (
                Type::Integer32,
                vec![2_147_483_647.0],
                vec![2_147_483_648.0, f64::NAN],
            ),
            (Type::Natural8, vec![0.0, 255.0], vec![-1.0]),
            (Type::Natural16, vec![65_535.0], vec![65_536.0]),
            (
                Type::Natural32,
                vec![4_294_967_295.0],
                vec![-1.0, f64::INFINITY],
            ),
            (Type::Real32, vec![0.5, f64::INFINITY], vec![1e39]),
            (Type::Real64, vec![0.1, f64::MAX], vec![]),
        ] {
            assert_eq!(bytes.load(kind, 4096), None);
            for number in fits {
                assert!(bytes.store_number(kind, 4096, number), "{kind:?} {number}");
                assert_eq!(bytes.load(kind, 4096), Some(Loaded::Number(number)));
            }
            for number in does_not {
                assert!(!bytes.store_number(kind, 4096, number), "{kind:?} {number}");
            }
            bytes.set_value(4096, false);
        }
        assert!(bytes.store_number(Type::Real32, 4096, 0.1));
        assert_eq!(
            bytes.load(Type::Real32, 4096),
            Some(Loaded::Number(0.100_000_001_490_116_12))
        );
        bytes.store_character(4100, 0x1f600);
        assert_eq!(
            bytes.load(Type::Character, 4100),
            Some(Loaded::Character(0x1f600))
        );
        assert!(!bytes.has_value(4101));
    }

    #[test]
    fn what_is_reserved_has_no_value_and_zeroed_memory_does() {
        let mut bytes = Bytes::new();

        assert!(bytes.occupy(EDGE - 32, 64, false));
        assert!(bytes.store_number(Type::Integer32, EDGE - 4, 7.0));
        assert!(bytes.store_number(Type::Integer32, EDGE, 8.0));
        bytes.vacate(EDGE - 32, 64);
        // Lo que había sigue ahí, pero no se puede leer.
        assert!(bytes.occupy(EDGE - 32, 64, false));
        assert_eq!(bytes.load(Type::Integer32, EDGE - 4), None);
        assert_eq!(bytes.load(Type::Integer32, EDGE), None);
        bytes.vacate(EDGE - 32, 64);
        assert!(bytes.occupy(EDGE - 32, 64, true));
        assert_eq!(bytes.load(Type::Integer32, EDGE), Some(Loaded::Number(0.0)));
        assert_eq!(
            bytes.load(Type::Pointer, EDGE + 8),
            Some(Loaded::Pointer(Link::Null))
        );
    }

    #[test]
    fn a_copy_moves_the_values_and_what_has_none() {
        let mut bytes = Bytes::new();
        let start = EDGE - 6000;
        let write = |bytes: &mut Bytes| {
            for index in 0..3000_u32 {
                let address = start + index * 4;

                bytes.set_value(address, false);
                if index % 3 != 0 {
                    assert!(bytes.store_number(Type::Integer32, address, f64::from(index)));
                }
            }
        };

        assert!(bytes.occupy(start, 24_000, false));
        // Hacia delante y hacia atrás, con las dos partes pisándose y cambiando de segmento.
        for (from, to) in [(0, 4), (0, 5000), (4, 0)] {
            write(&mut bytes);
            bytes.copy(start + to * 4, start + from * 4, 12_000 - 16, 4);
            for index in 0..3000 - 4 {
                let expected = (index + from) % 3 != 0;

                assert_eq!(
                    bytes.load(Type::Integer32, start + (index + to) * 4),
                    expected.then(|| Loaded::Number(f64::from(index + from))),
                    "{from} {to} {index}"
                );
            }
        }
    }
}
