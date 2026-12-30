//! Qué puede tener la propiedad de un bloque de memoria, o un préstamo de él: variables, parámetros, campos, posiciones y
//! lo que devuelve cada función.
//!
//! Reúne todo lo que llega a cada sitio, sin seguir el orden en que ocurre: lo que no está aquí nunca es dueño de nada. Por
//! eso un programa que sólo usa memoria manual no necesita ninguna instrucción más, y uno que usa propiedad sólo vigila lo
//! necesario.

use std::collections::{HashMap, HashSet};

use catalogo::Library;
use catalogo::memory::{
    CLONE, END_LOAN, LEND, LEND_MUTABLE, RESERVE_OWNED, RESERVE_SHARED, RESIZE, SHARE, TRANSFER,
    WEAKEN,
};

use crate::ast::{BinaryOperator, Expression, ExpressionKind, Function, Name};
use crate::location::Location;
use crate::semantics::Meaning;
use crate::semantics::symbols::{Names, SymbolId};
use crate::semantics::usages::Usages;
use crate::semantics::values::Values;

/// Algo que puede guardar un bloque.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Site<'a> {
    Variable(SymbolId),
    /// Un campo con ese nombre, sea de la estructura que sea.
    Field(&'a str),
    /// Una posición de un bloque de punteros. No se distingue de cuál es cada una.
    Position,
    /// Lo que devuelve la función cuyo nombre está ahí.
    Result(Location),
}

/// Algo que llega a un sitio.
struct Flow<'a> {
    site: Site<'a>,
    value: Arrival<'a>,
}

#[derive(Clone, Copy)]
enum Arrival<'a> {
    Value(&'a Expression),
    /// Lo que va antes del punto de un método, que llega a `este`.
    Receiver(&'a Expression),
}

/// A qué funciones del programa puede llevar cada llamada.
struct Targets<'a> {
    /// Por el lugar donde está el nombre de lo que se llama. Nada, si es de una biblioteca.
    calls: HashMap<Location, Option<Vec<&'a Function>>>,
}

/// Lo que puede ser dueño en un programa. En uno que no usa propiedad, nada.
pub(super) struct Owners<'a> {
    names: &'a Names<'a>,
    analysis: Option<Analysis<'a>>,
}

struct Analysis<'a> {
    sites: HashSet<Site<'a>>,
    /// Una referencia débil no es dueña, pero de ella puede salir otro dueño o un préstamo.
    has_weak_references: bool,
    /// Las variables que alguna vez se transfieren, o cuyo préstamo se termina antes de tiempo.
    transferred: HashSet<SymbolId>,
    targets: Targets<'a>,
    values: Values<'a>,
}

impl<'a> Targets<'a> {
    fn find(names: &'a Names<'a>, usages: &Usages<'a>) -> Self {
        let declarations = usages.declarations(names);
        let declaration_of = |symbol: SymbolId| {
            declarations
                .get(&symbol)
                .and_then(|all| all.last())
                .copied()
        };
        // Las que se guardan en una variable o se pasan a otra función: no se sabe quién las llama.
        let mut detached: Vec<&'a Function> = Vec::new();

        for usage in &usages.variables {
            if let Some(function) = names.at(usage.expression.location).and_then(declaration_of)
                && detached
                    .iter()
                    .all(|known| known.name.location != function.name.location)
            {
                detached.push(function);
            }
        }

        let mut calls = HashMap::new();

        for usage in usages.calls.iter().chain(&usages.method_calls) {
            let (place, count, candidates) = match &usage.expression.kind {
                ExpressionKind::Call {
                    function,
                    arguments,
                } => {
                    let Some(id) = names.at(function.location) else {
                        continue;
                    };
                    let symbol = names.symbol(id);
                    let known = declaration_of(id);
                    let candidates = if symbol.library.is_some() {
                        None
                    } else if symbol.is_only_function() && known.is_some() {
                        // Con otra cantidad de argumentos ya sería un error.
                        calls.insert(function.location, Some(known.into_iter().collect()));
                        continue;
                    } else {
                        Some(detached.iter().copied().chain(known).collect::<Vec<_>>())
                    };

                    (function.location, arguments.len(), candidates)
                }
                ExpressionKind::MethodCall {
                    method, arguments, ..
                } => {
                    let methods = names
                        .methods
                        .iter()
                        .filter(|known| known.name == method.text)
                        .filter_map(|known| declaration_of(known.symbol))
                        .collect();

                    (method.location, arguments.len(), Some(methods))
                }
                _ => continue,
            };

            // Una que recibe otra cantidad detendría el programa.
            calls.insert(
                place,
                candidates.map(|functions| {
                    functions
                        .into_iter()
                        .filter(|function| function.parameters.len() == count)
                        .collect()
                }),
            );
        }
        Self { calls }
    }

