//! Lo que se ve de un programa detenido.

use bytecode::Place;

/// Las variables, las llamadas y la memoria.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct ShownState {
    /// Por dónde va el programa principal.
    pub place: Option<Place>,
    /// Sus variables. Fuera de toda función, también las del bloque de código en el que está.
    pub variables: Vec<ShownVariable>,
    /// Las llamadas en marcha, de la primera a la última.
    pub frames: Vec<ShownFrame>,
    /// La memoria, si el programa la usa.
    pub memory: Option<ShownMemory>,
}

/// Una llamada en marcha.
#[derive(Debug, Clone, PartialEq)]
pub struct ShownFrame {
    /// Su número, que no se repite.
    pub id: u32,
    /// El nombre de la función.
    pub name: String,
    /// Por dónde va.
    pub place: Place,
    /// Lo que recibió.
    pub parameters: Vec<ShownVariable>,
    /// Las demás variables que ya tienen valor.
    pub locals: Vec<ShownVariable>,
}

/// Una variable, un elemento de un arreglo o algo de la memoria.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct ShownVariable {
    /// Cómo se llama, o su posición.
    pub name: String,
    /// De qué clase es: «número», «arreglo», `Entero32`…
    pub kind: String,
    /// Su valor, en pocas palabras.
    pub value: String,
    /// Lo que contiene.
    pub children: Vec<ShownVariable>,
    /// Si lo que contiene son posiciones, y no campos.
    pub is_indexed: bool,
    /// En un puntero, qué parte de [`ShownMemory::contents`] es aquello a lo que apunta. Puede faltar en ella, si ya había
    /// demasiado.
    pub target: Option<usize>,
}

/// La memoria de un programa detenido.
///
/// El contenido de cada bloque va aparte, y los punteros dicen cuál es el suyo. Así una lista enlazada, o un ciclo, se puede
/// abrir nodo a nodo sin repetirla entera.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct ShownMemory {
    /// Cuánta se usa, y los últimos bloques que se reservaron.
    pub variables: Vec<ShownVariable>,
    /// Lo que hay en cada sitio al que lleva algo.
    pub contents: Vec<ShownContent>,
}

/// Lo que hay donde apunta un puntero.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct ShownContent {
    /// Si son posiciones, y no los campos de una sola estructura.
    pub is_indexed: bool,
    /// Los elementos o los campos.
    pub items: Vec<ShownVariable>,
}

/// Algo que se muestra, todavía sin nombre.
pub(crate) fn unnamed(kind: impl Into<String>, value: impl Into<String>) -> ShownVariable {
    ShownVariable {
        kind: kind.into(),
        value: value.into(),
        ..ShownVariable::default()
    }
}

impl ShownVariable {
    pub(crate) fn named(self, name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            ..self
        }
    }
}
