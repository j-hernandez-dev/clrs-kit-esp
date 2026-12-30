//! Un programa compilado.

use crate::instruction::{
    Capture, FunctionId, Instruction, LibraryId, MemberId, OwnersId, Register, Slot, TextId, TypeId,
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
    /// Si usa alguna función de `clrs.lib.tst`: sus errores pueden ser afirmaciones que no se cumplen.
    pub uses_testing: bool,
    /// Si se compiló para ejecutar sus pruebas. Entonces el programa principal devuelve un arreglo con dos valores por
    /// cada una: la función de la prueba y la que da sus casos, o NULO.
    pub is_test: bool,
    /// Sus pruebas, en el orden en que están escritas.
    pub tests: Vec<Test>,
    /// El código cuya cobertura se mide.
    pub points: Vec<Point>,
    /// Los pasos que se pueden seguir. Vacío, si no se compiló para eso.
    pub steps: Vec<Step>,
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
    /// Si puede tener que esperar a una persona o al disco. Sólo se mira en un programa con ventanas: hay eventos que no admiten
    /// una función así.
    pub can_wait: bool,
    /// Cuántas casillas necesita además de sus registros.
    pub far_slots: u32,
    /// Las constantes que usa.
    pub constants: Vec<Constant>,
    /// Las variables que toma de la función que la contiene.
    pub captures: Vec<Capture>,
    /// De cada bloque de código que tiene alguna, las variables que pueden ser dueñas de un bloque de memoria.
    pub owners: Vec<Vec<Variable>>,
    /// Lo que tienen que terminar unas instrucciones si un error las interrumpe y el programa sigue. De fuera hacia dentro.
    /// Sólo hace falta si algo puede atrapar un error.
    pub spans: Vec<Span>,
    /// Lo que hace falta para seguirla paso a paso. Nada, si no se compiló para eso, o si no la escribió la persona.
    pub outline: Option<Outline>,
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

/// Una variable de una función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Variable {
    /// Su nombre en `texts`.
    pub name: TextId,
    /// Dónde está.
    pub place: VariablePlace,
}

/// Dónde está una variable de una función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VariablePlace {
    /// En un registro.
    Register(Register),
    /// En una casilla lejana.
    Far(Slot),
    /// En una caja, que está en un registro.
    Cell(Register),
    /// En una caja, que está en una casilla lejana.
    FarCell(Slot),
}

/// Unas instrucciones, y lo que hay que terminar mientras se ejecutan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    /// La primera instrucción.
    pub start: u32,
    /// La siguiente a la última.
    pub end: u32,
    /// Lo que tienen.
    pub held: Held,
}

/// Lo que termina con unas instrucciones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Held {
    /// Las variables dueñas de un bloque de código.
    Owners(OwnersId),
    /// Lo que dieron unas llamadas y nadie guardó, desde una casilla lejana hasta la anterior a otra.
    Slots(Slot, Slot),
}

/// Lo que hace falta para seguir una función paso a paso.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Outline {
    /// Dónde está su declaración.
    pub place: Place,
    /// Sus parámetros, en orden.
    pub parameters: Vec<Variable>,
    /// Las variables que declara cada bloque de código, de fuera hacia dentro.
    pub scopes: Vec<Scope>,
}

/// Las variables de un bloque de código, y dónde se ven.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Scope {
    /// La primera instrucción.
    pub start: u32,
    /// La siguiente a la última.
    pub end: u32,
    /// Las variables, en el orden en que se declaran.
    pub variables: Vec<Variable>,
}

/// Un paso del programa: una instrucción, la condición de una decisión o de un ciclo, o cómo avanza su variable.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Step {
    /// Dónde está.
    pub place: Place,
    /// Si el programa se puede detener ahí. No, en lo que un `para` hace solo, ni al llamar a `Principal`.
    pub can_stop: bool,
}

impl Step {
    /// Para el listado.
    pub(crate) fn show(self) -> String {
        format!(
            "{}:{}{}",
            self.place.start_line,
            self.place.start_column,
            if self.can_stop { "" } else { ", sin parada" }
        )
    }
}

/// Una prueba de un archivo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Test {
    /// El nombre de su función en `texts`.
    pub name: TextId,
    /// Cuántos valores recibe.
    pub parameters: u32,
    /// Cómo se llama la función que da sus casos, exista o no. Nada, si no recibe valores.
    pub cases: Option<TextId>,
    /// Dónde está su nombre.
    pub place: Place,
}

/// Un punto del código cuya cobertura se mide.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Point {
    /// Qué se cuenta.
    pub kind: PointKind,
    /// El nombre en `texts`, si es una función.
    pub name: Option<TextId>,
    /// Lo que abarca.
    pub place: Place,
}

/// Qué cuenta un punto. De una decisión y de un ciclo, cuántas veces se cumplió su condición y cuántas no.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum PointKind {
    /// Una instrucción.
    Statement,
    /// La condición de un `si`.
    Branch,
    /// La de un ciclo.
    Loop,
    /// Una función.
    Function,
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
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash)]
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

impl Function {
    /// Los ámbitos de una función que se sigue.
    pub fn scopes(&self) -> &[Scope] {
        self.outline.as_ref().map_or(&[], |outline| &outline.scopes)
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

impl Point {
    /// Para el listado: qué es y dónde está.
    pub(crate) fn show(&self, program: &Program) -> String {
        let kind = match self.kind {
            PointKind::Statement => "instrucción",
            PointKind::Branch => "decisión",
            PointKind::Loop => "ciclo",
            PointKind::Function => "función",
        };
        let name = self.name.map_or_else(String::new, |name| {
            format!(" «{}»", program.texts[name.0 as usize])
        });

        format!(
            "{kind}{name} en {}:{}",
            self.place.start_line, self.place.start_column
        )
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
