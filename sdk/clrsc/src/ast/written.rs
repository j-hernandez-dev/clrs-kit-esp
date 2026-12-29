//! Una expresión como se escribe en CLRS, para nombrarla en un mensaje.

use std::fmt::{self, Display, Write};

use catalogo::number_text;

use super::{BinaryOperator, Expression, ExpressionKind, Function};

impl Expression {
    /// La misma, sin los paréntesis que la rodean.
    pub fn without_groups(&self) -> &Self {
        let mut inside = self;

        while let ExpressionKind::Group(next) = &inside.kind {
            inside = next;
        }
        inside
    }
}

impl Function {
    /// Su nombre, con el de su estructura si es un método.
    pub fn full_name(&self) -> String {
        self.structure.as_ref().map_or_else(
            || self.name.text.clone(),
            |structure| format!("{}.{}", structure.text, self.name.text),
        )
    }
}

impl Display for Expression {
    fn fmt(&self, text: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.kind {
            ExpressionKind::Number { value, .. } => text.write_str(&number_text(*value)),
            ExpressionKind::Text(content) => write!(text, "\"{content}\""),
            ExpressionKind::Boolean(true) => text.write_str("VERDAD"),
            ExpressionKind::Boolean(false) => text.write_str("FALSO"),
            ExpressionKind::Null => text.write_str("NULO"),
            ExpressionKind::Variable(name) => text.write_str(name),
            ExpressionKind::Array(elements) => {
                text.write_char('[')?;
                write_list(text, elements)?;
                text.write_char(']')
            }
            ExpressionKind::Index { name, indexes } => {
                text.write_str(&name.text)?;
                write_indexes(text, indexes)
            }
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => {
                write!(text, "{object}.{}", field.text)?;
                write_indexes(text, indexes)
            }
            ExpressionKind::Call {
                function,
                arguments,
            } => write_call(text, &function.text, arguments),
            ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } => {
                write!(text, "{object}.")?;
                write_call(text, &method.text, arguments)
            }
            ExpressionKind::Group(inside) => write!(text, "({inside})"),
            ExpressionKind::Dereference(pointer) => write!(text, "*{pointer}"),
            ExpressionKind::Not(operand) => write!(text, "no {operand}"),
            ExpressionKind::Sign {
                is_negative,
                operand,
            } => write!(text, "{}{operand}", if *is_negative { '-' } else { '+' }),
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => write!(text, "{left} {} {right}", operator.symbol()),
        }
    }
}

fn write_call(text: &mut fmt::Formatter<'_>, name: &str, arguments: &[Expression]) -> fmt::Result {
    write!(text, "{name}(")?;
    write_list(text, arguments)?;
    text.write_char(')')
}

fn write_list(text: &mut fmt::Formatter<'_>, items: &[Expression]) -> fmt::Result {
    for (index, item) in items.iter().enumerate() {
        if index > 0 {
            text.write_str(", ")?;
        }
        write!(text, "{item}")?;
    }
    Ok(())
}

fn write_indexes(text: &mut fmt::Formatter<'_>, indexes: &[Expression]) -> fmt::Result {
    indexes
        .iter()
        .try_for_each(|index| write!(text, "[{index}]"))
}

impl BinaryOperator {
    /// Cómo se escribe.
    pub const fn symbol(self) -> &'static str {
        match self {
            Self::Or => "o",
            Self::And => "y",
            Self::Equal => "==",
            Self::NotEqual => "!=",
            Self::LessThan => "<",
            Self::GreaterThan => ">",
            Self::LessOrEqual => "<=",
            Self::GreaterOrEqual => ">=",
            Self::Add => "+",
            Self::Subtract => "-",
            Self::Multiply => "*",
            Self::Divide => "/",
            Self::Modulo => "%",
            Self::Power => "^",
        }
    }

    /// Si une dos condiciones: `y` u `o`.
    pub const fn is_logical(self) -> bool {
        matches!(self, Self::Or | Self::And)
    }

    /// Si compara dos valores.
    pub const fn is_comparison(self) -> bool {
        matches!(
            self,
            Self::Equal
                | Self::NotEqual
                | Self::LessThan
                | Self::GreaterThan
                | Self::LessOrEqual
                | Self::GreaterOrEqual
        )
    }
}