    fn of(&self, place: Location) -> Option<&[&'a Function]> {
        self.calls.get(&place)?.as_deref()
    }
}

impl<'a> Owners<'a> {
    pub fn find(names: &'a Names<'a>, usages: &Usages<'a>) -> Self {
        let uses = |wanted: &str| uses_function(names, usages, wanted);
        let analysis = (uses(RESERVE_OWNED) || uses(RESERVE_SHARED)).then(|| {
            let mut analysis = Analysis {
                sites: HashSet::new(),
                has_weak_references: uses(WEAKEN),
                transferred: HashSet::new(),
                targets: Targets::find(names, usages),
                values: Values::solve(names, usages),
            };
            let flows = analysis.collect(names, usages);

            analysis.solve(names, flows);
            analysis
        });

        Self { names, analysis }
    }

    /// Si una expresión puede dar un bloque con propiedad, o un préstamo.
    pub fn may_own(&self, value: &Expression) -> bool {
        self.analysis
            .as_ref()
            .is_some_and(|analysis| analysis.may_own(self.names, value))
    }

    /// Si puede tenerlo la variable que se llama así en un lugar.
    pub fn is_owner(&self, symbol: SymbolId) -> bool {
        self.analysis
            .as_ref()
            .is_some_and(|analysis| analysis.sites.contains(&Site::Variable(symbol)))
    }

    /// Si además puede haber dejado de servir, con `Transferir` o con `FinalizarPrestamo`.
    pub fn is_transferred(&self, symbol: SymbolId) -> bool {
        self.is_owner(symbol)
            && self
                .analysis
                .as_ref()
                .is_some_and(|analysis| analysis.transferred.contains(&symbol))
    }

    /// Si una función del programa puede devolver un bloque con propiedad.
    pub fn returns_owner(&self, function: &Function) -> bool {
        self.analysis.as_ref().is_some_and(|analysis| {
            analysis
                .sites
                .contains(&Site::Result(function.name.location))
        })
    }

    /// Cuántas llamadas de un valor que sólo se usa pueden dar un bloque que nadie guarda, contando la suya.
    pub fn count_used(&self, value: &Expression) -> usize {
        if self.analysis.is_none() {
            return 0;
        }

        let used = |values: &[Expression]| -> usize {
            values.iter().map(|value| self.count_used(value)).sum()
        };
        let passed = |values: &[Expression]| -> usize {
            values.iter().map(|value| self.count_stored(value)).sum()
        };
        let own = || usize::from(self.may_own(value));

        match &value.kind {
            ExpressionKind::Number { .. }
            | ExpressionKind::Text(_)
            | ExpressionKind::Boolean(_)
            | ExpressionKind::Null
            | ExpressionKind::Variable(_) => 0,
            ExpressionKind::Array(elements) => used(elements),
            ExpressionKind::Index { indexes, .. } => used(indexes),
            ExpressionKind::Field {
                object, indexes, ..
            } => self.count_used(object) + used(indexes),
            // Una función de biblioteca sólo usa lo que recibe.
            ExpressionKind::Call {
                function,
                arguments,
            } if self.names.is_library(function.location) => own() + used(arguments),
            ExpressionKind::Call { arguments, .. } => own() + passed(arguments),
            ExpressionKind::MethodCall {
                object, arguments, ..
            } => own() + self.count_used(object) + passed(arguments),
            ExpressionKind::Group(inside)
            | ExpressionKind::Dereference(inside)
            | ExpressionKind::Not(inside)
            | ExpressionKind::Sign {
                operand: inside, ..
            } => self.count_used(inside),
            ExpressionKind::Binary { left, right, .. } => {
                self.count_used(left) + self.count_used(right)
            }
        }
    }

