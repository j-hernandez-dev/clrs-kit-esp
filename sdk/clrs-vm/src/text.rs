//! Los textos del almacén.
//!
//! Una posición de una cadena es una unidad de UTF-16, como en la 3.0.0: `ñ` ocupa una y `😀`, dos. Un texto en que todas
//! caben en un byte se guarda así, y los demás, con dos. Unir dos textos no los copia: el resultado los recuerda, y se
//! copian una sola vez cuando hace falta leerlo. Así, añadir letras a una cadena en un ciclo no cuesta más cada vez.

use std::cmp::Ordering;
use std::ops::Range;

use crate::value::TextRef;

/// La mayor longitud de un texto. Es la de la 3.0.0.
pub(crate) const MAXIMUM_LENGTH: usize = 536_870_888;

#[derive(Debug)]
pub(crate) enum Text {
    Flat(Units),
    /// Dos textos seguidos que todavía no se han copiado.
    Joined {
        left: TextRef,
        right: TextRef,
        length: usize,
        is_wide: bool,
    },
}

/// Las unidades de un texto.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Units {
    Narrow(Box<[u8]>),
    Wide(Box<[u16]>),
}

impl Text {
    pub fn len(&self) -> usize {
        match self {
            Self::Flat(units) => units.len(),
            Self::Joined { length, .. } => *length,
        }
    }

    pub fn is_wide(&self) -> bool {
        match self {
            Self::Flat(units) => matches!(units, Units::Wide(_)),
            Self::Joined { is_wide, .. } => *is_wide,
        }
    }

    /// Cuánta memoria ocupa.
    pub fn size(&self) -> usize {
        match self {
            Self::Flat(Units::Narrow(units)) => units.len(),
            Self::Flat(Units::Wide(units)) => units.len() * 2,
            Self::Joined { .. } => 0,
        }
    }
}

impl Units {
    pub fn len(&self) -> usize {
        match self {
            Self::Narrow(units) => units.len(),
            Self::Wide(units) => units.len(),
        }
    }

    /// La unidad de una posición.
    pub fn at(&self, index: usize) -> Option<u16> {
        match self {
            Self::Narrow(units) => units.get(index).copied().map(u16::from),
            Self::Wide(units) => units.get(index).copied(),
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = u16> {
        let (narrow, wide): (&[u8], &[u16]) = match self {
            Self::Narrow(units) => (units, &[]),
            Self::Wide(units) => (&[], units),
        };

        narrow
            .iter()
            .copied()
            .map(u16::from)
            .chain(wide.iter().copied())
    }

    /// Orden alfabético por sus unidades.
    pub fn compare(&self, other: &Self) -> Ordering {
        match (self, other) {
            (Self::Narrow(left), Self::Narrow(right)) => left.cmp(right),
            _ => self.iter().cmp(other.iter()),
        }
    }

    pub fn is_same(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Narrow(left), Self::Narrow(right)) => left == right,
            (Self::Wide(left), Self::Wide(right)) => left == right,
            _ => self.len() == other.len() && self.iter().eq(other.iter()),
        }
    }

    /// Un texto con un solo carácter, por su código.
    pub fn from_code(code: u32) -> Self {
        let mut text = TextBuilder::default();

        match char::from_u32(code) {
            Some(character) => {
                let mut units = [0; 2];

                text.push_wide(character.encode_utf16(&mut units));
            }
            // La mitad de un emoji también se puede guardar.
            None => text.push(u16::try_from(code).unwrap_or_default()),
        }
        text.finish()
    }

    /// Los códigos de sus caracteres.
    pub fn codes(&self) -> impl Iterator<Item = u32> {
        char::decode_utf16(self.iter()).map(|character| {
            character.map_or_else(|half| u32::from(half.unpaired_surrogate()), u32::from)
        })
    }

    /// Una parte del texto. Si todas sus unidades caben en un byte, se guarda así.
    pub fn slice(&self, range: Range<usize>) -> Self {
        match self {
            Self::Narrow(units) => Self::Narrow(units[range].into()),
            Self::Wide(units) => {
                let mut part = TextBuilder::default();

                part.push_wide(&units[range]);
                part.finish()
            }
        }
    }

