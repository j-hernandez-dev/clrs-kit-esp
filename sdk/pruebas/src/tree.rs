//! Escribe el árbol y los errores del SDK como los daba CLRS 3.0.0, para compararlos texto a texto.
//!
//! El árbol del SDK es más simple: el de la 3.0.0 guardaba un ciclo `para` como sus tres operaciones y
//! repetía el nombre de un método con el de su estructura. Aquí se escriben como entonces.

use std::fmt::Write;

use bytecode::number_text;
use catalogo::Library;
use clrsc::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, For, Function, Include, Name, Parameter,
    Program, Statement, StatementKind, Structure,
};
use clrsc::{DetailData, Error, Location, Phase};

use crate::json::quote;

/// Cómo se llama, dentro de un método, la estructura con la que se le llamó.
const RECEIVER: &str = "este";

/// El árbol, en JSON.
pub fn tree_json(program: &Program) -> String {
    node("Program", program.location)
        .list("includes", &program.includes, include)
        .list("structures", &program.structures, structure)
        .list("statements", &program.statements, statement)
        .end()
}

/// Si incluye otros archivos, y no sólo bibliotecas.
pub fn includes_files(program: &Program) -> bool {
    program
        .includes
        .iter()
        .any(|include| !Library::is_library(&include.path.text))
}

/// Los errores, en JSON.
pub fn errors_json(error: &Error) -> String {
    let (name, phase, code) = match error.phase {
        Phase::Lexical => ("LexicalError", "lexer", "CLRS_LEXICAL_ERROR"),
        Phase::Indentation => ("IndentationError", "indentation", "CLRS_INDENTATION_ERROR"),
        Phase::Syntax => ("ParserError", "parser", "CLRS_PARSER_ERROR"),
    };
    let details: Vec<_> = error
        .details
        .iter()
        .map(|detail| {
            let mut json = format!(
                "{{\"message\":{},\"location\":{}",
                quote(&detail.message),
                location(Some(detail.location))
            );

            if let DetailData::Indentation { actual, expected } = &detail.data {
                let expected: Vec<_> = expected.iter().map(u32::to_string).collect();

                write!(
                    json,
                    ",\"actualIndentation\":{actual},\"expectedIndentationLevels\":[{}]",
                    expected.join(",")
                )
                .expect("un texto siempre admite más");
            }
            json + "}"
        })
        .collect();

    format!(
        "[{{\"name\":\"{name}\",\"message\":{},\"phase\":\"{phase}\",\"code\":\"{code}\",\
         \"location\":{},\"diagnostics\":[{}]}}]",
        quote(&error.message),
        location(error.location),
        details.join(",")
    )
}

/// Un nodo a medio escribir.
struct Node(String);

fn node(kind: &str, place: Option<Location>) -> Node {
    Node(format!(
        "{{\"type\":\"{kind}\",\"location\":{}",
        location(place)
    ))
}

impl Node {
    fn field(mut self, name: &str, json: &str) -> Self {
        write!(self.0, ",\"{name}\":{json}").expect("un texto siempre admite más");
        self
    }

    fn list<T>(self, name: &str, items: &[T], write: impl Fn(&T) -> String) -> Self {
        let items: Vec<_> = items.iter().map(write).collect();

        self.field(name, &format!("[{}]", items.join(",")))
    }

    fn end(self) -> String {
        self.0 + "}"
    }
}

fn location(location: Option<Location>) -> String {
    location.map_or_else(
        || "null".to_owned(),
        |place| {
            format!(
                "{{\"startLine\":{},\"startColumn\":{},\"endLine\":{},\"endColumn\":{}}}",
                place.start_line, place.start_column, place.end_line, place.end_column
            )
        },
    )
}

fn include(include: &Include) -> String {
    let path = &include.path;

    node("Include", Some(include.location))
        .field("path", &text(&path.text, path.location))
        .end()
}

fn structure(structure: &Structure) -> String {
    node("StructureDeclaration", Some(structure.location))
        .field("identifier", &identifier(&structure.name))
        .list("fields", &structure.fields, |field| {
            node("StructureField", Some(field.location))
                .field("field", &field_name(&field.name))
                .field("valueType", &identifier(&field.value_type))
                .end()
        })
        .end()
}

