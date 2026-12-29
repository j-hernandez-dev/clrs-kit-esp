//! El orden alfabético español, el de `Ordenar`.
//!
//! Dos textos se comparan primero por sus letras; si son iguales, por sus acentos, y si también lo son, por sus
//! mayúsculas: `arbol`, `árbol`, `Árbol`, `arboleda`. La `ñ` va después de la `n`. Los signos van antes que los números,
//! y éstos antes que las letras.
//!
//! El peso de cada carácter está en `collation.bin`, que crea `scripts/sdk/update-collation.mjs` con los datos de Unicode
//! que trae Node.js. Así el orden es el de la 3.0.0, y el mismo en todos los equipos.

use std::sync::LazyLock;

use crate::text::Units;

static BYTES: &[u8] = include_bytes!("collation.bin");
static TABLE: LazyLock<Table> = LazyLock::new(Table::load);

/// Marca un elemento que es un acento, y un carácter que tiene una lista de elementos.
const SPECIAL: u16 = 0x8000;

/// Los que se escriben con dos caracteres y ordenan como uno.
const PAIRS: [((u32, u32), u32); 4] = [
    (('n' as u32, 0x303), 'ñ' as u32),
    (('N' as u32, 0x303), 'Ñ' as u32),
    (('l' as u32, '·' as u32), 'ŀ' as u32),
    (('L' as u32, '·' as u32), 'Ŀ' as u32),
];

/// Lo que ordena a un texto: comparar dos textos es comparar sus pesos.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Key(Box<[u32]>);

struct Table {
    /// Cuántas letras distintas hay.
    letters: u32,
    /// Los grupos de caracteres seguidos.
    groups: Vec<Group>,
    /// Dónde empiezan las listas de elementos.
    lists: usize,
}

struct Group {
    first: u32,
    count: u32,
    /// Dónde está el peso del primero.
    start: usize,
}

/// Un número de la tabla.
fn word(index: usize) -> u16 {
    u16::from_le_bytes([BYTES[index * 2], BYTES[index * 2 + 1]])
}

impl Table {
    fn load() -> Self {
        let count = usize::from(word(1));
        let mut start = 2 + count * 3;
        let groups = (0..count)
            .map(|index| {
                let [high, low, count] = [2, 3, 4].map(|part| u32::from(word(index * 3 + part)));
                let group = Group {
                    first: high << 16 | low,
                    count,
                    start,
                };

                start += count as usize;
                group
            })
            .collect();

        Self {
            letters: u32::from(word(0)),
            groups,
            lists: start,
        }
    }

    /// El peso de un carácter, si está en la tabla.
    fn weight(&self, character: u32) -> Option<u16> {
        let index = self
            .groups
            .partition_point(|group| group.first <= character)
            .checked_sub(1)?;
        let group = &self.groups[index];
        let place = character - group.first;

        (place < group.count).then(|| word(group.start + place as usize))
    }
}

/// Los pesos de un texto mientras se calculan. Ninguno es cero, que separa unos de otros.
#[derive(Default)]
struct Weights {
    letters: Vec<u32>,
    accents: Vec<u32>,
    forms: Vec<u32>,
}

impl Weights {
    fn letter(&mut self, letter: u32, form: u32) {
        self.letters.push(letter);
        self.accents.push(1);
        self.forms.push(form);
    }

    fn add(&mut self, table: &Table, character: u32) {
        match table.weight(character) {
            // Las sílabas coreanas son dos o tres letras.
            None if (0xac00..0xd7a4).contains(&character) => {
                let place = character - 0xac00;
                let last = place % 28;

                self.add(table, 0x1100 + place / 588);
                self.add(table, 0x1161 + place % 588 / 28);
                if last > 0 {
                    self.add(table, 0x11a7 + last);
                }
            }
            // Los ideogramas, y lo que no está en la tabla, van al final por su número.
            None => self.letter(table.letters + 1 + character, 1),
            Some(0) => {}
            Some(letter) if letter < SPECIAL => self.letter(u32::from(letter), 1),
            Some(list) => {
                let start = table.lists + usize::from(list & !SPECIAL);
                let [count, form] = word(start).to_le_bytes();
                let form = u32::from(form) + 1;
                let elements = (1..=usize::from(count)).map(|index| word(start + index));
                let is_accent = elements.clone().all(|element| element >= SPECIAL);

                for element in elements {
                    if element < SPECIAL {
                        self.letter(u32::from(element), form);
                    } else {
                        // «É» es una E mayúscula con un acento, que no lo es.
                        self.accents.push(u32::from(element & !SPECIAL) + 1);
                        self.forms.push(if is_accent { form } else { 1 });
                    }
                }
            }
        }
    }
}

impl Key {
    pub fn new(text: &Units) -> Self {
        let table = &*TABLE;
        let mut weights = Weights::default();
        let mut characters = char::decode_utf16(text.iter())
            .map(|unit| unit.map_or_else(|half| u32::from(half.unpaired_surrogate()), u32::from))
            .peekable();

        while let Some(character) = characters.next() {
            let joined = characters.peek().and_then(|&next| {
                PAIRS
                    .iter()
                    .find(|(pair, _)| *pair == (character, next))
                    .map(|(_, joined)| *joined)
            });

            if joined.is_some() {
                characters.next();
            }
            weights.add(table, joined.unwrap_or(character));
        }

        let Weights {
            mut letters,
            accents,
            forms,
        } = weights;

        letters.reserve_exact(accents.len() + forms.len() + 2);
        letters.push(0);
        letters.extend(accents);
        letters.push(0);
        letters.extend(forms);
        Self(letters.into())
    }
}

#[cfg(test)]
mod tests {
    use super::Key;
    use crate::text::Units;

    fn assert_order(texts: &[&str]) {
        for pair in texts.windows(2) {
            let [left, right] = [pair[0], pair[1]].map(|text| Key::new(&Units::from(text)));

            assert!(left < right, "{pair:?}");
        }
    }

    #[test]
    fn letters_count_more_than_accents_and_these_more_than_case() {
        assert_order(&[
            "", " ", "_", "-", ",", "!", "?", "(", "$", "0", "10", "2", "a", "A", "á", "Á", "aa",
            "ab", "arbol", "Arbol", "árbol", "Árbol", "arboleda", "n", "N", "nz", "ñ", "Ñ", "o",
            "z", "α", "а",
        ]);
    }

    #[test]
    fn two_ways_of_writing_a_letter_are_equal() {
        for (left, right) in [
            ("ñ", "n\u{303}"),
            ("É", "E\u{301}"),
            ("a\0", "a"),
            ("가", "\u{1100}\u{1161}"),
        ] {
            assert_eq!(Key::new(&Units::from(left)), Key::new(&Units::from(right)));
        }
    }

    #[test]
    fn what_is_not_in_the_table_goes_last() {
        assert_order(&["z", "가", "각", "一", "丁", "\u{20000}"]);
        assert!(Key::new(&Units::Wide([0xd83d].into())) > Key::new(&Units::from("z")));
    }
}
