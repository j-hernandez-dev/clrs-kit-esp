//! Las expresiones, de la operación que se hace al final a la que se hace primero:
//!
//! ```text
//! expresion     ::= y { "o" y }
//! y             ::= no { "y" no }
//! no            ::= "no" no | comparacion
//! comparacion   ::= suma [ ( "==" | "!=" | "<" | ">" | "<=" | ">=" ) suma ]
//! suma          ::= producto { ( "+" | "-" ) producto }
//! producto      ::= signo { ( "*" | "/" | "%" ) signo }
//! signo         ::= ( "-" | "+" ) signo | potencia
//! potencia      ::= ( desreferencia | acceso ) [ "^" signo ]
//! desreferencia ::= "*" ( desreferencia | acceso )
//! acceso        ::= ( nombre { indice } | primario ) { seleccion }
//! seleccion     ::= "." nombre ( argumentos | { indice } )
//! indice        ::= "[" expresion "]"
//! argumentos    ::= "(" [ expresion { "," expresion } ] ")"
//! primario      ::= numero | cadena | "VERDAD" | "FALSO" | "NULO" | nombre argumentos | nombre
//!                 | "[" [ expresion { "," expresion } ] "]" | "(" expresion ")"
//! destino       ::= desreferencia | nombre { indice } { seleccion }
//!                 | ( nombre argumentos | "(" expresion ")" ) seleccion { seleccion }
//! ```

use super::{Parsed, Parser, Rule};
use crate::ast::{BinaryOperator, Expression, ExpressionKind, Name};
use crate::location::Location;
use crate::tokens::Kind;

/// Lo que puede empezar una expresión.
pub(crate) const EXPRESSION: &[Kind] = &[
    Kind::Not,
    Kind::Minus,
    Kind::Plus,
    Kind::Multiply,
    Kind::Scientific,
    Kind::Number,
    Kind::Text,
    Kind::True,
    Kind::False,
    Kind::Null,
    Kind::LBracket,
    Kind::Identifier,
    Kind::LParen,
];
/// Lo que puede empezar un valor con signo, uno sin él y uno que no sea `*p`.
const SIGNED: &[Kind] = EXPRESSION.split_at(1).1;
const UNSIGNED: &[Kind] = EXPRESSION.split_at(3).1;
pub(super) const PRIMARY: &[Kind] = EXPRESSION.split_at(4).1;

/// Lo que puede ir después de un valor.
const AFTER_VALUE: &[Kind] = &[
    Kind::LBracket,
    Kind::Dot,
    Kind::Power,
    Kind::Multiply,
    Kind::Divide,
    Kind::Mod,
    Kind::Plus,
    Kind::Minus,
    Kind::Equal,
    Kind::NotEqual,
    Kind::LessThan,
    Kind::GreaterThan,
    Kind::LessOrEqual,
    Kind::GreaterOrEqual,
    Kind::And,
    Kind::Or,
];

/// Qué operaciones se hacen antes. Las de un nivel mayor van primero.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Level {
    Or,
    And,
    Not,
    Comparison,
    Sum,
    Product,
    Sign,
}

impl Level {
    const fn next(self) -> Self {
        match self {
            Self::Or => Self::And,
            Self::And => Self::Not,
            Self::Not => Self::Comparison,
            Self::Comparison => Self::Sum,
            Self::Sum => Self::Product,
            Self::Product | Self::Sign => Self::Sign,
        }
    }
}

const fn operation(kind: Kind) -> Option<(BinaryOperator, Level)> {
    Some(match kind {
        Kind::Or => (BinaryOperator::Or, Level::Or),
        Kind::And => (BinaryOperator::And, Level::And),
        Kind::Equal => (BinaryOperator::Equal, Level::Comparison),
        Kind::NotEqual => (BinaryOperator::NotEqual, Level::Comparison),
        Kind::LessThan => (BinaryOperator::LessThan, Level::Comparison),
        Kind::GreaterThan => (BinaryOperator::GreaterThan, Level::Comparison),
        Kind::LessOrEqual => (BinaryOperator::LessOrEqual, Level::Comparison),
        Kind::GreaterOrEqual => (BinaryOperator::GreaterOrEqual, Level::Comparison),
        Kind::Plus => (BinaryOperator::Add, Level::Sum),
        Kind::Minus => (BinaryOperator::Subtract, Level::Sum),
        Kind::Multiply => (BinaryOperator::Multiply, Level::Product),
        Kind::Divide => (BinaryOperator::Divide, Level::Product),
        Kind::Mod => (BinaryOperator::Modulo, Level::Product),
        _ => return None,
    })
}

