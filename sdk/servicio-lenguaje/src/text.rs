//! El texto de un documento y sus posiciones.

use clrsc::{FileId, Location};

/// Un punto del texto. Las líneas y las columnas empiezan en 1, y una columna es una unidad de UTF-16.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position {
    /// Su línea.
    pub line: u32,
    /// Su columna.
    pub column: u32,
}

/// Un cambio en el texto. Las posiciones son bytes, y no incluye el final.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edit {
    /// Dónde empieza lo que se quita.
    pub start: usize,
    /// Dónde termina.
    pub end: usize,
    /// Lo que se pone en su lugar.
    pub text: String,
}

/// Un texto que sabe dónde empieza cada línea.
#[derive(Debug)]
pub struct Text {
    content: String,
    starts: Vec<usize>,
}

impl Text {
    /// Prepara un texto. Un retorno de carro solo también termina una línea, como en los editores.
    pub fn new(content: impl Into<String>) -> Self {
        let content = content.into();
        let bytes = content.as_bytes();
        let mut starts = vec![0];

        starts.extend(
            bytes
                .iter()
                .enumerate()
                .filter(|&(index, &byte)| {
                    byte == b'\n' || (byte == b'\r' && bytes.get(index + 1) != Some(&b'\n'))
                })
                .map(|(index, _)| index + 1),
        );

        Self { content, starts }
    }

    /// Todo el texto.
    pub fn as_str(&self) -> &str {
        &self.content
    }

    /// Cuántas líneas tiene. Siempre hay una.
    pub fn line_count(&self) -> u32 {
        as_u32(self.starts.len())
    }

    /// Una línea por su número, sin su final. Vacía, si no existe.
    pub fn line(&self, number: u32) -> &str {
        let index = number as usize;

        if index == 0 || index > self.starts.len() {
            return "";
        }

        let end = self
            .starts
            .get(index)
            .copied()
            .unwrap_or(self.content.len());

        self.content[self.starts[index - 1]..end].trim_end_matches(['\r', '\n'])
    }

    /// Dónde empieza la línea de un punto.
    pub fn line_start(&self, offset: usize) -> usize {
        self.starts[self.line_index(offset)]
    }

    fn line_index(&self, offset: usize) -> usize {
        self.starts.partition_point(|&start| start <= offset) - 1
    }

    /// El byte de una posición. Fuera del texto, el del extremo más cercano.
    pub fn offset_at(&self, position: Position) -> usize {
        let index = (position.line.max(1) as usize).min(self.starts.len()) - 1;
        let start = self.starts[index];
        let end = self
            .starts
            .get(index + 1)
            .copied()
            .unwrap_or(self.content.len());
        let mut column = 1;

        for (place, character) in self.content[start..end].char_indices() {
            if column >= position.column {
                return start + place;
            }
            column += as_u32(character.len_utf16());
        }
        end
    }

    /// La posición de un byte.
    pub fn position_at(&self, offset: usize) -> Position {
        let index = self.line_index(offset);

        Position {
            line: as_u32(index + 1),
            column: width(&self.content[self.starts[index]..offset]) + 1,
        }
    }

    /// El lugar entre dos bytes, sin incluir el segundo.
    pub fn locate(&self, start: usize, end: usize) -> Location {
        let first = self.position_at(start);
        // El último carácter puede ocupar varios bytes.
        let last = self.content[start..end].char_indices().next_back().map_or(
            first,
            |(place, character)| {
                let position = self.position_at(start + place);

                Position {
                    column: position.column + as_u32(character.len_utf16()) - 1,
                    ..position
                }
            },
        );

        Location {
            file: FileId::MAIN,
            start_line: first.line,
            start_column: first.column,
            end_line: last.line,
            end_column: last.column,
        }
    }

    /// Los bytes de un lugar.
    pub fn range_of(&self, place: Location) -> (usize, usize) {
        (
            self.offset_at(start_of(place)),
            self.offset_at(Position {
                line: place.end_line,
                column: place.end_column + 1,
            }),
        )
    }

    /// El salto de línea que usa.
    pub fn line_break(&self) -> &'static str {
        if self.content.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        }
    }
}

/// Dónde empieza un lugar.
pub(crate) const fn start_of(place: Location) -> Position {
    Position {
        line: place.start_line,
        column: place.start_column,
    }
}

/// Si una posición está en un lugar o justo después: ahí queda el cursor al escribir un nombre.
pub(crate) fn touches(place: Location, position: Position) -> bool {
    start_of(place) <= position
        && position
            <= Position {
                line: place.end_line,
                column: place.end_column + 1,
            }
}

/// Lo más pequeño que hay donde está el cursor.
pub(crate) fn find_at<T>(
    items: impl IntoIterator<Item = T>,
    position: Position,
    place_of: impl Fn(&T) -> Location,
) -> Option<T> {
    items
        .into_iter()
        .filter(|item| touches(place_of(item), position))
        .min_by_key(|item| {
            let place = place_of(item);

            (
                place.end_line - place.start_line,
                i64::from(place.end_column) - i64::from(place.start_column),
            )
        })
}

/// Cuántas columnas ocupa un texto.
pub(crate) fn width(text: &str) -> u32 {
    as_u32(if text.is_ascii() {
        text.len()
    } else {
        text.encode_utf16().count()
    })
}

pub(crate) fn as_u32(count: usize) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}

/// Las columnas de sangría de una línea. Una tabulación avanza hasta el siguiente múltiplo de `tab`.
pub(crate) fn indentation(line: &str, tab: u32) -> u32 {
    let mut width = 0;

    for byte in line.bytes() {
        match byte {
            b'\t' => width += tab - width % tab,
            b' ' => width += 1,
            _ => break,
        }
    }
    width
}

#[cfg(test)]
mod tests {
    use super::{Position, Text};

    #[test]
    fn columns_count_like_an_editor() {
        let text = Text::new("a😀ñb\r\n\tx\ny");
        let at = |line, column| text.offset_at(Position { line, column });

        assert_eq!(text.line_count(), 3);
        assert_eq!(text.line(1), "a😀ñb");
        assert_eq!(at(1, 4), 5);
        assert_eq!(text.position_at(7), Position { line: 1, column: 5 });
        assert_eq!(at(1, 99), 10);
        assert_eq!(at(9, 1), 13);
        assert_eq!(at(3, 2), 14);

        let place = text.locate(1, 7);

        assert_eq!((place.start_column, place.end_column), (2, 4));
        assert_eq!(text.range_of(place), (1, 7));
        assert_eq!(text.line(4), "");
    }
}