    /// Si un texto está justo en esa posición.
    pub fn has_at(&self, part: &Self, start: usize) -> bool {
        fn is_at<T: Copy + Into<u16>, U: Copy + Into<u16>>(
            whole: &[T],
            part: &[U],
            start: usize,
        ) -> bool {
            whole
                .get(start..start + part.len())
                .is_some_and(|found| same(found, part))
        }

        match (self, part) {
            (Self::Narrow(whole), Self::Narrow(part)) => is_at(whole, part, start),
            (Self::Narrow(whole), Self::Wide(part)) => is_at(whole, part, start),
            (Self::Wide(whole), Self::Narrow(part)) => is_at(whole, part, start),
            (Self::Wide(whole), Self::Wide(part)) => is_at(whole, part, start),
        }
    }

    /// Dónde está un texto dentro de éste, desde una posición.
    pub fn find(&self, part: &Self, start: usize) -> Option<usize> {
        fn search<T: Copy + Into<u16>, U: Copy + Into<u16>>(
            whole: &[T],
            part: &[U],
            start: usize,
        ) -> Option<usize> {
            let Some(&first) = part.first() else {
                return (start <= whole.len()).then_some(start);
            };
            let first = first.into();
            let last = whole.len().checked_sub(part.len())?;

            (start..=last).find(|&place| {
                whole[place].into() == first && same(&whole[place..place + part.len()], part)
            })
        }

        match (self, part) {
            (Self::Narrow(whole), Self::Narrow(part)) => {
                // Así el tiempo nunca es el producto de las dos longitudes.
                if let (Ok(ascii), Ok(part)) =
                    (std::str::from_utf8(whole), std::str::from_utf8(part))
                    && ascii.is_ascii()
                {
                    return ascii.get(start..)?.find(part).map(|place| start + place);
                }
                search(whole, part, start)
            }
            (Self::Narrow(whole), Self::Wide(part)) => search(whole, part, start),
            (Self::Wide(whole), Self::Narrow(part)) => search(whole, part, start),
            (Self::Wide(whole), Self::Wide(part)) => search(whole, part, start),
        }
    }

    /// El texto para la consola. La mitad de un emoji no se puede escribir: sale como `�`.
    pub fn push_to(&self, text: &mut String) {
        match self {
            Self::Narrow(units) => match std::str::from_utf8(units) {
                Ok(ascii) if ascii.is_ascii() => text.push_str(ascii),
                _ => text.extend(units.iter().copied().map(char::from)),
            },
            Self::Wide(units) => text.extend(
                char::decode_utf16(units.iter().copied())
                    .map(|unit| unit.unwrap_or(char::REPLACEMENT_CHARACTER)),
            ),
        }
    }
}

fn same<T: Copy + Into<u16>, U: Copy + Into<u16>>(left: &[T], right: &[U]) -> bool {
    left.iter()
        .zip(right)
        .all(|(&left, &right)| left.into() == right.into())
}

/// Un texto que se va escribiendo. Sólo usa dos bytes por unidad desde que hace falta.
#[derive(Default)]
pub(crate) struct TextBuilder {
    narrow: Vec<u8>,
    /// Todo el texto, si alguna unidad no cabe en un byte.
    wide: Vec<u16>,
}

impl TextBuilder {
    pub fn len(&self) -> usize {
        self.narrow.len().max(self.wide.len())
    }

    /// Empieza a usar dos bytes por unidad.
    fn widen(&mut self) -> &mut Vec<u16> {
        self.wide.extend(self.narrow.drain(..).map(u16::from));
        &mut self.wide
    }

    fn push_narrow(&mut self, units: &[u8]) {
        if self.wide.is_empty() {
            self.narrow.extend_from_slice(units);
        } else {
            self.wide.extend(units.iter().copied().map(u16::from));
        }
    }

    fn push_wide(&mut self, units: &[u16]) {
        if self.wide.is_empty() && units.iter().all(|&unit| unit <= 0xff) {
            self.narrow
                .extend(units.iter().map(|unit| unit.to_le_bytes()[0]));
        } else {
            self.widen().extend_from_slice(units);
        }
    }

    pub fn push(&mut self, unit: u16) {
        self.push_wide(&[unit]);
    }

