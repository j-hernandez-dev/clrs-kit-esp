//! El árbol de un programa en JSON, con la misma forma que en la 3.0.0: es la que usan los diagramas y la complejidad.
//!
//! El árbol del SDK es más simple: el de la 3.0.0 guardaba un ciclo `para` como sus tres operaciones y repetía el nombre de un
//! método con el de su estructura. Aquí se escriben como entonces.
//!
//! Un árbol ocupa mucho más que su programa, así que se escribe de una vez, sin componerlo por partes.

use std::fmt::Write;

use catalogo::{Library, RECEIVER, number_text};
use clrsc::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, File, For, Function, Include, Name,
    Parameter, Statement, StatementKind, Structure,
};
use clrsc::{Location, Program};

use crate::json::{Object, quote};

/// El árbol de un programa, en JSON.
pub fn program_json(program: &Program) -> String {
    Writer::new(&paths_of(program)).file(program.main(), program.structures(), program.statements())
}

/// El de cada archivo de un programa, con su ruta y el nombre con el que se conoce desde el principal. `null`, si tiene un error de
/// sintaxis.
pub fn files_json(program: &Program, paths: &[String]) -> Vec<String> {
    program
        .files()
        .map(|(id, path)| {
            let tree = program.tree(id).map_or_else(
                || "null".to_owned(),
                |file| {
                    Writer::new(paths).file(file, file.structures.iter(), file.statements.iter())
                },
            );

            Object::new()
                .text("path", path)
                .text("name", &program.name(id))
                .field("tree", tree)
                .end()
        })
        .collect()
}

/// El de unas líneas de un programa.
pub fn fragment_json(file: &File) -> String {
    Writer::new(&[]).file(file, file.structures.iter(), file.statements.iter())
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
    let mut writer = Writer::new(paths);

    writer.location(location);
    writer.written
}

/// Escribe el árbol.
struct Writer {
    written: String,
    /// La ruta de cada archivo, entre comillas. Vacío, si es uno solo.
    paths: Vec<String>,
}

impl Writer {
    fn new(paths: &[String]) -> Self {
        Self {
            written: String::new(),
            paths: paths.iter().map(|path| quote(path)).collect(),
        }
    }

