//! Los textos del almacén.
//!
//! Una posición de una cadena es una unidad de UTF-16, como en la 3.0.0: `ñ` ocupa una y `😀`, dos. Un texto en que todas
//! caben en un byte se guarda así, y los demás, con dos. Unir dos textos no los copia: el resultado los recuerda, y se
//! copian una sola vez cuando hace falta leerlo. Así, añadir letras a una cadena en un ciclo no cuesta más cada vez.

use std::cmp::Ordering;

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
#[derive(Debug, PartialEq, Eq)]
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

    use super::Units;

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
    fn half_an_emoji_is_shown_as_unknown() {
        let mut text = String::new();

        Units::Wide([0xd83d].into()).push_to(&mut text);
        assert_eq!(text, "\u{fffd}");
    }
}
