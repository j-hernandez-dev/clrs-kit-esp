//! Todo lo que las reglas revisan de un programa, reunido en un solo recorrido.

use std::collections::HashMap;

use super::symbols::{Names, SymbolId};
use crate::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, For, Function, Name, Statement,
    StatementKind,
};
use crate::location::Location;
use crate::program::Program;

/// Una expresión, con lo que la rodea.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Usage<'a> {
    pub expression: &'a Expression,
    pub parent: Parent<'a>,
    /// La función donde está.
    pub owner: Option<&'a Function>,
}

/// Dónde está una expresión.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Parent<'a> {
    /// Es una instrucción del nivel principal.
    Program,
    /// Es una instrucción dentro de un bloque.
    Block,
    /// Lo que va antes de un `=`.
    Target,
    /// Lo que recibe un `leer`.
    Read,
    /// Lo que muestra un `escribir`.
    Write,
    /// El índice de una variable.
    Index,
    /// El índice de un campo.
    FieldIndex,
    /// Lo que va antes del punto de un campo.
    FieldOwner,
    /// Lo que va antes del punto de un método.
    MethodOwner,
    /// Lo que recibe una función.
    Argument { function: &'a Name, position: usize },
    /// Un lado de una operación.
    Operand {
        operator: BinaryOperator,
        is_right: bool,
    },
    /// Lo que niega un `no`.
    Not,
    /// Lo que sigue a un `*`.
    Dereference,
    /// Cualquier otro sitio: una condición, un valor que se asigna, unos paréntesis…
    Other,
}

