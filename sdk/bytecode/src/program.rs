//! Un programa compilado.

use crate::instruction::{
    Capture, FunctionId, Instruction, LibraryId, MemberId, Register, Slot, TextId, TypeId,
};

/// Un programa listo para ejecutarse.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Program {
    /// Las cadenas y los nombres que usan sus funciones.
    pub texts: Vec<String>,
    /// Los archivos de donde sale, como se nombran en un error. Vacío si es uno solo.
    pub files: Vec<String>,
    /// Las funciones de biblioteca que usa, por su nombre.
    pub library: Vec<String>,
    /// Si usa la memoria de `clrs.lib.mem`: algunos errores se explican de otra forma.
    pub uses_memory: bool,
    /// Los campos y los métodos que nombra.
    pub members: Vec<TextId>,
    /// Sus estructuras.
    pub structures: Vec<Structure>,
    /// Lo que hace falta para explicar los errores de la memoria.
    pub notes: Vec<Note>,
    /// Sus funciones. La primera es el programa principal.
    pub functions: Vec<Function>,
}

/// Una función. Sus parámetros llegan en los primeros registros.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Function {
    /// Su nombre en `texts`. Con el de su estructura, si es un método.
    pub name: TextId,
    /// Cuántos parámetros recibe. El primero de un método es la estructura con la que se le llama.
    pub parameters: u8,
    /// Cuántas casillas necesita además de sus registros.
    pub far_slots: u32,
    /// Las constantes que usa.
    pub constants: Vec<Constant>,
    /// Las variables que toma de la función que la contiene.
    pub captures: Vec<Capture>,
    /// De cada bloque de código que tiene alguna, las variables que pueden ser dueñas de un bloque de memoria.
    pub owners: Vec<Vec<OwnerVariable>>,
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
    /// Un tipo de la memoria o una estructura.
    Type(TypeId),
}

/// Una estructura del programa.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Structure {
    /// Su nombre en `texts`.
    pub name: TextId,
    /// Sus campos, con su tipo, en el orden en que se declaran. Tiene al menos uno.
    pub fields: Vec<(MemberId, TypeId)>,
    /// Sus métodos, en el orden en que se declaran.
    pub methods: Vec<(MemberId, FunctionId)>,
}

/// Cómo se escribió algo y en qué línea, para explicar un error.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Note {
    /// Cómo se llama lo que se usa.
    pub name: TextId,
    /// Cómo se escribió entero, si no es sólo su nombre.
    pub label: TextId,
    /// Dónde está.
    pub line: Line,
}

/// Una línea del programa.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash)]
#[allow(missing_docs, reason = "cada dato se llama como lo que es")]
pub struct Line {
    pub file: u32,
    /// Empieza en 1.
    pub line: u32,
}

/// Una variable que puede ser dueña de un bloque de memoria, o tenerlo prestado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OwnerVariable {
    /// Su nombre en `texts`.
    pub name: TextId,
    /// Dónde está.
    pub place: OwnerPlace,
}

/// Dónde está una variable de una función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OwnerPlace {
    /// En un registro.
    Register(Register),
    /// En una casilla lejana.
    Far(Slot),
    /// En una caja, que está en un registro.
    Cell(Register),
    /// En una caja, que está en una casilla lejana.
    FarCell(Slot),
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

impl TypeId {
    /// Cuántos tipos tiene la biblioteca. Van antes que las estructuras.
    pub const LIBRARY: u16 = 11;

    /// El de una estructura, por su lugar en el programa.
    pub fn structure(index: usize) -> Option<Self> {
        u16::try_from(index)
            .ok()?
            .checked_add(Self::LIBRARY)
            .map(Self)
    }
}

impl Program {
    pub(crate) fn name_of(&self, function: usize) -> &str {
        &self.texts[self.functions[function].name.0 as usize]
    }

    pub(crate) fn has_type(&self, id: usize) -> bool {
        id < usize::from(TypeId::LIBRARY) + self.structures.len()
    }

    /// El nombre de un tipo, para mostrarlo.
    pub(crate) fn type_name(&self, id: usize) -> &str {
        const LIBRARY: [&str; TypeId::LIBRARY as usize] = [
            "Entero8",
            "Entero16",
            "Entero32",
            "Natural8",
            "Natural16",
            "Natural32",
            "Real32",
            "Real64",
            "Logico",
            "Caracter",
            "Puntero",
        ];

        LIBRARY.get(id).copied().unwrap_or_else(|| {
            let structure = &self.structures[id - LIBRARY.len()];

            &self.texts[structure.name.0 as usize]
        })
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

impl Note {
    /// Para el listado: cómo se escribió y su línea.
    pub(crate) fn show(self, program: &Program) -> String {
        let text = |id: TextId| program.texts[id.0 as usize].as_str();
        let written = match (text(self.name), text(self.label)) {
            ("", "") => String::new(),
            (name, "") => format!("«{name}»"),
            (_, label) => format!("«{label}»"),
        };
        let line = match self.line.line {
            0 => String::new(),
            line => format!("línea {line}"),
        };
        let separator = if written.is_empty() || line.is_empty() {
            ""
        } else {
            ", "
        };

        format!("{written}{separator}{line}")
    }
}