    /// Lo mismo de un valor que se guarda en alguna parte: el que da su propia llamada ya tiene quien lo guarde.
    pub fn count_stored(&self, value: &Expression) -> usize {
        if !self.may_own(value) {
            return self.count_used(value);
        }
        match &value.kind {
            ExpressionKind::Call { .. } | ExpressionKind::MethodCall { .. } => {
                self.count_used(value) - 1
            }
            ExpressionKind::Group(inside) => self.count_stored(inside),
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                let left = if *operator == BinaryOperator::Or {
                    self.count_stored(left)
                } else {
                    self.count_used(left)
                };

                left + self.count_stored(right)
            }
            _ => self.count_used(value),
        }
    }
}

impl<'a> Analysis<'a> {
    fn may_own(&self, names: &Names<'_>, value: &Expression) -> bool {
        match &value.kind {
            ExpressionKind::Group(inside) => self.may_own(names, inside),
            // `y` y `o` devuelven uno de sus lados.
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => operator.is_logical() && (self.may_own(names, left) || self.may_own(names, right)),
            ExpressionKind::Variable(_) => self.is_owner(names, value.location),
            ExpressionKind::Index { name, indexes } => {
                self.has_positions() && self.may_be_memory(name, indexes)
            }
            ExpressionKind::Dereference(_) => self.has_positions(),
            ExpressionKind::Field { field, indexes, .. } => {
                if indexes.is_empty() {
                    self.sites.contains(&Site::Field(&field.text))
                } else {
                    self.has_positions()
                }
            }
            ExpressionKind::Call {
                function,
                arguments,
            } => match self.targets.of(function.location) {
                Some(functions) => self.any_returns_owner(functions),
                None => self.library_gives_owner(names, function, arguments),
            },
            ExpressionKind::MethodCall { method, .. } => self
                .targets
                .of(method.location)
                .is_some_and(|functions| self.any_returns_owner(functions)),
            _ => false,
        }
    }

    fn has_positions(&self) -> bool {
        self.sites.contains(&Site::Position)
    }

    fn is_owner(&self, names: &Names<'_>, place: Location) -> bool {
        names
            .at(place)
            .is_some_and(|symbol| self.sites.contains(&Site::Variable(symbol)))
    }

    /// `nombre[índice]` no es de un arreglo normal, que no puede ser dueño.
    fn may_be_memory(&self, name: &Name, indexes: &[Expression]) -> bool {
        indexes.len() > 1 || self.values.of_name(name.location).may_be_pointer()
    }

    fn any_returns_owner(&self, functions: &[&Function]) -> bool {
        functions
            .iter()
            .any(|function| self.sites.contains(&Site::Result(function.name.location)))
    }

    fn library_gives_owner(
        &self,
        names: &Names<'_>,
        function: &Name,
        arguments: &[Expression],
    ) -> bool {
        let is_memory = names
            .symbol_at(function.location)
            .is_some_and(|symbol| symbol.library == Some(Library::Memory));
        let first_owns = || {
            arguments
                .first()
                .is_some_and(|argument| self.may_own(names, argument))
        };

        is_memory
            && match function.text.as_str() {
                RESERVE_OWNED | RESERVE_SHARED => true,
                // De un préstamo también sale otro dueño, y de una referencia débil, cualquiera de los dos.
                LEND | LEND_MUTABLE | SHARE | CLONE => self.has_weak_references || first_owns(),
                TRANSFER | RESIZE => first_owns(),
                _ => false,
            }
    }

    /// Si puede ser dueño aquello por lo que se llega a la estructura de un método: en `nodos[2].F()`, `nodos`.
    fn receiver_may_own(&self, names: &Names<'_>, object: &Expression) -> bool {
        let object = object.without_groups();

        match &object.kind {
            ExpressionKind::Dereference(pointer) => self.may_own(names, pointer),
            ExpressionKind::Index { name, .. } => self.is_owner(names, name.location),
            ExpressionKind::Field { field, .. } => self.sites.contains(&Site::Field(&field.text)),
            _ => self.may_own(names, object),
        }
    }

