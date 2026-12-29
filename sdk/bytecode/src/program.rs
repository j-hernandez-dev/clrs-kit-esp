//! Un programa compilado.

use crate::instruction::{Capture, FunctionId, Instruction, LibraryId, TextId};

/// Un programa listo para ejecutarse.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Program {
    /// Las cadenas y los nombres que usan sus funciones.
    pub texts: Vec<String>,
    /// Los archivos de donde sale, como se nombran en un error. Vacío si es uno solo.
    pub files: Vec<String>,
    /// Las funciones de biblioteca que usa, por su nombre.
    pub library: Vec<String>,
    /// Sus funciones. La primera es el programa principal.
    pub functions: Vec<Function>,
}

/// Una función. Sus parámetros llegan en los primeros registros.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Function {
    /// Su nombre en `texts`. Con el de su estructura, si es un método.
    pub name: TextId,
    /// Cuántos parámetros recibe.
    pub parameters: u8,
    /// Cuántas casillas necesita además de sus registros.
    pub far_slots: u32,
    /// Las constantes que usa.
    pub constants: Vec<Constant>,
    /// Las variables que toma de la función que la contiene.
    pub captures: Vec<Capture>,
    /// Lo que hace. Termina siempre con un salto o un `Return`.
    pub code: Vec<Instruction>,
    /// De qué lugar del programa es cada instrucción, en orden.
    pub marks: Vec<Mark>,
}

/// Un valor que no cambia.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Constant {
    /// `NULO`.
    Null,
    /// `VERDAD` o `FALSO`.
    Boolean(bool),
    /// Un número.
    Number(f64),
    /// Una cadena.
    Text(TextId),
    /// Una función que no usa variables de otra.
    Function(FunctionId),
    /// Una función de biblioteca.
    Library(LibraryId),
}

/// El lugar de unas instrucciones: vale desde una hasta la siguiente marca.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mark {
    /// La primera instrucción.
    pub start: u32,
    /// El lugar.
    pub place: Place,
}

/// Un lugar del programa que escribió una persona. Las líneas y las columnas empiezan en 1.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada dato se llama como lo que es")]
pub struct Place {
    pub file: u32,
    pub start_line: u32,
    pub start_column: u32,
    pub end_line: u32,
    pub end_column: u32,
}

impl Program {
    pub(crate) fn name_of(&self, function: usize) -> &str {
        &self.texts[self.functions[function].name.0 as usize]
    }
}

impl Function {
    /// De qué lugar del programa es una instrucción.
    pub fn place_of(&self, instruction: usize) -> Option<Place> {
        let next = self
            .marks
            .partition_point(|mark| mark.start as usize <= instruction);

        next.checked_sub(1).map(|index| self.marks[index].place)
    }
}