fn statement(statement: &Statement) -> String {
    let start = |kind| node(kind, Some(statement.location));

    match &statement.kind {
        StatementKind::Assignment { target, value } => start("Assignment")
            .field("left", &expression(target))
            .field("right", &expression(value)),
        StatementKind::If {
            branches,
            otherwise,
        } => {
            let (condition, body) = &branches[0];

            start("IfStatement")
                .field("condition", &expression(condition))
                .field("thenBlock", &block(body))
                .list("elseIfBranches", &branches[1..], |(condition, body)| {
                    format!(
                        "{{\"condition\":{},\"block\":{}}}",
                        expression(condition),
                        block(body)
                    )
                })
                .field("elseBlock", &optional(otherwise.as_ref(), block))
        }
        StatementKind::While { condition, body } => start("WhileStatement")
            .field("condition", &expression(condition))
            .field("body", &block(body)),
        StatementKind::For(cycle) => for_loop(start("ForStatement"), cycle),
        StatementKind::Return(value) => {
            start("ReturnStatement").field("expression", &expression(value))
        }
        StatementKind::Read(places) => {
            start("ReadStatement").list("identifiers", places, expression)
        }
        StatementKind::Write(values) => {
            start("WriteStatement").list("expressions", values, expression)
        }
        StatementKind::Call(call) => return expression(call),
        StatementKind::Function(declared) => function(start("FunctionDeclaration"), declared),
    }
    .end()
}

/// Un ciclo se guardaba como tres operaciones: `i = 1`, `i <= n` e `i = i + 1`.
fn for_loop(start: Node, cycle: &For) -> Node {
    let variable = identifier(&cycle.variable);
    let binary = |operator, place, right: &str| {
        node("BinaryExpression", place)
            .field("operator", operator)
            .field("left", &variable)
            .field("right", right)
            .end()
    };
    let assignment = |place, right: &str| {
        node("Assignment", place)
            .field("left", &variable)
            .field("right", right)
            .end()
    };
    let limit = Some(cycle.limit.location);
    let change = cycle
        .step
        .as_ref()
        .map_or(limit, |step| Some(step.location));
    let step = cycle.step.as_ref().map_or_else(
        || node("NumberLiteral", limit).field("value", "1").end(),
        expression,
    );
    let (comparison, operator) = if cycle.is_descending {
        ("\">=\"", "\"-\"")
    } else {
        ("\"<=\"", "\"+\"")
    };

    start
        .field(
            "initializer",
            &assignment(Some(cycle.start.location), &expression(&cycle.start)),
        )
        .field(
            "condition",
            &binary(comparison, limit, &expression(&cycle.limit)),
        )
        .field(
            "increment",
            &assignment(change, &binary(operator, change, &step)),
        )
        .field("body", &block(&cycle.body))
        .field(
            "explicitStep",
            if cycle.step.is_some() {
                "true"
            } else {
                "false"
            },
        )
}

fn function(start: Node, function: &Function) -> Node {
    let (name, method) = match &function.structure {
        None => (function.name.clone(), None),
        Some(owner) => {
            let place = owner.location.to(function.name.location);
            let receiver = Parameter {
                location: owner.location,
                name: Name {
                    location: owner.location,
                    text: RECEIVER.to_owned(),
                },
                dimensions: 0,
            };

            (
                Name {
                    location: place,
                    text: format!("{}.{}", owner.text, function.name.text),
                },
                Some(
                    node("MethodHeader", Some(place))
                        .field("structure", &identifier(owner))
                        .field("name", &field_name(&function.name))
                        .field("receiver", &parameter(&receiver))
                        .end(),
                ),
            )
        }
    };

    start
        .field("identifier", &identifier(&name))
        .list("parameters", &function.parameters, parameter)
        .field("body", &block(&function.body))
        .field("method", method.as_deref().unwrap_or("null"))
}

fn parameter(parameter: &Parameter) -> String {
    node("Parameter", Some(parameter.location))
        .field("identifier", &identifier(&parameter.name))
        .list("dimensions", &vec![(); parameter.dimensions], |()| {
            "null".to_owned()
        })
        .end()
}