    /// Todo lo que se guarda en algún sitio.
    fn collect(&mut self, names: &'a Names<'a>, usages: &Usages<'a>) -> Vec<Flow<'a>> {
        let mut flows = Vec::new();

        for &(target, value) in &usages.assigned {
            let site = match &target.kind {
                ExpressionKind::Variable(_) => match names.at(target.location) {
                    Some(symbol) => Site::Variable(symbol),
                    None => continue,
                },
                ExpressionKind::Field { field, indexes, .. } if indexes.is_empty() => {
                    Site::Field(&field.text)
                }
                ExpressionKind::Index { name, indexes } if !self.may_be_memory(name, indexes) => {
                    continue;
                }
                _ => Site::Position,
            };

            flows.push(Flow {
                site,
                value: Arrival::Value(value),
            });
        }
        for (function, value) in &usages.returned {
            flows.push(Flow {
                site: Site::Result(function.name.location),
                value: Arrival::Value(value),
            });
        }
        for usage in &usages.calls {
            let ExpressionKind::Call {
                function,
                arguments,
            } = &usage.expression.kind
            else {
                continue;
            };

            if matches!(function.text.as_str(), TRANSFER | END_LOAN)
                && names.is_library(function.location)
                && let Some(first) = arguments.first()
                && matches!(first.kind, ExpressionKind::Variable(_))
                && let Some(symbol) = names.at(first.location)
            {
                self.transferred.insert(symbol);
            }
            self.collect_arguments(names, function.location, None, arguments, &mut flows);
        }
        for usage in &usages.method_calls {
            if let ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } = &usage.expression.kind
            {
                self.collect_arguments(names, method.location, Some(object), arguments, &mut flows);
            }
        }
        flows
    }

    /// Lo que llega a los parámetros de las funciones a las que puede llevar una llamada.
    fn collect_arguments(
        &self,
        names: &'a Names<'a>,
        place: Location,
        object: Option<&'a Expression>,
        arguments: &'a [Expression],
        flows: &mut Vec<Flow<'a>>,
    ) {
        for function in self.targets.of(place).into_iter().flatten() {
            let parameters = function
                .parameters
                .iter()
                .filter_map(|parameter| names.at(parameter.name.location))
                .zip(arguments.iter().map(Arrival::Value));
            let receiver = object
                .and_then(|object| Some((names.receiver(function)?, Arrival::Receiver(object))));

            flows.extend(
                receiver
                    .into_iter()
                    .chain(parameters)
                    .map(|(symbol, value)| Flow {
                        site: Site::Variable(symbol),
                        value,
                    }),
            );
        }
    }

    /// Repite hasta que nada más puede ser dueño: un paso puede depender de otro.
    fn solve(&mut self, names: &Names<'_>, flows: Vec<Flow<'a>>) {
        let mut pending = flows;
        let mut has_changed = true;

        while has_changed {
            has_changed = false;
            pending.retain(|flow| {
                let owns = match flow.value {
                    Arrival::Value(value) => self.may_own(names, value),
                    // Con una referencia débil también se llama a un método, y mientras dura no se libera su bloque.
                    Arrival::Receiver(object) => {
                        self.has_weak_references || self.receiver_may_own(names, object)
                    }
                };

                if owns {
                    has_changed |= self.sites.insert(flow.site);
                }
                !owns
            });
        }
    }
}

/// Si un programa nombra una función de una biblioteca, la llame o no.
pub(super) fn uses_function(names: &Names<'_>, usages: &Usages<'_>, wanted: &str) -> bool {
    let is_it = |place: Location| {
        names
            .symbol_at(place)
            .is_some_and(|symbol| symbol.library.is_some() && symbol.name == wanted)
    };

    usages
        .variables
        .iter()
        .any(|usage| is_it(usage.expression.location))
        || usages.calls.iter().any(|usage| {
            matches!(&usage.expression.kind, ExpressionKind::Call { function, .. } if is_it(function.location))
        })
}

/// Si un programa necesita la memoria: usa algo de su biblioteca, `*`, un campo o un método.
pub(super) fn uses_memory(meaning: &Meaning<'_>) -> bool {
    let Meaning { names, usages, .. } = meaning;
    let is_memory = |place: Location| {
        names
            .symbol_at(place)
            .is_some_and(|symbol| symbol.library == Some(Library::Memory))
    };

    names.program.structures().next().is_some()
        || !usages.dereferences.is_empty()
        || !usages.fields.is_empty()
        || !usages.method_calls.is_empty()
        || usages
            .variables
            .iter()
            .any(|usage| is_memory(usage.expression.location))
        || usages.calls.iter().any(|usage| {
            matches!(&usage.expression.kind, ExpressionKind::Call { function, .. } if is_memory(function.location))
        })
}
