//! Escribe el árbol del SDK como lo daba CLRS 3.0.0, para compararlos texto a texto.
//!
//! El árbol del SDK es más simple: el de la 3.0.0 guardaba un ciclo `para` como sus tres operaciones y
//! repetía el nombre de un método con el de su estructura. Aquí se escriben como entonces.

use std::fmt::Write;

use catalogo::{Library, RECEIVER, number_text};
use clrsc::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, File, For, Function, Include, Name,
    Parameter, Statement, StatementKind, Structure,
};
use clrsc::{Location, Program};

use crate::json::quote;

/// El árbol de un programa, en JSON.
pub fn program_json(program: &Program) -> String {
    let paths = paths_of(program);

    Writer { paths: &paths }.file(program.main(), program.structures(), program.statements())
}

/// El de unas líneas de un programa.
pub fn fragment_json(file: &File) -> String {
    Writer { paths: &[] }.file(file, file.structures.iter(), file.statements.iter())
}

/// La ruta de cada archivo. La 3.0.0 sólo decía en cuál está cada cosa si el programa incluye otros.
pub fn paths_of(program: &Program) -> Vec<String> {
    let includes_files = program
        .main()
        .includes
        .iter()
        .any(|include| !Library::is_library(&include.path.text));

    if includes_files {
        program.paths().map(str::to_owned).collect()
    } else {
        Vec::new()
    }
}
/// Un lugar, en JSON. Con más de un archivo, dice en cuál está.
pub fn location_json(location: Option<Location>, paths: &[String]) -> String {
    location.map_or_else(
        || "null".to_owned(),
        |place| {
            let file = paths
                .get(place.file.index())
                .map_or_else(String::new, |path| format!(",\"sourceId\":{}", quote(path)));

            format!(
                "{{\"startLine\":{},\"startColumn\":{},\"endLine\":{},\"endColumn\":{}{file}}}",
                place.start_line, place.start_column, place.end_line, place.end_column
            )
        },
    )
}

/// Escribe el árbol. `paths` está vacío si es de un solo archivo.
struct Writer<'a> {
    paths: &'a [String],
}

impl Writer<'_> {
    fn file<'a>(
        &self,
        main: &File,
        structures: impl Iterator<Item = &'a Structure>,
        statements: impl Iterator<Item = &'a Statement>,
    ) -> String {
        self.node("Program", main.location)
            .list("includes", &main.includes, |item| self.include(item))
            .list("structures", structures, |item| self.structure(item))
            .list("statements", statements, |item| self.statement(item))
            .end()
    }
}

/// Un nodo a medio escribir.
struct Node(String);

impl Node {
    fn field(mut self, name: &str, json: &str) -> Self {
        write!(self.0, ",\"{name}\":{json}").expect("un texto siempre admite más");
        self
    }

    fn list<T>(
        self,
        name: &str,
        items: impl IntoIterator<Item = T>,
        write: impl Fn(T) -> String,
    ) -> Self {
        let items: Vec<_> = items.into_iter().map(write).collect();

        self.field(name, &format!("[{}]", items.join(",")))
    }

    fn end(self) -> String {
        self.0 + "}"
    }
}

