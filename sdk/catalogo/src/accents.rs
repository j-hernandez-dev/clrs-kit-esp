//! Los textos sin sus acentos, para saber si dos sólo se distinguen por ellos.
//!
//! Los datos están en `accents.bin`, que crea `scripts/sdk/update-unicode.mjs`.

use std::collections::HashMap;
use std::sync::LazyLock;

static BYTES: &[u8] = include_bytes!("accents.bin");

/// Cada carácter con acento y cuál es sin él. Cero, si es una marca que se une al anterior.
static LETTERS: LazyLock<HashMap<u32, u32>> = LazyLock::new(load);

/// Cada pareja son dos diferencias con la anterior: ver `encodeAccents`.
fn load() -> HashMap<u32, u32> {
    let mut bytes = BYTES.iter();
    let mut read = || {
        let mut number = 0;

        for shift in (0..).step_by(7) {
            let byte = bytes.next()?;

            number |= u32::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                break;
            }
        }
        Some(number)
    };
    let mut letters = HashMap::new();
    let (mut code, mut letter) = (0, 0_u32);

    while let (Some(step), Some(change)) = (read(), read()) {
        code += step;
        letter = if change % 2 == 0 {
            letter + change / 2
        } else {
            letter - change.div_ceil(2)
        };
        letters.insert(code, letter);
    }
    letters
}

/// Los códigos de un texto sin sus acentos. Las sílabas coreanas se separan en letras.
pub fn without_accents(codes: impl IntoIterator<Item = u32>) -> Vec<u32> {
    let mut result = Vec::new();

    for code in codes {
        if (0xac00..0xd7a4).contains(&code) {
            let place = code - 0xac00;

            result.extend([0x1100 + place / 588, 0x1161 + place % 588 / 28]);
            if place % 28 > 0 {
                result.push(0x11a7 + place % 28);
            }
        } else {
            match LETTERS.get(&code) {
                None => result.push(code),
                Some(0) => {}
                Some(&letter) => result.push(letter),
            }
        }
    }
    result
}

/// Un texto para compararlo con otro: sin mayúsculas ni acentos.
pub fn fold(text: &str) -> String {
    without_accents(text.chars().map(u32::from))
        .into_iter()
        .filter_map(char::from_u32)
        .collect::<String>()
        .to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::{fold, without_accents};

    #[test]
    fn a_letter_loses_its_accent_however_it_is_written() {
        let clean = |text: &str| without_accents(text.chars().map(u32::from));

        for (with, without) in [
            ("canción", "cancion"),
            ("ÑANDÚ güe", "NANDU gue"),
            ("e\u{301}", "e"),
            ("ệ", "e"),
            ("é", "e"),
            ("한", "\u{1112}\u{1161}\u{11ab}"),
            ("sin 😀", "sin 😀"),
        ] {
            assert_eq!(clean(with), clean(without), "{with}");
        }
        assert_ne!(clean("ñ"), clean("m"));
        assert_eq!(fold("Integración"), "integracion");
    }
}
