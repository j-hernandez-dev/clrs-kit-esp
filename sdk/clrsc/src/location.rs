//! Lugares del texto de un programa.

/// Uno de los archivos de un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct FileId(pub(crate) u32);

impl FileId {
    /// El que se analiza y se ejecuta.
    pub const MAIN: Self = Self(0);

    /// Su lugar entre los archivos del programa.
    pub const fn index(self) -> usize {
        self.0 as usize
    }
}

/// Un tramo del texto, con su primera y su última posición. Las líneas y las columnas empiezan en 1.
///
/// Una columna es una unidad de UTF-16, como en los editores: casi siempre un carácter, y dos en un emoji.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Location {
    /// El archivo donde está.
    pub file: FileId,
    /// La línea donde empieza.
    pub start_line: u32,
    /// La columna de su primer carácter.
    pub start_column: u32,
    /// La línea donde termina.
    pub end_line: u32,
    /// La columna de su último carácter.
    pub end_column: u32,
}

impl Location {
    /// El principio de un archivo.
    pub const fn start_of(file: FileId) -> Self {
        Self {
            file,
            start_line: 1,
            start_column: 1,
            end_line: 1,
            end_column: 1,
        }
    }

    /// El tramo que va del principio de este al final de otro.
    pub fn to(self, last: Self) -> Self {
        Self {
            end_line: last.end_line,
            end_column: last.end_column,
            ..self
        }
    }
}

/// Cuántas columnas ocupa un texto.
pub(crate) fn width(text: &str) -> u32 {
    if text.is_ascii() {
        size(text.len())
    } else {
        size(text.encode_utf16().count())
    }
}

/// Una cantidad de líneas o columnas. Un programa no llega a los cuatro mil millones.
pub(crate) fn size(count: usize) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}
