//! Da un símbolo a cada nombre. Recorre el programa una vez, en el orden en que se ejecuta.
//!
//! - Asignar un nombre que no es visible declara una variable en el bloque actual; asignar uno visible de
//!   un bloque exterior de la misma función cambia ese. Guardar en una posición no asigna el nombre: usa un
//!   arreglo que ya debe existir, también si está fuera de la función.
//! - Una variable se ve desde que se declara hasta el final de su bloque.
//! - La variable de un `para` es del ciclo, salvo que el nombre ya fuera visible: entonces la reutiliza.
//! - El programa y cada función forman una región. Los cuerpos de las funciones se recorren cuando termina
//!   su región exterior, así que ven todos sus nombres. El que una función asigna es suyo en toda ella.
//! - El ámbito del programa reúne todos los archivos, pero cada uno sólo usa los nombres que ve. Dos que no
//!   se ven y declaran el mismo nombre chocan en la inclusión que los reúne.
//! - Nada puede llamarse como una estructura en los archivos que la ven: `Nodo = Reservar(Nodo)` leería la
//!   variable donde se quiso escribir la estructura.
//! - Un método es una función que se llama `Persona.CumplirAnios`. A cuál llama `p.CumplirAnios()` se sabe
//!   al ejecutar.

pub(crate) mod declarations;
mod reads;

use std::collections::{HashMap, HashSet};

use catalogo::Accepts;

use super::symbols::{Names, ScopeId, ScopeKind, SymbolId};
use crate::ast::{
    Block, Expression, ExpressionKind, For, Function, Name, Statement, StatementKind,
};
use crate::errors::{Code, Error};
use crate::location::{FileId, Location};
use crate::program::Program;
use reads::Read;

/// Da un símbolo a cada nombre del programa. Los errores no lo detienen.
pub(super) fn bind(program: &Program) -> (Names<'_>, Vec<Error>) {
    let mut binder = Binder {
        names: Names::new(program),
        errors: Vec::new(),
        scope: Names::PROGRAM,
        region: Region::default(),
        functions_open: 0,
    };

    binder.check_includes();
    binder.region(
        Names::PROGRAM,
        |binder| binder.declare_structures(),
        program.statements(),
    );

    (binder.names, binder.errors)
}

struct Binder<'a> {
    names: Names<'a>,
    errors: Vec<Error>,
    scope: ScopeId,
    region: Region<'a>,
    /// Cuántas funciones contienen lo que se recorre.
    functions_open: usize,
}

/// El programa o el cuerpo de una función.
#[derive(Default)]
struct Region<'a> {
    /// Lo que se leyó sin que hubiera todavía un nombre visible.
    pending: Vec<Read<'a>>,
    /// Las funciones declaradas dentro, y el ámbito donde están.
    functions: Vec<(&'a Function, ScopeId)>,
    /// Dónde se declaró cada variable de la región, también las de bloques ya cerrados.
    declarations: HashMap<&'a str, Vec<VariableDeclaration>>,
    /// Los arreglos sin crear de los que ya se avisó, también fuera de la función.
    missing_arrays: HashSet<&'a str>,
}

struct VariableDeclaration {
    file: FileId,
    /// Si es la variable de un `para`.
    is_loop: bool,
}

impl<'a> Binder<'a> {
    fn report(&mut self, error: Error) {
        self.errors.push(error);
    }

    /// Recorre una región. `prepare` declara lo que ya existe al empezar.
    fn region(
        &mut self,
        scope: ScopeId,
        prepare: impl FnOnce(&mut Self),
        statements: impl Iterator<Item = &'a Statement> + Clone,
    ) {
        let region = Region {
            missing_arrays: self.region.missing_arrays.clone(),
            ..Region::default()
        };
        let outer_region = std::mem::replace(&mut self.region, region);
        let outer_scope = std::mem::replace(&mut self.scope, scope);

        prepare(self);
        self.statements(statements);
        self.scope = outer_scope;

        self.classify_pending(scope);
        for (function, declared_in) in std::mem::take(&mut self.region.functions) {
            self.function_body(function, declared_in);
        }
        self.region = outer_region;
    }

    fn function_body(&mut self, function: &'a Function, declared_in: ScopeId) {
        let scope = self.names.open_function(function, declared_in);

        self.functions_open += 1;
        self.region(
            scope,
            |binder| binder.declare_parameters(function),
            function.body.statements.iter(),
        );
        self.functions_open -= 1;
    }

    // ---- Instrucciones

    fn statements(&mut self, statements: impl Iterator<Item = &'a Statement> + Clone) {
        // Las funciones de un bloque se ven en todo el bloque.
        for statement in statements.clone() {
            if let StatementKind::Function(function) = &statement.kind {
                self.declare_function(function);
            }
        }
        for statement in statements {
            self.statement(statement);
        }
    }

    fn statement(&mut self, statement: &'a Statement) {
        match &statement.kind {
            StatementKind::Assignment { target, value } => self.assignment(target, value),
            StatementKind::If {
                branches,
                otherwise,
            } => {
                for (condition, block) in branches {
                    self.expression(condition);
                    self.block(block);
                }
                if let Some(block) = otherwise {
                    self.block(block);
                }
            }
            StatementKind::While { condition, body } => {
                self.expression(condition);
                self.block(body);
            }
            StatementKind::For(cycle) => self.for_loop(cycle),
            StatementKind::Return(value) => {
                if self.functions_open == 0 {
                    self.report(Error::new(
                        Code::ReturnOutsideFunction,
                        "La instrucción «retornar» solo puede utilizarse dentro de una función.",
                        statement.location,
                    ));
                }
                self.expression(value);
            }
            StatementKind::Read(places) => {
                for place in places {
                    self.read_into(place);
                }
            }
            StatementKind::Write(values) => self.expressions(values),
            StatementKind::Call(call) => self.expression(call),
            // Ya se declaró al entrar en su bloque; su cuerpo se recorre al cerrar la región.
            StatementKind::Function(_) => {}
        }
    }