impl Writer<'_> {
    fn node(&self, kind: &str, place: Option<Location>) -> Node {
        Node(format!(
            "{{\"type\":\"{kind}\",\"location\":{}",
            location_json(place, self.paths)
        ))
    }

    fn include(&self, include: &Include) -> String {
        let path = &include.path;

        self.node("Include", Some(include.location))
            .field("path", &self.text(&path.text, path.location))
            .end()
    }

    fn structure(&self, structure: &Structure) -> String {
        self.node("StructureDeclaration", Some(structure.location))
            .field("identifier", &self.identifier(&structure.name))
            .list("fields", &structure.fields, |field| {
                self.node("StructureField", Some(field.location))
                    .field("field", &self.field_name(&field.name))
                    .field("valueType", &self.identifier(&field.value_type))
                    .end()
            })
            .end()
    }

    fn statement(&self, statement: &Statement) -> String {
        let start = |kind| self.node(kind, Some(statement.location));

        match &statement.kind {
            StatementKind::Assignment { target, value } => start("Assignment")
                .field("left", &self.expression(target))
                .field("right", &self.expression(value)),
            StatementKind::If {
                branches,
                otherwise,
            } => {
                let (condition, body) = &branches[0];

                start("IfStatement")
                    .field("condition", &self.expression(condition))
                    .field("thenBlock", &self.block(body))
                    .list("elseIfBranches", &branches[1..], |(condition, body)| {
                        format!(
                            "{{\"condition\":{},\"block\":{}}}",
                            self.expression(condition),
                            self.block(body)
                        )
                    })
                    .field(
                        "elseBlock",
                        &optional(otherwise.as_ref(), |item| self.block(item)),
                    )
            }
            StatementKind::While { condition, body } => start("WhileStatement")
                .field("condition", &self.expression(condition))
                .field("body", &self.block(body)),
            StatementKind::For(cycle) => self.for_loop(start("ForStatement"), cycle),
            StatementKind::Return(value) => {
                start("ReturnStatement").field("expression", &self.expression(value))
            }
            StatementKind::Read(places) => {
                start("ReadStatement").list("identifiers", places, |item| self.expression(item))
            }
            StatementKind::Write(values) => {
                start("WriteStatement").list("expressions", values, |item| self.expression(item))
            }
            StatementKind::Call(call) => return self.expression(call),
            StatementKind::Function(declared) => {
                self.function(start("FunctionDeclaration"), declared)
            }
        }
        .end()
    }

    /// Un ciclo se guardaba como tres operaciones: `i = 1`, `i <= n` e `i = i + 1`.
    fn for_loop(&self, start: Node, cycle: &For) -> Node {
        let variable = self.identifier(&cycle.variable);
        let binary = |operator, place, right: &str| {
            self.node("BinaryExpression", place)
                .field("operator", operator)
                .field("left", &variable)
                .field("right", right)
                .end()
        };
        let assignment = |place, right: &str| {
            self.node("Assignment", place)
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
            || self.node("NumberLiteral", limit).field("value", "1").end(),
            |item| self.expression(item),
        );
        let (comparison, operator) = if cycle.is_descending {
            ("\">=\"", "\"-\"")
        } else {
            ("\"<=\"", "\"+\"")
        };

        start
            .field(
                "initializer",
                &assignment(Some(cycle.start.location), &self.expression(&cycle.start)),
            )
            .field(
                "condition",
                &binary(comparison, limit, &self.expression(&cycle.limit)),
            )
            .field(
                "increment",
                &assignment(change, &binary(operator, change, &step)),
            )
            .field("body", &self.block(&cycle.body))
            .field(
                "explicitStep",
                if cycle.step.is_some() {
                    "true"
                } else {
                    "false"
                },
            )
    }

    fn function(&self, start: Node, function: &Function) -> Node {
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
                        self.node("MethodHeader", Some(place))
                            .field("structure", &self.identifier(owner))
                            .field("name", &self.field_name(&function.name))
                            .field("receiver", &self.parameter(&receiver))
                            .end(),
                    ),
                )
            }
        };

        start
            .field("identifier", &self.identifier(&name))
            .list("parameters", &function.parameters, |item| {
                self.parameter(item)
            })
            .field("body", &self.block(&function.body))
            .field("method", method.as_deref().unwrap_or("null"))
    }

    fn parameter(&self, parameter: &Parameter) -> String {
        self.node("Parameter", Some(parameter.location))
            .field("identifier", &self.identifier(&parameter.name))
            .list("dimensions", &vec![(); parameter.dimensions], |()| {
                "null".to_owned()
            })
            .end()
    }

    fn block(&self, block: &Block) -> String {
        self.node("Block", Some(block.location))
            .list("statements", &block.statements, |item| self.statement(item))
            .end()
    }

    fn expression(&self, value: &Expression) -> String {
        let start = |kind| self.node(kind, Some(value.location));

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
            ExpressionKind::Text(content) => return self.text(content, value.location),
            ExpressionKind::Boolean(value) => start("BooleanLiteral")
                .field("value", if *value { "\"TRUE\"" } else { "\"FALSE\"" }),
            ExpressionKind::Null => start("NullLiteral").field("value", "null"),
            ExpressionKind::Variable(name) => start("Identifier").field("name", &quote(name)),
            ExpressionKind::Array(elements) => {
                start("ArrayExpression").list("elements", elements, |item| self.expression(item))
            }
            ExpressionKind::Index { name, indexes } => start("Access")
                .field("identifier", &self.identifier(name))
                .list("indexes", indexes, |item| self.expression(item)),
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => start("FieldAccess")
                .field("object", &self.expression(object))
                .field("field", &self.field_name(field))
                .list("indexes", indexes, |item| self.expression(item)),
            ExpressionKind::Call {
                function,
                arguments,
            } => start("FunctionCall")
                .field("identifier", &self.identifier(function))
                .list("arguments", arguments, |item| self.expression(item)),
            ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } => start("MethodCall")
                .field("object", &self.expression(object))
                .field("method", &self.field_name(method))
                .list("arguments", arguments, |item| self.expression(item)),
            ExpressionKind::Group(inside) => {
                start("GroupExpression").field("expression", &self.expression(inside))
            }
            ExpressionKind::Dereference(pointer) => {
                start("Dereference").field("pointer", &self.expression(pointer))
            }
            ExpressionKind::Not(operand) => start("LogicalNot")
                .field("operator", "\"!\"")
                .field("operand", &self.expression(operand)),
            ExpressionKind::Sign {
                is_negative,
                operand,
            } => start("UnaryExpression")
                .field("operator", if *is_negative { "\"-\"" } else { "\"+\"" })
                .field("operand", &self.expression(operand)),
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                let (kind, symbol) = operation(*operator);

                start(kind)
                    .field("operator", &quote(symbol))
                    .field("left", &self.expression(left))
                    .field("right", &self.expression(right))
            }
        }
        .end()
    }

    fn identifier(&self, name: &Name) -> String {
        self.named("Identifier", name)
    }

    fn field_name(&self, name: &Name) -> String {
        self.named("FieldName", name)
    }

    fn named(&self, kind: &str, name: &Name) -> String {
        self.node(kind, Some(name.location))
            .field("name", &quote(&name.text))
            .end()
    }

    fn text(&self, content: &str, place: Location) -> String {
        self.node("StringLiteral", Some(place))
            .field("value", &quote(content))
            .end()
    }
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

fn optional<T>(value: Option<&T>, write: impl Fn(&T) -> String) -> String {
    value.map_or_else(|| "null".to_owned(), write)
}