    pub fn push_str(&mut self, text: &str) {
        if text.is_ascii() {
            self.push_narrow(text.as_bytes());
        } else {
            self.push_wide(&text.encode_utf16().collect::<Vec<_>>());
        }
    }

    pub fn push_units(&mut self, units: &Units, range: Range<usize>) {
        match units {
            Units::Narrow(units) => self.push_narrow(&units[range]),
            Units::Wide(units) => self.push_wide(&units[range]),
        }
    }

    pub fn finish(self) -> Units {
        if self.wide.is_empty() {
            Units::Narrow(self.narrow.into())
        } else {
            Units::Wide(self.wide.into())
        }
    }
}

impl From<&str> for Units {
    fn from(text: &str) -> Self {
        if text.is_ascii() {
            return Self::Narrow(text.as_bytes().into());
        }

        text.chars()
            .map(|character| u8::try_from(u32::from(character)).ok())
            .collect::<Option<Box<[u8]>>>()
            .map_or_else(|| Self::Wide(text.encode_utf16().collect()), Self::Narrow)
    }
}

#[cfg(test)]
mod tests {
    use std::cmp::Ordering;

    use super::{TextBuilder, Units};

    fn shown(text: &str) -> String {
        let mut result = String::new();

        Units::from(text).push_to(&mut result);
        result
    }

    #[test]
    fn a_text_is_the_same_after_storing_it() {
        for text in ["", "hola", "ñandú", "→ 😀 €", "\u{ff}\u{100}"] {
            assert_eq!(shown(text), text);
            assert_eq!(Units::from(text).len(), text.encode_utf16().count());
        }
        assert!(matches!(Units::from("ñandú"), Units::Narrow(_)));
        for code in [0x41, 0xf1, 0x20ac, 0x1f600, 0xd83d] {
            assert_eq!(Units::from_code(code).codes().collect::<Vec<_>>(), [code]);
        }
    }

    #[test]
    fn texts_are_compared_by_their_units() {
        let compare = |left: &str, right: &str| Units::from(left).compare(&Units::from(right));

        assert_eq!(compare("a", "b"), Ordering::Less);
        assert_eq!(compare("10", "9"), Ordering::Less);
        assert_eq!(compare("ñ", "€"), Ordering::Less);
        // Un emoji empieza por una unidad menor que la de este signo.
        assert_eq!(compare("😀", "\u{ffff}"), Ordering::Less);
        assert!(Units::from("ñ").is_same(&Units::Wide([0xf1].into())));
    }

    #[test]
    fn a_text_is_found_wherever_it_is() {
        for (whole, part, places) in [
            ("banana", "ana", vec![1, 3]),
            ("banana", "x", vec![]),
            ("ñandú ñu", "ñ", vec![0, 6]),
            ("a€b€", "€", vec![1, 3]),
            ("a€bñ", "bñ", vec![2]),
            ("corto", "bastante largo", vec![]),
            ("ab", "€", vec![]),
        ] {
            let (whole, part) = (Units::from(whole), Units::from(part));
            let mut found = Vec::new();

            while let Some(place) = whole.find(&part, found.last().map_or(0, |last| last + 1)) {
                assert!(whole.has_at(&part, place));
                found.push(place);
            }
            assert_eq!(found, places);
        }
        assert!(!Units::from("ab").has_at(&Units::from("bc"), 1));
    }

    #[test]
    fn a_text_grows_only_when_it_has_to() {
        let mut builder = TextBuilder::default();

        builder.push_str("añ");
        assert_eq!(builder.len(), 2);
        builder.push_str("€");
        builder.push_units(&Units::from("xyz"), 1..2);

        let units = builder.finish();

        assert_eq!(units, Units::from("añ€y"));
        // La parte que cabe en bytes vuelve a ocupar la mitad.
        assert_eq!(units.slice(0..2), Units::from("añ"));
        assert!(matches!(units.slice(3..4), Units::Narrow(_)));
    }

    #[test]
    fn half_an_emoji_is_shown_as_unknown() {
        let mut text = String::new();

        Units::Wide([0xd83d].into()).push_to(&mut text);
        assert_eq!(text, "\u{fffd}");
    }
}