    fn block(&mut self, block: &'a Block) {
        self.nested(|binder| binder.statements(block.statements.iter()));
    }

    /// Hace algo dentro de un bloque nuevo.
    fn nested(&mut self, work: impl FnOnce(&mut Self)) {
        let outer = self.scope;

        self.scope = self.names.open(ScopeKind::Block, outer);
        work(self);
        self.scope = outer;
    }

    fn assignment(&mut self, target: &'a Expression, value: &'a Expression) {
        match &target.kind {
            ExpressionKind::Index { name, indexes } => {
                self.write_position(name, indexes);
                self.expression(value);
            }
            ExpressionKind::Variable(name) => {
                self.expression(value);
                self.assign(name, target.location, false);
            }
            // `*p = valor` y `p.campo = valor` leen `p`: no la declaran ni la cambian.
            _ => {
                self.expression(target);
                self.expression(value);
            }
        }
    }

    /// Guardar en una posición usa el arreglo: no lo crea ni declara la variable.
    fn write_position(&mut self, name: &'a Name, indexes: &'a [Expression]) {
        self.read(Read {
            is_position_write: true,
            ..Read::new(name.location, &name.text, self.scope)
        });
        self.expressions(indexes);
    }

    fn read_into(&mut self, place: &'a Expression) {
        if let ExpressionKind::Index { name, indexes } = &place.kind {
            self.write_position(name, indexes);
        } else {
            self.expression(place);
            if let Some(symbol) = self.names.at(place.location) {
                self.check_receiver(place.location, symbol);
            }
        }
    }

    /// El ciclo abre un bloque para su variable y otro para su cuerpo.
    fn for_loop(&mut self, cycle: &'a For) {
        self.nested(|binder| {
            binder.expression(&cycle.start);
            binder.assign(&cycle.variable.text, cycle.variable.location, true);
            binder.expression(&cycle.limit);
            if let Some(step) = &cycle.step {
                binder.expression(step);
                binder.check_step(step, cycle.is_descending);
            }
            binder.block(&cycle.body);
        });
    }

    // ---- Expresiones

    fn expressions(&mut self, values: &'a [Expression]) {
        for value in values {
            self.expression(value);
        }
    }

    fn expression(&mut self, value: &'a Expression) {
        match &value.kind {
            ExpressionKind::Number { .. }
            | ExpressionKind::Text(_)
            | ExpressionKind::Boolean(_)
            | ExpressionKind::Null => {}
            ExpressionKind::Variable(name) => {
                self.read(Read::new(value.location, name, self.scope));
            }
            ExpressionKind::Array(elements) => self.expressions(elements),
            ExpressionKind::Index { name, indexes } => {
                self.read(Read::new(name.location, &name.text, self.scope));
                self.expressions(indexes);
            }
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => {
                self.owner(object, &field.text);
                self.expressions(indexes);
            }
            ExpressionKind::Call {
                function,
                arguments,
            } => self.call(function, arguments),
            ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } => {
                self.owner(object, &method.text);
                self.expressions(arguments);
            }
            ExpressionKind::Group(inside)
            | ExpressionKind::Dereference(inside)
            | ExpressionKind::Not(inside)
            | ExpressionKind::Sign {
                operand: inside, ..
            } => self.expression(inside),
            ExpressionKind::Binary { left, right, .. } => {
                self.expression(left);
                self.expression(right);
            }
        }
    }

    /// Lo que va antes de un punto. `member` es lo que va después.
    fn owner(&mut self, object: &'a Expression, member: &'a str) {
        if let ExpressionKind::Variable(name) = &object.kind {
            self.read(Read {
                member: Some(member),
                ..Read::new(object.location, name, self.scope)
            });
        } else {
            self.expression(object);
        }
    }

    fn call(&mut self, function: &'a Name, arguments: &'a [Expression]) {
        self.read(Read {
            arguments: Some(arguments),
            ..Read::new(function.location, &function.text, self.scope)
        });

        let needs_type = catalogo::find_function(&function.text)
            .and_then(|known| known.parameters.first())
            .is_some_and(|parameter| parameter.accepts == Accepts::Type);

        match arguments {
            [first, rest @ ..] if needs_type => {
                if let ExpressionKind::Variable(name) = &first.kind {
                    self.read(Read {
                        is_type: true,
                        ..Read::new(first.location, name, self.scope)
                    });
                } else {
                    self.expression(first);
                }
                self.expressions(rest);
            }
            _ => self.expressions(arguments),
        }
    }

    /// `este = p` cambiaría a qué se refiere el método en curso.
    fn check_receiver(&mut self, place: Location, symbol: SymbolId) {
        if self.names.symbol(symbol).is_receiver {
            self.report(Error::new(
                Code::Receiver,
                "«este» es la estructura con la que se llamó al método, y no se cambia. \
                 Usa otra variable.",
                place,
            ));
        }
    }
}