/// Algo que se guarda en una variable o en una de sus posiciones.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Stored<'a> {
    /// El lugar donde está el nombre de la variable.
    pub place: Location,
    /// Si va en una posición, como `A[i] = 1`.
    pub is_position: bool,
    pub value: Value<'a>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum Value<'a> {
    Expression(&'a Expression),
    /// Lo que se lee de la consola.
    Input,
    /// La variable de un `para`, más o menos su paso.
    Step(&'a For),
}

/// Lo que hay en un programa, cada cosa en el orden en que aparece.
#[derive(Debug, Default)]
pub(crate) struct Usages<'a> {
    /// Cada `x`, sin contar las que llevan índices.
    pub variables: Vec<Usage<'a>>,
    /// Cada `nombre[índice]`.
    pub indexed: Vec<Usage<'a>>,
    /// Cada `*p`.
    pub dereferences: Vec<Usage<'a>>,
    /// Cada `nodo.campo`.
    pub fields: Vec<Usage<'a>>,
    /// Cada llamada a una función.
    pub calls: Vec<Usage<'a>>,
    /// Cada llamada a un método.
    pub method_calls: Vec<Usage<'a>>,
    /// Las funciones declaradas, también los métodos.
    pub functions: Vec<&'a Function>,
    /// Lo que se guarda en cada variable.
    pub stored: Vec<Stored<'a>>,
    /// Cada `destino = valor`.
    pub assigned: Vec<(&'a Expression, &'a Expression)>,
    /// Lo que devuelve cada función.
    pub returned: Vec<(&'a Function, &'a Expression)>,
    /// Las funciones que leen de la consola.
    pub readers: Vec<&'a Function>,
}

impl<'a> Usages<'a> {
    /// Las declaraciones de cada función, por su símbolo.
    pub fn declarations(&self, names: &Names<'_>) -> HashMap<SymbolId, Vec<&'a Function>> {
        let mut declarations: HashMap<_, Vec<_>> = HashMap::new();

        for function in &self.functions {
            if let Some(symbol) = names.at(function.name.location) {
                declarations.entry(symbol).or_default().push(*function);
            }
        }
        declarations
    }

    pub fn collect(program: &'a Program) -> Self {
        let mut usages = Self::default();

        for statement in program.statements() {
            usages.statement(statement, None, Parent::Program);
        }
        usages
    }

    fn block(&mut self, block: &'a Block, owner: Option<&'a Function>) {
        for statement in &block.statements {
            self.statement(statement, owner, Parent::Block);
        }
    }

    fn statement(
        &mut self,
        statement: &'a Statement,
        owner: Option<&'a Function>,
        parent: Parent<'a>,
    ) {
        match &statement.kind {
            StatementKind::Assignment { target, value } => {
                self.store(target, Value::Expression(value));
                self.assigned.push((target, value));
                self.expression(target, Parent::Target, owner);
                self.expression(value, Parent::Other, owner);
            }
            StatementKind::If {
                branches,
                otherwise,
            } => {
                for (condition, block) in branches {
                    self.expression(condition, Parent::Other, owner);
                    self.block(block, owner);
                }
                if let Some(block) = otherwise {
                    self.block(block, owner);
                }
            }
            StatementKind::While { condition, body } => {
                self.expression(condition, Parent::Other, owner);
                self.block(body, owner);
            }
            StatementKind::For(cycle) => self.for_loop(cycle, owner),
            StatementKind::Return(value) => {
                if let Some(function) = owner {
                    self.returned.push((function, value));
                }
                self.expression(value, Parent::Other, owner);
            }
            StatementKind::Read(places) => {
                self.readers.extend(owner);
                for place in places {
                    self.store(place, Value::Input);
                    self.expression(place, Parent::Read, owner);
                }
            }
            StatementKind::Write(values) => self.expressions(values, Parent::Write, owner),
            StatementKind::Call(call) => self.expression(call, parent, owner),
            StatementKind::Function(function) => {
                self.functions.push(function);
                self.block(&function.body, Some(function));
            }
        }
    }

    fn for_loop(&mut self, cycle: &'a For, owner: Option<&'a Function>) {
        let operand = |operator| Parent::Operand {
            operator,
            is_right: true,
        };

        for value in [Value::Expression(&cycle.start), Value::Step(cycle)] {
            self.stored.push(Stored {
                place: cycle.variable.location,
                is_position: false,
                value,
            });
        }
        self.expression(&cycle.start, Parent::Other, owner);
        // El límite se compara con la variable, y el paso se le suma.
        self.expression(&cycle.limit, operand(BinaryOperator::LessOrEqual), owner);
        if let Some(step) = &cycle.step {
            self.expression(step, operand(BinaryOperator::Add), owner);
        }
        self.block(&cycle.body, owner);
    }

    fn store(&mut self, target: &'a Expression, value: Value<'a>) {
        let (place, is_position) = match &target.kind {
            ExpressionKind::Variable(_) => (target.location, false),
            ExpressionKind::Index { name, indexes } if indexes.len() == 1 => (name.location, true),
            _ => return,
        };

        self.stored.push(Stored {
            place,
            is_position,
            value,
        });
    }

    fn expressions(
        &mut self,
        values: &'a [Expression],
        parent: Parent<'a>,
        owner: Option<&'a Function>,
    ) {
        for value in values {
            self.expression(value, parent, owner);
        }
    }

    fn expression(
        &mut self,
        expression: &'a Expression,
        parent: Parent<'a>,
        owner: Option<&'a Function>,
    ) {
        let usage = Usage {
            expression,
            parent,
            owner,
        };

        match &expression.kind {
            ExpressionKind::Number { .. }
            | ExpressionKind::Text(_)
            | ExpressionKind::Boolean(_)
            | ExpressionKind::Null => {}
            ExpressionKind::Variable(_) => self.variables.push(usage),
            ExpressionKind::Array(elements) => self.expressions(elements, Parent::Other, owner),
            ExpressionKind::Index { indexes, .. } => {
                self.indexed.push(usage);
                self.expressions(indexes, Parent::Index, owner);
            }
            ExpressionKind::Field {
                object, indexes, ..
            } => {
                self.fields.push(usage);
                self.expression(object, Parent::FieldOwner, owner);
                self.expressions(indexes, Parent::FieldIndex, owner);
            }
            ExpressionKind::Call {
                function,
                arguments,
            } => {
                self.calls.push(usage);
                for (position, argument) in arguments.iter().enumerate() {
                    self.expression(argument, Parent::Argument { function, position }, owner);
                }
            }
            ExpressionKind::MethodCall {
                object, arguments, ..
            } => {
                self.method_calls.push(usage);
                self.expression(object, Parent::MethodOwner, owner);
                self.expressions(arguments, Parent::Other, owner);
            }
            ExpressionKind::Dereference(pointer) => {
                self.dereferences.push(usage);
                self.expression(pointer, Parent::Dereference, owner);
            }
            ExpressionKind::Group(inside)
            | ExpressionKind::Sign {
                operand: inside, ..
            } => self.expression(inside, Parent::Other, owner),
            ExpressionKind::Not(operand) => self.expression(operand, Parent::Not, owner),
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                for (side, is_right) in [(left, false), (right, true)] {
                    let parent = Parent::Operand {
                        operator: *operator,
                        is_right,
                    };

                    self.expression(side, parent, owner);
                }
            }
        }
    }
}
