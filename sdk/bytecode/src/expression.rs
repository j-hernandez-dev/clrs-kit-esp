//! Una expresión que se calcula mientras el programa está detenido: la condición de un punto de interrupción, o lo que
//! escribe uno de registro.
//!
//! No es bytecode. Nombra las variables como se escriben, porque cuáles hay depende de dónde se detuvo el programa. Sólo
//! puede tener operaciones que no cambian nada.

/// Una expresión, con todo lo que contiene.
#[derive(Debug, Clone, PartialEq)]
pub enum Expression {
    /// Un número.
    Number(f64),
    /// Una cadena, ya sin comillas.
    Text(String),
    /// `VERDAD` o `FALSO`.
    Boolean(bool),
    /// `NULO`.
    Null,
    /// `[a, b]`.
    Array(Vec<Self>),
    /// Una variable.
    Variable(String),
    /// `nombre[índice]…`.
    Item {
        /// La variable.
        name: String,
        /// Los índices.
        indexes: Vec<Self>,
    },
    /// `*puntero`.
    Dereference {
        /// El puntero.
        pointer: Box<Self>,
        /// Cómo se escribió el puntero.
        name: String,
        /// Cómo se escribió todo.
        label: String,
    },
    /// `objeto.campo`, o `objeto.campo[índice]…`.
    Field {
        /// Lo que va antes del punto.
        object: Box<Self>,
        /// Cómo se escribió.
        name: String,
        /// El campo.
        field: String,
        /// Los índices.
        indexes: Vec<Self>,
    },
    /// `no valor`.
    Not(Box<Self>),
    /// `-valor` o `+valor`.
    Sign {
        /// Si cambia de signo.
        is_negative: bool,
        /// El valor.
        operand: Box<Self>,
    },
    /// `a y b`: da uno de sus lados.
    And(Box<Self>, Box<Self>),
    /// `a o b`: da uno de sus lados.
    Or(Box<Self>, Box<Self>),
    /// Una operación con dos valores.
    Operation {
        /// Cuál.
        operator: Operator,
        /// El primero.
        left: Box<Self>,
        /// El segundo.
        right: Box<Self>,
    },
    /// Una función de biblioteca que no cambia nada.
    Call {
        /// Su nombre.
        function: String,
        /// Lo que recibe.
        arguments: Vec<Self>,
    },
}

/// Una operación con dos valores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada una se llama como lo que hace")]
pub enum Operator {
    Add,
    Subtract,
    Multiply,
    Divide,
    Modulo,
    Power,
    Equal,
    NotEqual,
    Less,
    LessOrEqual,
    Greater,
    GreaterOrEqual,
}

/// Una parte de lo que escribe un punto de registro.
#[derive(Debug, Clone, PartialEq)]
pub enum Segment {
    /// Un texto que se escribe tal cual.
    Text(String),
    /// Una expresión, de la que se escribe el valor.
    Value(Expression),
}

/// Lo que se escribió en un punto de interrupción.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Watch {
    /// Sólo cuenta si se cumple.
    pub condition: Option<Expression>,
    /// En cuáles de las veces que se alcanza cuenta. Nada, si es en todas.
    pub hits: Option<HitCondition>,
    /// Lo que escribe. Uno así no detiene el programa.
    pub message: Option<Vec<Segment>>,
}

/// En cuáles de las veces que se alcanza un punto se detiene el programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HitCondition {
    /// Cómo se compara la cuenta.
    pub comparison: Comparison,
    /// Con qué número.
    pub value: u64,
}

/// Cómo se compara una cuenta con un número.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada una se llama como lo que es")]
pub enum Comparison {
    Equal,
    Greater,
    GreaterOrEqual,
    Less,
    LessOrEqual,
    /// Cada tantas veces.
    MultipleOf,
}

impl HitCondition {
    /// Si cuenta la vez que hace ese número.
    pub const fn is_met(self, count: u64) -> bool {
        match self.comparison {
            Comparison::Equal => count == self.value,
            Comparison::Greater => count > self.value,
            Comparison::GreaterOrEqual => count >= self.value,
            Comparison::Less => count < self.value,
            Comparison::LessOrEqual => count <= self.value,
            Comparison::MultipleOf => self.value > 0 && count.is_multiple_of(self.value),
        }
    }
}