    fn file<'a>(
        mut self,
        main: &File,
        structures: impl Iterator<Item = &'a Structure>,
        statements: impl Iterator<Item = &'a Statement>,
    ) -> String {
        self.node("Program", main.location, |tree| {
            tree.list("includes", &main.includes, Self::include);
            tree.list("structures", structures, Self::structure);
            tree.list("statements", statements, Self::statement);
        });
        self.written
    }

    // ---- Lo que tienen todos los nodos

    /// Un nodo, con lo que añade `fields`.
    fn node(&mut self, kind: &str, place: Option<Location>, fields: impl FnOnce(&mut Self)) {
        self.written.push_str("{\"type\":\"");
        self.written.push_str(kind);
        self.written.push_str("\",\"location\":");
        self.location(place);
        fields(self);
        self.written.push('}');
    }

    fn location(&mut self, location: Option<Location>) {
        let Some(place) = location else {
            self.written.push_str("null");
            return;
        };

        write!(
            self.written,
            "{{\"startLine\":{},\"startColumn\":{},\"endLine\":{},\"endColumn\":{}",
            place.start_line, place.start_column, place.end_line, place.end_column
        )
        .expect("un texto siempre admite más");
        if let Some(path) = self.paths.get(place.file.index()) {
            self.written.push_str(",\"sourceId\":");
            self.written.push_str(path);
        }
        self.written.push('}');
    }

    /// Una clave más y su valor.
    fn field(&mut self, name: &str, value: impl FnOnce(&mut Self)) {
        self.written.push_str(",\"");
        self.written.push_str(name);
        self.written.push_str("\":");
        value(self);
    }

    /// Una clave más y un valor que ya es JSON.
    fn plain(&mut self, name: &str, json: &str) {
        self.field(name, |tree| tree.written.push_str(json));
    }

    fn list<T>(
        &mut self,
        name: &str,
        items: impl IntoIterator<Item = T>,
        write: impl Fn(&mut Self, T),
    ) {
        self.field(name, |tree| {
            tree.written.push('[');
            for (index, item) in items.into_iter().enumerate() {
                if index > 0 {
                    tree.written.push(',');
                }
                write(tree, item);
            }
            tree.written.push(']');
        });
    }

    // ---- Los nodos

    fn include(&mut self, include: &Include) {
        self.node("Include", Some(include.location), |tree| {
            tree.field("path", |tree| {
                tree.text(&include.path.text, include.path.location);
            });
        });
    }

    fn structure(&mut self, structure: &Structure) {
        self.node("StructureDeclaration", Some(structure.location), |tree| {
            tree.field("identifier", |tree| tree.identifier(&structure.name));
            tree.list("fields", &structure.fields, |tree, field| {
                tree.node("StructureField", Some(field.location), |tree| {
                    tree.field("field", |tree| tree.field_name(&field.name));
                    tree.field("valueType", |tree| tree.identifier(&field.value_type));
                });
            });
        });
    }

    fn statement(&mut self, statement: &Statement) {
        let place = Some(statement.location);

        match &statement.kind {
            StatementKind::Assignment { target, value } => self.node("Assignment", place, |tree| {
                tree.field("left", |tree| tree.expression(target));
                tree.field("right", |tree| tree.expression(value));
            }),
            StatementKind::If {
                branches,
                otherwise,
            } => {
                let (condition, body) = &branches[0];

                self.node("IfStatement", place, |tree| {
                    tree.field("condition", |tree| tree.expression(condition));
                    tree.field("thenBlock", |tree| tree.block(body));
                    tree.list(
                        "elseIfBranches",
                        &branches[1..],
                        |tree, (condition, body)| {
                            tree.written.push_str("{\"condition\":");
                            tree.expression(condition);
                            tree.field("block", |tree| tree.block(body));
                            tree.written.push('}');
                        },
                    );
                    match otherwise {
                        Some(block) => tree.field("elseBlock", |tree| tree.block(block)),
                        None => tree.plain("elseBlock", "null"),
                    }
                });
            }
            StatementKind::While { condition, body } => {
                self.node("WhileStatement", place, |tree| {
                    tree.field("condition", |tree| tree.expression(condition));
                    tree.field("body", |tree| tree.block(body));
                });
            }
            StatementKind::For(cycle) => {
                self.node("ForStatement", place, |tree| tree.for_loop(cycle));
            }
            StatementKind::Return(value) => self.node("ReturnStatement", place, |tree| {
                tree.field("expression", |tree| tree.expression(value));
            }),
            StatementKind::Read(places) => self.node("ReadStatement", place, |tree| {
                tree.list("identifiers", places, Self::expression);
            }),
            StatementKind::Write(values) => self.node("WriteStatement", place, |tree| {
                tree.list("expressions", values, Self::expression);
            }),
            StatementKind::Call(call) => self.expression(call),
            StatementKind::Function(declared) => {
                self.node("FunctionDeclaration", place, |tree| tree.function(declared));
            }
        }
    }

    /// Un ciclo se guardaba como tres operaciones: `i = 1`, `i <= n` e `i = i + 1`.
    fn for_loop(&mut self, cycle: &For) {
        let limit = Some(cycle.limit.location);
        let change = cycle
            .step
            .as_ref()
            .map_or(limit, |step| Some(step.location));
        let (comparison, operator) = if cycle.is_descending {
            (">=", "-")
        } else {
            ("<=", "+")
        };

        self.field("initializer", |tree| {
            tree.change(cycle, Some(cycle.start.location), |tree| {
                tree.expression(&cycle.start);
            });
        });
        self.field("condition", |tree| {
            tree.compute(cycle, comparison, limit, |tree| {
                tree.expression(&cycle.limit)
            });
        });
        self.field("increment", |tree| {
            tree.change(cycle, change, |tree| {
                tree.compute(cycle, operator, change, |tree| match &cycle.step {
                    Some(step) => tree.expression(step),
                    None => tree.node("NumberLiteral", limit, |tree| tree.plain("value", "1")),
                });
            });
        });
        self.field("body", |tree| tree.block(&cycle.body));
        self.plain(
            "explicitStep",
            if cycle.step.is_some() {
                "true"
            } else {
                "false"
            },
        );
    }

    /// La variable de un ciclo, a la que se da un valor.
    fn change(&mut self, cycle: &For, place: Option<Location>, value: impl FnOnce(&mut Self)) {
        self.node("Assignment", place, |tree| {
            tree.field("left", |tree| tree.identifier(&cycle.variable));
            tree.field("right", value);
        });
    }

    /// La variable de un ciclo, con otro valor.
    fn compute(
        &mut self,
        cycle: &For,
        operator: &str,
        place: Option<Location>,
        value: impl FnOnce(&mut Self),
    ) {
        self.node("BinaryExpression", place, |tree| {
            tree.plain("operator", &quote(operator));
            tree.field("left", |tree| tree.identifier(&cycle.variable));
            tree.field("right", value);
        });
    }

    fn function(&mut self, function: &Function) {
        let place = function
            .structure
            .as_ref()
            .map_or(function.name.location, |owner| {
                owner.location.to(function.name.location)
            });

        self.field("identifier", |tree| {
            tree.identifier(&Name {
                location: place,
                text: function.full_name(),
            });
        });
        self.list("parameters", &function.parameters, Self::parameter);
        self.field("body", |tree| tree.block(&function.body));

        let Some(owner) = &function.structure else {
            self.plain("method", "null");
            return;
        };

        self.field("method", |tree| {
            tree.node("MethodHeader", Some(place), |tree| {
                tree.field("structure", |tree| tree.identifier(owner));
                tree.field("name", |tree| tree.field_name(&function.name));
                tree.field("receiver", |tree| {
                    tree.parameter(&Parameter {
                        location: owner.location,
                        name: Name {
                            location: owner.location,
                            text: RECEIVER.to_owned(),
                        },
                        dimensions: 0,
                    });
                });
            });
        });
    }

    fn parameter(&mut self, parameter: &Parameter) {
        self.node("Parameter", Some(parameter.location), |tree| {
            tree.field("identifier", |tree| tree.identifier(&parameter.name));
            tree.list("dimensions", 0..parameter.dimensions, |tree, _| {
                tree.written.push_str("null");
            });
        });
    }

    fn block(&mut self, block: &Block) {
        self.node("Block", Some(block.location), |tree| {
            tree.list("statements", &block.statements, Self::statement);
        });
    }

    fn expression(&mut self, value: &Expression) {
        let place = Some(value.location);

        match &value.kind {
            ExpressionKind::Number {
                value,
                is_scientific,
            } => {
                let kind = if *is_scientific {
                    "ScientificLiteral"
                } else {
                    "NumberLiteral"
                };

                self.node(kind, place, |tree| {
                    tree.plain("value", &number_text(*value))
                });
            }
            ExpressionKind::Text(content) => self.text(content, value.location),
            ExpressionKind::Boolean(value) => self.node("BooleanLiteral", place, |tree| {
                tree.plain("value", if *value { "\"TRUE\"" } else { "\"FALSE\"" });
            }),
            ExpressionKind::Null => {
                self.node("NullLiteral", place, |tree| tree.plain("value", "null"));
            }
            ExpressionKind::Variable(name) => self.named("Identifier", name, value.location),
            ExpressionKind::Array(elements) => self.node("ArrayExpression", place, |tree| {
                tree.list("elements", elements, Self::expression);
            }),
            ExpressionKind::Index { name, indexes } => self.node("Access", place, |tree| {
                tree.field("identifier", |tree| tree.identifier(name));
                tree.list("indexes", indexes, Self::expression);
            }),
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => self.node("FieldAccess", place, |tree| {
                tree.field("object", |tree| tree.expression(object));
                tree.field("field", |tree| tree.field_name(field));
                tree.list("indexes", indexes, Self::expression);
            }),
            ExpressionKind::Call {
                function,
                arguments,
            } => self.node("FunctionCall", place, |tree| {
                tree.field("identifier", |tree| tree.identifier(function));
                tree.list("arguments", arguments, Self::expression);
            }),
            ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } => self.node("MethodCall", place, |tree| {
                tree.field("object", |tree| tree.expression(object));
                tree.field("method", |tree| tree.field_name(method));
                tree.list("arguments", arguments, Self::expression);
            }),
            ExpressionKind::Group(inside) => self.node("GroupExpression", place, |tree| {
                tree.field("expression", |tree| tree.expression(inside));
            }),
            ExpressionKind::Dereference(pointer) => self.node("Dereference", place, |tree| {
                tree.field("pointer", |tree| tree.expression(pointer));
            }),
            ExpressionKind::Not(operand) => self.node("LogicalNot", place, |tree| {
                tree.plain("operator", "\"!\"");
                tree.field("operand", |tree| tree.expression(operand));
            }),
            ExpressionKind::Sign {
                is_negative,
                operand,
            } => self.node("UnaryExpression", place, |tree| {
                tree.plain("operator", if *is_negative { "\"-\"" } else { "\"+\"" });
                tree.field("operand", |tree| tree.expression(operand));
            }),
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                let (kind, symbol) = operation(*operator);

                self.node(kind, place, |tree| {
                    tree.plain("operator", &quote(symbol));
                    tree.field("left", |tree| tree.expression(left));
                    tree.field("right", |tree| tree.expression(right));
                });
            }
        }
    }

    fn identifier(&mut self, name: &Name) {
        self.named("Identifier", &name.text, name.location);
    }

    fn field_name(&mut self, name: &Name) {
        self.named("FieldName", &name.text, name.location);
    }

    fn named(&mut self, kind: &str, name: &str, place: Location) {
        // Un nombre sólo lleva letras, números y guiones bajos.
        self.node(kind, Some(place), |tree| {
            tree.field("name", |tree| {
                tree.written.push('"');
                tree.written.push_str(name);
                tree.written.push('"');
            });
        });
    }

    fn text(&mut self, content: &str, place: Location) {
        self.node("StringLiteral", Some(place), |tree| {
            tree.plain("value", &quote(content));
        });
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