fn block(block: &Block) -> String {
    node("Block", Some(block.location))
        .list("statements", &block.statements, statement)
        .end()
}

fn expression(value: &Expression) -> String {
    let start = |kind| node(kind, Some(value.location));

    match &value.kind {
        ExpressionKind::Number {
            value,
            is_scientific,
        } => start(if *is_scientific {
            "ScientificLiteral"
        } else {
            "NumberLiteral"
        })
        .field("value", &number_text(*value)),
        ExpressionKind::Text(content) => return text(content, value.location),
        ExpressionKind::Boolean(value) => {
            start("BooleanLiteral").field("value", if *value { "\"TRUE\"" } else { "\"FALSE\"" })
        }
        ExpressionKind::Null => start("NullLiteral").field("value", "null"),
        ExpressionKind::Variable(name) => start("Identifier").field("name", &quote(name)),
        ExpressionKind::Array(elements) => {
            start("ArrayExpression").list("elements", elements, expression)
        }
        ExpressionKind::Index { name, indexes } => start("Access")
            .field("identifier", &identifier(name))
            .list("indexes", indexes, expression),
        ExpressionKind::Field {
            object,
            field,
            indexes,
        } => start("FieldAccess")
            .field("object", &expression(object))
            .field("field", &field_name(field))
            .list("indexes", indexes, expression),
        ExpressionKind::Call {
            function,
            arguments,
        } => start("FunctionCall")
            .field("identifier", &identifier(function))
            .list("arguments", arguments, expression),
        ExpressionKind::MethodCall {
            object,
            method,
            arguments,
        } => start("MethodCall")
            .field("object", &expression(object))
            .field("method", &field_name(method))
            .list("arguments", arguments, expression),
        ExpressionKind::Group(inside) => {
            start("GroupExpression").field("expression", &expression(inside))
        }
        ExpressionKind::Dereference(pointer) => {
            start("Dereference").field("pointer", &expression(pointer))
        }
        ExpressionKind::Not(operand) => start("LogicalNot")
            .field("operator", "\"!\"")
            .field("operand", &expression(operand)),
        ExpressionKind::Sign {
            is_negative,
            operand,
        } => start("UnaryExpression")
            .field("operator", if *is_negative { "\"-\"" } else { "\"+\"" })
            .field("operand", &expression(operand)),
        ExpressionKind::Binary {
            operator,
            left,
            right,
        } => {
            let (kind, symbol) = operation(*operator);

            start(kind)
                .field("operator", &quote(symbol))
                .field("left", &expression(left))
                .field("right", &expression(right))
        }
    }
    .end()
}

const fn operation(operator: BinaryOperator) -> (&'static str, &'static str) {
    let symbol = match operator {
        BinaryOperator::Or => return ("LogicalExpression", "||"),
        BinaryOperator::And => return ("LogicalExpression", "&&"),
        BinaryOperator::Equal => "==",
        BinaryOperator::NotEqual => "!=",
        BinaryOperator::LessThan => "<",
        BinaryOperator::GreaterThan => ">",
        BinaryOperator::LessOrEqual => "<=",
        BinaryOperator::GreaterOrEqual => ">=",
        BinaryOperator::Add => "+",
        BinaryOperator::Subtract => "-",
        BinaryOperator::Multiply => "*",
        BinaryOperator::Divide => "/",
        BinaryOperator::Modulo => "%",
        BinaryOperator::Power => "^",
    };

    ("BinaryExpression", symbol)
}

fn identifier(name: &Name) -> String {
    named("Identifier", name)
}

fn field_name(name: &Name) -> String {
    named("FieldName", name)
}

fn named(kind: &str, name: &Name) -> String {
    node(kind, Some(name.location))
        .field("name", &quote(&name.text))
        .end()
}

fn text(content: &str, place: Location) -> String {
    node("StringLiteral", Some(place))
        .field("value", &quote(content))
        .end()
}

fn optional<T>(value: Option<&T>, write: impl Fn(&T) -> String) -> String {
    value.map_or_else(|| "null".to_owned(), write)
}