impl Parser<'_> {
    pub(super) fn expression(&mut self) -> Parsed<Expression> {
        self.operations(Level::Or)
    }

    /// Un valor y las operaciones que le siguen, si se hacen después de las de `lowest`.
    fn operations(&mut self, lowest: Level) -> Parsed<Expression> {
        let level = self.level;
        let mut highest = Level::Product;

        self.enter()?;
        let mut left = if lowest > Level::Not {
            self.signed(SIGNED)?
        } else if self.peek(0) == Kind::Not {
            let start = self.advance().location;
            let operand = self.operations(Level::Not)?;

            // «no» abarca toda la comparación que le sigue.
            highest = Level::And;
            self.expression_since(start, ExpressionKind::Not(Box::new(operand)))
        } else {
            self.signed(EXPRESSION)?
        };

        while let Some((operator, level)) = operation(self.peek(0))
            && (lowest..=highest).contains(&level)
        {
            self.advance();
            // La operación siguiente contiene a esta.
            self.enter()?;
            let right = self.operations(level.next())?;

            // Las comparaciones no se encadenan.
            highest = if level == Level::Comparison {
                Level::And
            } else {
                level
            };
            left = Expression {
                location: left.location.to(right.location),
                kind: ExpressionKind::Binary {
                    operator,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }

        self.level = level;
        Ok(left)
    }

    /// Un valor, con los signos que lleve delante. `expected` es lo que cabía en su lugar.
    fn signed(&mut self, expected: &[Kind]) -> Parsed<Expression> {
        if !self.is(&[Kind::Minus, Kind::Plus]) {
            return self.power(expected);
        }

        let sign = self.advance();

        self.enter()?;
        let operand = self.signed(SIGNED)?;

        self.level -= 1;
        Ok(self.expression_since(
            sign.location,
            ExpressionKind::Sign {
                is_negative: sign.kind == Kind::Minus,
                operand: Box::new(operand),
            },
        ))
    }

    /// Asocia por la derecha, y un signo delante de la base se aplica después: `-2 ^ 2` es `-4`.
    fn power(&mut self, expected: &[Kind]) -> Parsed<Expression> {
        let base = self.unsigned(expected)?;

        if !self.take(Kind::Power) {
            return Ok(base);
        }

        self.enter()?;
        let exponent = self.signed(SIGNED)?;

        self.level -= 1;
        Ok(Expression {
            location: base.location.to(exponent.location),
            kind: ExpressionKind::Binary {
                operator: BinaryOperator::Power,
                left: Box::new(base),
                right: Box::new(exponent),
            },
        })
    }

    fn unsigned(&mut self, expected: &[Kind]) -> Parsed<Expression> {
        if self.peek(0) == Kind::Multiply {
            self.dereference()
        } else if self.is(PRIMARY) {
            self.access()
        } else {
            self.fail(0, expected, Rule::Other)
        }
    }

    fn dereference(&mut self) -> Parsed<Expression> {
        let start = self.advance().location;

        self.enter()?;
        let pointer = self.unsigned(UNSIGNED)?;

        self.level -= 1;
        Ok(self.expression_since(start, ExpressionKind::Dereference(Box::new(pointer))))
    }

    fn access(&mut self) -> Parsed<Expression> {
        let owner = self.owner()?;

        self.selections(owner)
    }

    /// `p.Mostrar()`, `nodos[2].Mostrar()` o `Crear().Mostrar()` como instrucción.
    pub(super) fn method_call(&mut self) -> Parsed<Expression> {
        let owner = self.owner()?;

        if self.peek(0) != Kind::Dot {
            return self.fail(0, &[Kind::Dot], Rule::Other);
        }
        self.selections(owner)
    }

    /// Lo que va antes del primer punto. Sólo un nombre admite índices.
    fn owner(&mut self) -> Parsed<Expression> {
        if self.starts_with(&[Kind::Identifier, Kind::LBracket]) {
            self.indexed_name()
        } else {
            if self.peek(0).opens_group() {
                self.check_group_start()?;
            }
            self.primary()
        }
    }

    /// Los dos símbolos que siguen a un paréntesis o un corchete pueden no empezar nada.
    pub(super) fn check_group_start(&self) -> Parsed<()> {
        let is_array = self.peek(0) == Kind::LBracket;
        let closing: &[Kind] = if is_array {
            &[Kind::RBracket]
        } else {
            &[Kind::RParen]
        };
        let or_closed = |kinds: &[Kind]| [kinds, closing].concat();
        let after_value = |first: &[Kind]| {
            let separator: &[Kind] = if is_array { &[Kind::Comma] } else { &[] };

            [first, AFTER_VALUE, separator, closing].concat()
        };
        let second = if is_array {
            or_closed(EXPRESSION)
        } else {
            EXPRESSION.to_vec()
        };
        let third = match self.peek(1) {
            Kind::RBracket if is_array => return Ok(()),
            Kind::Not | Kind::LParen => EXPRESSION.to_vec(),
            Kind::Minus | Kind::Plus => SIGNED.to_vec(),
            Kind::Multiply => UNSIGNED.to_vec(),
            Kind::LBracket => [EXPRESSION, &[Kind::RBracket]].concat(),
            Kind::Identifier => after_value(&[Kind::LParen]),
            kind if PRIMARY.contains(&kind) => after_value(&[]),
            _ => return self.fail(1, &second, Rule::Other),
        };

        self.check_third(&third)
    }

    /// Los `.campo` y `.Metodo()` que siguen a un valor: cada uno se lee de lo anterior.
    fn selections(&mut self, owner: Expression) -> Parsed<Expression> {
        let level = self.level;
        let mut object = owner;

        while self.take(Kind::Dot) {
            self.enter()?;
            let start = object.location;
            let name = self.name(Rule::Other)?;
            let kind = if self.peek(0) == Kind::LParen {
                ExpressionKind::MethodCall {
                    object: Box::new(object),
                    method: name,
                    arguments: self.arguments()?,
                }
            } else {
                ExpressionKind::Field {
                    object: Box::new(object),
                    field: name,
                    indexes: self.indexes()?,
                }
            };

            object = self.expression_since(start, kind);
        }

        self.level = level;
        Ok(object)
    }

    /// Donde se guarda un valor.
    pub(super) fn place(&mut self) -> Parsed<Expression> {
        let owner = match (self.peek(0), self.peek(1)) {
            (Kind::Multiply, _) => return self.dereference(),
            (Kind::Identifier, Kind::LParen) => self.call()?,
            (Kind::LParen, _) => self.group()?,
            (Kind::Identifier, _) => self.indexed_name()?,
            _ => {
                return self.fail(
                    0,
                    &[Kind::Multiply, Kind::LParen, Kind::Identifier],
                    Rule::Place,
                );
            }
        };
        let place = self.selections(owner)?;

        // Lo que da una llamada, o un paréntesis, no es un sitio donde guardar nada: falta su campo.
        if self.kind_at(self.position - 1) == Kind::RParen {
            return self.fail(0, &[Kind::Dot], Rule::Place);
        }
        Ok(place)
    }

    /// `x`, o `matriz[i][j]` si lleva índices.
    fn indexed_name(&mut self) -> Parsed<Expression> {
        let name = self.name(Rule::Other)?;
        let start = name.location;
        let indexes = self.indexes()?;

        Ok(if indexes.is_empty() {
            variable(name)
        } else {
            self.expression_since(start, ExpressionKind::Index { name, indexes })
        })
    }

    fn indexes(&mut self) -> Parsed<Vec<Expression>> {
        let mut indexes = Vec::new();

        while self.take(Kind::LBracket) {
            indexes.push(self.expression()?);
            self.expect(Kind::RBracket, Rule::Other)?;
        }
        Ok(indexes)
    }

    pub(super) fn call(&mut self) -> Parsed<Expression> {
        let function = self.name(Rule::Other)?;
        let start = function.location;
        let arguments = self.arguments()?;

        Ok(self.expression_since(
            start,
            ExpressionKind::Call {
                function,
                arguments,
            },
        ))
    }

    fn arguments(&mut self) -> Parsed<Vec<Expression>> {
        self.expect(Kind::LParen, Rule::Other)?;
        self.values(Kind::RParen)
    }

    /// Los valores separados por comas que hay hasta un cierre, que también lee.
    fn values(&mut self, closing: Kind) -> Parsed<Vec<Expression>> {
        let values = if self.is(EXPRESSION) {
            self.list(Self::expression)?
        } else {
            Vec::new()
        };

        self.expect(closing, Rule::Other)?;
        Ok(values)
    }

    fn group(&mut self) -> Parsed<Expression> {
        let start = self.advance().location;
        let inside = self.expression()?;

        self.expect(Kind::RParen, Rule::Other)?;
        Ok(self.expression_since(start, ExpressionKind::Group(Box::new(inside))))
    }

    fn primary(&mut self) -> Parsed<Expression> {
        match (self.peek(0), self.peek(1)) {
            (Kind::LParen, _) => return self.group(),
            (Kind::Identifier, Kind::LParen) => return self.call(),
            (first, _) if !PRIMARY.contains(&first) => return self.fail(0, PRIMARY, Rule::Other),
            _ => {}
        }

        let token = self.advance();
        let text = token.text(self.source);
        let kind = match token.kind {
            Kind::Number | Kind::Scientific => {
                let value = text.parse().unwrap_or(f64::INFINITY);

                if value == f64::INFINITY {
                    self.numbers_out_of_range.push(token.location);
                }
                ExpressionKind::Number {
                    value,
                    is_scientific: token.kind == Kind::Scientific,
                }
            }
            Kind::Text => ExpressionKind::Text(text[1..text.len() - 1].to_owned()),
            Kind::True => ExpressionKind::Boolean(true),
            Kind::False => ExpressionKind::Boolean(false),
            Kind::Null => ExpressionKind::Null,
            Kind::LBracket => ExpressionKind::Array(self.values(Kind::RBracket)?),
            _ => return Ok(variable(self.name_of(token))),
        };

        Ok(self.expression_since(token.location, kind))
    }

    /// Una expresión que termina en el último símbolo leído.
    fn expression_since(&self, start: Location, kind: ExpressionKind) -> Expression {
        Expression {
            location: self.since(start),
            kind,
        }
    }
}

fn variable(name: Name) -> Expression {
    Expression {
        location: name.location,
        kind: ExpressionKind::Variable(name.text),
    }
}
