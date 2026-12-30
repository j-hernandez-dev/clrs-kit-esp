//! Recorre el árbol de un programa, en el orden en que está escrito.

use clrsc::ast::{Block, Expression, ExpressionKind, Function, Statement, StatementKind};

/// Una instrucción y la función donde está.
pub type Placed<'a> = (&'a Statement, Option<&'a Function>);

/// Todas las instrucciones, también las que hay dentro de otras.
pub fn all_statements<'a>(statements: impl IntoIterator<Item = &'a Statement>) -> Vec<Placed<'a>> {
    let mut found = Vec::new();

    for statement in statements {
        visit(statement, None, &mut found);
    }
    found
}

fn visit<'a>(statement: &'a Statement, owner: Option<&'a Function>, found: &mut Vec<Placed<'a>>) {
    found.push((statement, owner));

    let inside = match &statement.kind {
        StatementKind::Function(function) => Some(&**function),
        _ => owner,
    };

    for block in blocks(statement) {
        for statement in &block.statements {
            visit(statement, inside, found);
        }
    }
}

/// Los bloques de una instrucción.
pub fn blocks(statement: &Statement) -> Vec<&Block> {
    match &statement.kind {
        StatementKind::If {
            branches,
            otherwise,
        } => branches
            .iter()
            .map(|(_, block)| block)
            .chain(otherwise)
            .collect(),
        StatementKind::While { body, .. } => vec![body],
        StatementKind::For(cycle) => vec![&cycle.body],
        StatementKind::Function(function) => vec![&function.body],
        _ => Vec::new(),
    }
}

/// Las expresiones de una instrucción, sin las de sus bloques.
pub fn expressions(statement: &Statement) -> Vec<&Expression> {
    match &statement.kind {
        StatementKind::Assignment { target, value } => vec![target, value],
        StatementKind::If { branches, .. } => {
            branches.iter().map(|(condition, _)| condition).collect()
        }
        StatementKind::While { condition, .. } => vec![condition],
        StatementKind::For(cycle) => [&cycle.start, &cycle.limit]
            .into_iter()
            .chain(&cycle.step)
            .collect(),
        StatementKind::Return(value) | StatementKind::Call(value) => vec![value],
        StatementKind::Read(values) | StatementKind::Write(values) => values.iter().collect(),
        StatementKind::Function(_) => Vec::new(),
    }
}

/// Las expresiones que hay directamente dentro de otra.
fn parts(expression: &Expression) -> Vec<&Expression> {
    match &expression.kind {
        ExpressionKind::Number { .. }
        | ExpressionKind::Text(_)
        | ExpressionKind::Boolean(_)
        | ExpressionKind::Null
        | ExpressionKind::Variable(_) => Vec::new(),
        ExpressionKind::Array(items)
        | ExpressionKind::Index { indexes: items, .. }
        | ExpressionKind::Call {
            arguments: items, ..
        } => items.iter().collect(),
        ExpressionKind::Field {
            object,
            indexes: items,
            ..
        }
        | ExpressionKind::MethodCall {
            object,
            arguments: items,
            ..
        } => std::iter::once(&**object).chain(items).collect(),
        ExpressionKind::Group(inside)
        | ExpressionKind::Dereference(inside)
        | ExpressionKind::Not(inside)
        | ExpressionKind::Sign {
            operand: inside, ..
        } => vec![inside],
        ExpressionKind::Binary { left, right, .. } => vec![left, right],
    }
}

/// Una expresión y todas las que hay dentro de ella.
pub fn with_parts(expression: &Expression) -> Vec<&Expression> {
    let mut found = vec![expression];
    let mut next = 0;

    while let Some(&current) = found.get(next) {
        found.extend(parts(current));
        next += 1;
    }
    found
}

/// Todas las expresiones de unas instrucciones, con la función donde está cada una.
pub fn all_expressions<'a>(
    statements: &[Placed<'a>],
) -> impl Iterator<Item = (&'a Expression, Option<&'a Function>)> {
    statements.iter().flat_map(|&(statement, owner)| {
        expressions(statement)
            .into_iter()
            .flat_map(with_parts)
            .map(move |expression| (expression, owner))
    })
}
