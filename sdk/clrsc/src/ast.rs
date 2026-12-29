//! El árbol de un archivo.

mod written;

use crate::location::Location;

/// Un archivo, o unas líneas de uno.
#[derive(Debug, Clone, PartialEq)]
pub struct File {
    /// Lo que abarca su código, o nada si está vacío.
    pub location: Option<Location>,
    /// Lo que incluye, en el orden escrito.
    pub includes: Vec<Include>,
    /// Sus estructuras, en el orden escrito.
    pub structures: Vec<Structure>,
    /// Sus funciones y sus instrucciones, en el orden escrito.
    pub statements: Vec<Statement>,
}

/// `incluir "ruta"`.
#[derive(Debug, Clone, PartialEq)]
pub struct Include {
    /// La línea completa.
    pub location: Location,
    /// La ruta o la biblioteca, sin sus comillas.
    pub path: Name,
}

/// Un texto del programa y su lugar: un nombre o la ruta de un `incluir`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Name {
    /// Dónde está.
    pub location: Location,
    /// Qué dice.
    pub text: String,
}

/// Una estructura y sus campos.
#[derive(Debug, Clone, PartialEq)]
pub struct Structure {
    /// Desde su nombre hasta su último campo.
    pub location: Location,
    /// Su nombre.
    pub name: Name,
    /// Sus campos, en el orden escrito. Tiene al menos uno.
    pub fields: Vec<Field>,
}

/// `clave: Entero32`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Field {
    /// Desde su nombre hasta su tipo.
    pub location: Location,
    /// Su nombre.
    pub name: Name,
    /// Su tipo.
    pub value_type: Name,
}

/// Una instrucción o la declaración de una función.
#[derive(Debug, Clone, PartialEq)]
pub struct Statement {
    /// Lo que abarca, con sus bloques.
    pub location: Location,
    /// Qué hace.
    pub kind: StatementKind,
}

/// Las clases de instrucciones.
#[derive(Debug, Clone, PartialEq)]
pub enum StatementKind {
    /// `destino = valor`.
    Assignment {
        /// Dónde se guarda.
        target: Expression,
        /// Lo que se guarda.
        value: Expression,
    },
    /// `si`, con sus `sino si` y su `sino`.
    If {
        /// Cada condición, con lo que se hace si se cumple. Tiene al menos una.
        branches: Vec<(Expression, Block)>,
        /// Lo que se hace si no se cumple ninguna.
        otherwise: Option<Block>,
    },
    /// `mientras`.
    While {
        /// Lo que se comprueba en cada vuelta.
        condition: Expression,
        /// Lo que se repite.
        body: Block,
    },
    /// `para`.
    For(Box<For>),
    /// `retornar valor`.
    Return(Expression),
    /// `leer destino, …`.
    Read(Vec<Expression>),
    /// `escribir valor, …`.
    Write(Vec<Expression>),
    /// La llamada a una función o a un método.
    Call(Expression),
    /// La declaración de una función o de un método.
    Function(Box<Function>),
}

/// Un ciclo `para`.
#[derive(Debug, Clone, PartialEq)]
pub struct For {
    /// La variable que cambia en cada vuelta.
    pub variable: Name,
    /// Su primer valor.
    pub start: Expression,
    /// El último que puede tener.
    pub limit: Expression,
    /// Cuánto cambia, si se escribe con `paso`. Si no, uno.
    pub step: Option<Expression>,
    /// Si baja, con `bajahasta`.
    pub is_descending: bool,
    /// Lo que se repite.
    pub body: Block,
}

/// Una función, o un método si lleva el nombre de su estructura.
#[derive(Debug, Clone, PartialEq)]
pub struct Function {
    /// La estructura a la que pertenece un método.
    pub structure: Option<Name>,
    /// Su nombre, sin el de la estructura.
    pub name: Name,
    /// Lo que recibe.
    pub parameters: Vec<Parameter>,
    /// Lo que hace.
    pub body: Block,
}

/// Un parámetro.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parameter {
    /// Su nombre y sus corchetes.
    pub location: Location,
    /// Su nombre.
    pub name: Name,
    /// Cuántos pares de corchetes lleva: uno en `A[]`.
    pub dimensions: usize,
}

/// Las instrucciones que van con la misma sangría.
#[derive(Debug, Clone, PartialEq)]
pub struct Block {
    /// Lo que abarca. En un `sino` es la palabra, y en una función vacía, el paréntesis que la cierra.
    pub location: Location,
    /// Sus instrucciones.
    pub statements: Vec<Statement>,
}

/// Algo que tiene un valor.
#[derive(Debug, Clone, PartialEq)]
pub struct Expression {
    /// Lo que abarca.
    pub location: Location,
    /// Qué calcula.
    pub kind: ExpressionKind,
}

/// Las clases de expresiones.
#[derive(Debug, Clone, PartialEq)]
pub enum ExpressionKind {
    /// Un número.
    Number {
        /// Su valor.
        value: f64,
        /// Si se escribió con exponente.
        is_scientific: bool,
    },
    /// Una cadena, como se escribió: sin sus comillas y con sus `\n` sin convertir.
    Text(String),
    /// `VERDAD` o `FALSO`.
    Boolean(bool),
    /// `NULO`.
    Null,
    /// Una variable.
    Variable(String),
    /// `[1, 2]`.
    Array(Vec<Expression>),
    /// `A[i]`, con uno o más índices.
    Index {
        /// El arreglo o el bloque.
        name: Name,
        /// Sus índices.
        indexes: Vec<Expression>,
    },
    /// `p.clave`, que puede llevar índices.
    Field {
        /// La estructura.
        object: Box<Expression>,
        /// El campo.
        field: Name,
        /// Los índices que lleva detrás.
        indexes: Vec<Expression>,
    },
    /// `F(x)`.
    Call {
        /// La función.
        function: Name,
        /// Lo que recibe.
        arguments: Vec<Expression>,
    },
    /// `p.Mostrar(x)`.
    MethodCall {
        /// La estructura.
        object: Box<Expression>,
        /// El método.
        method: Name,
        /// Lo que recibe.
        arguments: Vec<Expression>,
    },
    /// Una expresión entre paréntesis.
    Group(Box<Expression>),
    /// `*p`.
    Dereference(Box<Expression>),
    /// `no a`.
    Not(Box<Expression>),
    /// `-a` o `+a`.
    Sign {
        /// Si es un menos.
        is_negative: bool,
        /// A qué se aplica.
        operand: Box<Expression>,
    },
    /// Una operación con dos valores.
    Binary {
        /// Cuál.
        operator: BinaryOperator,
        /// El de la izquierda.
        left: Box<Expression>,
        /// El de la derecha.
        right: Box<Expression>,
    },
}

/// Las operaciones con dos valores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada una se llama como lo que hace")]
pub enum BinaryOperator {
    Or,
    And,
    Equal,
    NotEqual,
    LessThan,
    GreaterThan,
    LessOrEqual,
    GreaterOrEqual,
    Add,
    Subtract,
    Multiply,
    Divide,
    Modulo,
    Power,
}
