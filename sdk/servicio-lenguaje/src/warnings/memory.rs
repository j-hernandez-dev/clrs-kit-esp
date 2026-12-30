//! Lo que siempre fallará al llegar a una línea por un mal uso de la memoria, y lo que se perderá.
//!
//! Sigue qué tiene cada variable en cada punto del programa. Sólo afirma algo si es así por todos los caminos: lo que recibe
//! una función, lo que hay en un campo y lo que cambia otra función no se sabe. Cada función se recorre sin conocer a quien la
//! llama. Lo que devuelve se calcula antes, y vale para todas sus llamadas.
//!
//! Una reserva manual sólo da NULO si no queda memoria: aquí se cuenta con que la hay.

use std::collections::{HashMap, HashSet};

use catalogo::memory::{self, Given, Type};
use catalogo::testing::ASSERT_ERROR;
use catalogo::{Library, Returns, find_function};
use clrsc::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, Function, Name, Statement, StatementKind,
};
use clrsc::{DeclaredKind, FileId, Index, Location, Program, SymbolId, decode_text};

use super::facts::{Cause, Ending, Fact, Held, NOTHING, Ownership, State, UNKNOWN};
use super::memory_messages::{Kind, Mistake};
use crate::document::Document;
use crate::problems::Problem;
use crate::walk::{all_expressions, all_statements};

/// Las que reciben un bloque y con NULO fallan. Las demás dan NULO o no hacen nada.
const NEED_BLOCK: [&str; 7] = [
    memory::COPY,
    memory::MOVE,
    memory::FILL,
    memory::COMPARE,
    memory::FIND,
    memory::SIZE,
    memory::COUNT_OWNERS,
];
/// Más vueltas que ésas a un ciclo, o a las funciones que se llaman entre sí: no se afirma nada.
const MAXIMUM_ROUNDS: usize = 24;

pub fn find(document: &Document) -> Vec<Problem> {
    let Some((program, index)) = document
        .meaning()
        .filter(|(program, index)| uses_memory(program, index))
    else {
        return Vec::new();
    };
    let mut flow = Flow::new(program, index);

    flow.solve();
    flow.mistakes
        .into_iter()
        .filter(|mistake| mistake.location.file == FileId::MAIN)
        .map(Mistake::into_problem)
        .collect()
}

/// Si usa algo de la biblioteca, `*`, un campo o un método.
fn uses_memory(program: &Program, index: &Index) -> bool {
    index
        .mentions()
        .iter()
        .any(|mention| index.symbol(mention.symbol).library == Some(Library::Memory))
        || all_expressions(&all_statements(program.statements())).any(|(expression, _)| {
            matches!(
                expression.kind,
                ExpressionKind::Dereference(_)
                    | ExpressionKind::Field { .. }
                    | ExpressionKind::MethodCall { .. }
            )
        })
}

struct Flow<'a> {
    program: &'a Program,
    index: &'a Index,
    functions: Vec<&'a Function>,
    /// Lo que devuelve cada función. No está la que todavía no se sabe que termine.
    results: HashMap<SymbolId, Fact>,
    /// Lo que devuelve la función que se recorre, hasta ahora.
    returned: Option<Fact>,
    /// Mientras se busca qué vale en todas las vueltas, no se avisa de nada.
    is_searching: bool,
    mistakes: Vec<Mistake>,
}

/// Cómo se lee una expresión.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Use {
    /// Sólo se mira.
    Read,
    /// Su valor se va a guardar.
    Store,
}

/// Para qué se llega a un bloque.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Access {
    Read,
    Write,
}

/// Una vuelta de un ciclo: cómo queda al terminar, y cómo si el ciclo termina ahí.
type Turn = (State, State);

impl<'a> Flow<'a> {
    fn new(program: &'a Program, index: &'a Index) -> Self {
        Self {
            program,
            index,
            functions: all_statements(program.statements())
                .into_iter()
                .filter_map(|(statement, _)| match &statement.kind {
                    StatementKind::Function(function) => Some(&**function),
                    _ => None,
                })
                .collect(),
            results: HashMap::new(),
            returned: None,
            is_searching: true,
            mistakes: Vec::new(),
        }
    }

    fn solve(&mut self) {
        self.solve_results();
        self.is_searching = false;

        let mut state = State::new();

        for statement in self.program.statements() {
            if !state.is_reachable {
                break;
            }
            self.statement(statement, &mut state);
        }

        let expected = self.expected_to_fail();

        for function in self.functions.clone() {
            if !self
                .symbol_at(function.name.location)
                .is_some_and(|symbol| expected.contains(&symbol))
            {
                self.run(function);
            }
        }
    }

    /// Las funciones que una prueba espera que fallen.
    fn expected_to_fail(&self) -> HashSet<SymbolId> {
        all_expressions(&all_statements(self.program.statements()))
            .filter_map(|(expression, _)| match &expression.kind {
                ExpressionKind::Call {
                    function,
                    arguments,
                } if function.text == ASSERT_ERROR => self.symbol_at(arguments.first()?.location),
                _ => None,
            })
            .collect()
    }

    // ---- Funciones

    /// Repite hasta que lo que devuelve cada función no cambia: una puede llamar a otra.
    fn solve_results(&mut self) {
        let mut round = 0;
        let mut has_changed = true;

        while has_changed {
            has_changed = false;
            for function in self.functions.clone() {
                let Some(symbol) = self.symbol_at(function.name.location) else {
                    continue;
                };
                let known = self.results.get(&symbol).copied();
                let found = if round < MAXIMUM_ROUNDS {
                    self.run(function)
                } else {
                    Some(UNKNOWN)
                };
                let result = match (known, found) {
                    (Some(known), Some(found)) => Some(known.join(found)),
                    (known, found) => known.or(found),
                };

                if let Some(result) = result
                    && known.is_none_or(|known| !known.is_same(&result))
                {
                    self.results.insert(symbol, result);
                    has_changed = true;
                }
            }
            round += 1;
        }
    }

    /// Lo que devuelve una función. Nada, si nunca termina.
    fn run(&mut self, function: &'a Function) -> Option<Fact> {
        let mut state = State::new();

        self.returned = None;
        for parameter in &function.parameters {
            let place = parameter.name.location;

            state.set(
                self.symbol_at(place),
                Fact {
                    site: Some(place),
                    ..UNKNOWN
                },
            );
        }
        if let Some(structure) = &function.structure {
            state.set(
                self.index.receiver(function),
                Fact {
                    held: self.symbol_at(structure.location).map(Held::Structure),
                    is_nullable: false,
                    site: Some(structure.location),
                    ..UNKNOWN
                },
            );
        }
        self.block(&function.body, &mut state);
        if state.is_reachable {
            self.give(NOTHING);
        }
        self.returned.take()
    }

    fn give(&mut self, fact: Fact) {
        // Quien llama recibe algo que no comparte con ninguna variable suya.
        let given = Fact {
            site: None,
            owner: None,
            ended: None,
            ..fact
        };

        self.returned = Some(self.returned.map_or(given, |returned| returned.join(given)));
    }

    /// Lo que da una llamada a alguna de esas funciones.
    fn result_of(&self, functions: impl IntoIterator<Item = SymbolId>, call: Location) -> Fact {
        functions
            .into_iter()
            .filter_map(|function| self.results.get(&function).copied())
            .reduce(Fact::join)
            .map_or(UNKNOWN, |result| Fact {
                site: Some(call),
                ..result
            })
    }

    // ---- Instrucciones

    fn block(&mut self, block: &'a Block, state: &mut State) {
        for statement in &block.statements {
            if !state.is_reachable {
                return;
            }
            self.statement(statement, state);
        }
    }

    fn statement(&mut self, statement: &'a Statement, state: &mut State) {
        match &statement.kind {
            StatementKind::Assignment { target, value } => match &target.kind {
                ExpressionKind::Variable(_) => {
                    let fact = self.store(value, state, false);

                    state.set(self.symbol_at(target.location), fact);
                }
                _ => self.write(target, Some(value), state),
            },
            StatementKind::If {
                branches,
                otherwise,
            } => self.choose(branches, otherwise.as_ref(), state),
            StatementKind::While { condition, body } => {
                self.repeat(state, &mut |flow, turn| {
                    let (mut inside, outside) = flow.condition(condition, turn);

                    flow.block(body, &mut inside);
                    (inside, outside)
                });
            }
            StatementKind::For(cycle) => {
                self.read(&cycle.start, state, Use::Read);
                self.read(&cycle.limit, state, Use::Read);

                let variable = self.symbol_at(cycle.variable.location);

                self.repeat(state, &mut |flow, mut turn| {
                    // Qué valor tiene en cada vuelta no se sigue.
                    turn.set(variable, UNKNOWN);

                    let exit = turn.clone();

                    flow.block(&cycle.body, &mut turn);
                    (turn, exit)
                });
            }
            StatementKind::Return(value) => {
                let fact = self.read(value, state, Use::Store);

                if let Some(owner) = fact.owner {
                    let name = self.index.symbol(owner).name.clone();

                    self.report(Kind::LocalLoan { owner: name }, value.location, state);
                }
                self.give(fact);
                state.is_reachable = false;
            }
            StatementKind::Read(places) => {
                for place in places {
                    if matches!(place.kind, ExpressionKind::Variable(_)) {
                        state.set(self.symbol_at(place.location), UNKNOWN);
                    } else {
                        self.write(place, None, state);
                    }
                }
            }
            StatementKind::Write(values) => {
                for value in values {
                    self.read(value, state, Use::Read);
                }
            }
            StatementKind::Call(call) => {
                self.check_stored(call, state);
                self.read(call, state, Use::Read);
            }
            StatementKind::Function(_) => {}
        }
    }

    fn choose(
        &mut self,
        branches: &'a [(Expression, Block)],
        otherwise: Option<&'a Block>,
        state: &mut State,
    ) {
        let mut ends = Vec::new();
        let mut rest = state.clone();

        for (condition, block) in branches {
            let (mut inside, outside) = self.condition(condition, rest);

            self.block(block, &mut inside);
            ends.push(inside);
            rest = outside;
        }
        if let Some(block) = otherwise {
            self.block(block, &mut rest);
        }
        *state = ends.into_iter().fold(rest, State::join);
    }

    /// Busca lo que vale al comenzar cualquier vuelta y, con eso, recorre el ciclo una vez.
    fn repeat(&mut self, state: &mut State, run: &mut dyn FnMut(&mut Self, State) -> Turn) {
        let start = state.clone();
        let was_searching = std::mem::replace(&mut self.is_searching, true);
        let mut head = start.clone();
        let mut round = 0;

        loop {
            let next = if round < MAXIMUM_ROUNDS {
                start.clone().join(run(self, head.clone()).0)
            } else {
                State::new()
            };
            let is_stable = next.is_same(&head);

            head = next;
            if is_stable {
                break;
            }
            round += 1;
        }
        self.is_searching = was_searching;
        *state = run(self, head).1;
    }

    // ---- Condiciones

    /// Lo que se sabe después de una condición: si se cumple y si no.
    fn condition(&mut self, value: &'a Expression, mut state: State) -> (State, State) {
        match &value.kind {
            ExpressionKind::Group(inside) => self.condition(inside, state),
            ExpressionKind::Not(operand) => {
                let (when_true, when_false) = self.condition(operand, state);

                (when_false, when_true)
            }
            ExpressionKind::Binary {
                operator: BinaryOperator::And,
                left,
                right,
            } => {
                let (first, not_first) = self.condition(left, state);
                let (second, not_second) = self.condition(right, first);

                (second, not_first.join(not_second))
            }
            ExpressionKind::Binary {
                operator: BinaryOperator::Or,
                left,
                right,
            } => {
                let (first, not_first) = self.condition(left, state);
                let (second, not_second) = self.condition(right, not_first);

                (first.join(second), not_second)
            }
            _ => {
                self.read(value, &mut state, Use::Read);

                let mut other = state.clone();

                if let Some((variable, is_equal)) = compared_with_null(value) {
                    let symbol = self.symbol_at(variable.location);

                    assume(symbol, &mut state, is_equal);
                    assume(symbol, &mut other, !is_equal);
                }
                (state, other)
            }
        }
    }

    // ---- Expresiones

    /// Recorre una expresión en el orden en que se calcula.
    fn read(&mut self, value: &'a Expression, state: &mut State, purpose: Use) -> Fact {
        match &value.kind {
            ExpressionKind::Null => return NOTHING,
            ExpressionKind::Variable(name) => {
                return self.use_variable(value.location, name, state, purpose);
            }
            ExpressionKind::Group(inside) => return self.read(inside, state, purpose),
            ExpressionKind::Call {
                function,
                arguments,
            } => return self.call(value.location, function, arguments, state),
            ExpressionKind::MethodCall {
                object,
                method,
                arguments,
            } => return self.method_call(value.location, object, method, arguments, state),
            ExpressionKind::Binary {
                operator: BinaryOperator::And | BinaryOperator::Or,
                ..
            } => {
                let (when_true, when_false) = self.condition(value, state.clone());

                *state = when_true.join(when_false);
            }
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => return self.calculate(*operator, left, right, state),
            ExpressionKind::Not(operand) | ExpressionKind::Sign { operand, .. } => {
                self.read(operand, state, Use::Read);
            }
            ExpressionKind::Array(items) => self.read_all(items, state),
            ExpressionKind::Index { name, indexes } => {
                self.element(name, indexes, state, Access::Read);
            }
            ExpressionKind::Dereference(pointer) => {
                self.target(pointer, state, Access::Read);
            }
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => {
                self.member(object, field, indexes, state, Access::Read);
                self.read_all(indexes, state);
            }
            ExpressionKind::Number { .. }
            | ExpressionKind::Text(_)
            | ExpressionKind::Boolean(_) => {}
        }
        UNKNOWN
    }

    fn read_all(&mut self, values: &'a [Expression], state: &mut State) {
        for value in values {
            self.read(value, state, Use::Read);
        }
    }

    /// `p + 1` apunta a otro elemento del mismo bloque.
    fn calculate(
        &mut self,
        operator: BinaryOperator,
        left: &'a Expression,
        right: &'a Expression,
        state: &mut State,
    ) -> Fact {
        let first = self.read(left, state, Use::Read);
        let second = self.read(right, state, Use::Read);
        let pointer = match operator {
            BinaryOperator::Add | BinaryOperator::Subtract if first.held.is_some() => first,
            BinaryOperator::Add | BinaryOperator::Subtract => second,
            _ => UNKNOWN,
        };

        Fact {
            held: pointer.held,
            site: pointer.site.filter(|_| pointer.held.is_some()),
            is_nullable: pointer.held.is_none(),
            ..UNKNOWN
        }
    }

    /// Un valor que se guarda. Un dueño no se copia así. `is_place`: no va a una variable.
    fn store(&mut self, value: &'a Expression, state: &mut State, is_place: bool) -> Fact {
        let fact = self.read(value, state, Use::Store);
        let source = value.without_groups();
        let ExpressionKind::Variable(name) = &source.kind else {
            return fact;
        };
        let Some(ownership) = fact
            .ownership
            .filter(|ownership| ownership.is_owner() && !fact.is_nullable && fact.ended.is_none())
        else {
            return fact;
        };

        self.report(
            Kind::Copy {
                name: name.clone(),
                is_shared: ownership == Ownership::Shared,
                is_place,
            },
            source.location,
            state,
        );
        Fact {
            held: fact.held,
            ..UNKNOWN
        }
    }

    /// Una variable que se lee, sin llegar a su bloque.
    fn use_variable(
        &mut self,
        place: Location,
        name: &str,
        state: &mut State,
        purpose: Use,
    ) -> Fact {
        let symbol = self.symbol_at(place);
        let fact = state.get(symbol);
        let is_owner = fact.ownership.is_some_and(Ownership::is_owner);

        match fact.ended {
            Some(ended)
                if ended.is_certain
                    && (matches!(ended.cause, Cause::Moved | Cause::LoanEnded)
                        || (purpose == Use::Store && is_owner)) =>
            {
                self.reject(ended_kind(name, ended, false), symbol, place, state)
            }
            _ => fact,
        }
    }

    /// Lo que va delante de `[ ]`, de `*` o de un punto: hace falta llegar a su bloque.
    fn target(&mut self, value: &'a Expression, state: &mut State, access: Access) -> Fact {
        let source = value.without_groups();

        match &source.kind {
            ExpressionKind::Variable(name) => {
                self.target_variable(source.location, name, state, access)
            }
            _ => self.read(source, state, Use::Read),
        }
    }

    fn target_variable(
        &mut self,
        place: Location,
        name: &str,
        state: &mut State,
        access: Access,
    ) -> Fact {
        let symbol = self.symbol_at(place);
        let fact = state.get(symbol);

        if let Some(ended) = fact.ended {
            return self.reject(ended_kind(name, ended, false), symbol, place, state);
        }
        if fact.is_null {
            return self.reject(
                Kind::Null {
                    name: name.to_owned(),
                },
                symbol,
                place,
                state,
            );
        }
        if access == Access::Write && fact.ownership == Some(Ownership::ReadLoan) {
            return self.reject(
                Kind::ReadOnly {
                    name: name.to_owned(),
                },
                symbol,
                place,
                state,
            );
        }
        if fact.is_nullable {
            state.set(
                symbol,
                Fact {
                    is_nullable: false,
                    ..fact
                },
            );
        }
        state.get(symbol)
    }

    /// `nombre[índice]…`: el elemento, si es una estructura.
    fn element(
        &mut self,
        name: &'a Name,
        indexes: &'a [Expression],
        state: &mut State,
        access: Access,
    ) -> Fact {
        let fact = self.target_variable(name.location, &name.text, state, access);

        self.read_all(indexes, state);
        if let Some(count) = fact.count
            && let Some(first) = indexes.first()
            && let Some(Constant::Number(index)) = constant_of(first)
            && index.fract() == 0.0
            && !(0.0..as_number(count)).contains(&index)
        {
            self.report(
                Kind::Index {
                    name: name.text.clone(),
                    index,
                    count,
                },
                first.location,
                state,
            );
        }

        match fact.held {
            Some(Held::Structure(_)) if indexes.len() == 1 => Fact {
                held: fact.held,
                is_nullable: false,
                ..UNKNOWN
            },
            _ => UNKNOWN,
        }
    }

    /// El puntero a la estructura que va antes de un punto.
    fn structure(&mut self, object: &'a Expression, state: &mut State, access: Access) -> Fact {
        let inside = object.without_groups();

        match &inside.kind {
            ExpressionKind::Index { name, indexes } => self.element(name, indexes, state, access),
            ExpressionKind::Dereference(pointer) => {
                let held = self
                    .target(pointer, state, access)
                    .held
                    .filter(|held| matches!(held, Held::Structure(_)));

                Fact { held, ..UNKNOWN }
            }
            _ => self.target(inside, state, access),
        }
    }

    /// `nodo.campo`: comprueba que lo tenga. Da lo que se sabe de la estructura.
    fn member(
        &mut self,
        object: &'a Expression,
        field: &'a Name,
        indexes: &[Expression],
        state: &mut State,
        access: Access,
    ) -> Fact {
        let access = if indexes.is_empty() {
            access
        } else {
            Access::Read
        };
        let owner = self.structure(object, state, access);

        if let Some(held) = owner.held {
            let names = self
                .fields_of(held)
                .iter()
                .map(|field| field.name.text.clone())
                .collect();

            self.check_member(object, field, names, held, false, state);
        }
        owner
    }

    fn fields_of(&self, held: Held) -> &'a [clrsc::ast::Field] {
        match held {
            Held::Structure(symbol) => self
                .index
                .structure(self.program, symbol)
                .map_or(&[], |structure| &structure.fields),
            Held::Type(_) => &[],
        }
    }

    /// `names`: los campos, o los métodos, que tiene.
    fn check_member(
        &mut self,
        object: &Expression,
        member: &Name,
        names: Vec<String>,
        held: Held,
        is_method: bool,
        state: &State,
    ) {
        if names.contains(&member.text) {
            return;
        }

        let similar =
            clrsc::find_similar(&member.text, names.iter().map(String::as_str)).map(str::to_owned);
        let owner = object.without_groups().to_string();
        let kind = match held {
            Held::Type(kind) => Kind::NotStructure {
                owner,
                kind,
                is_method,
            },
            Held::Structure(symbol) => Kind::Member {
                owner,
                structure: self.index.symbol(symbol).name.clone(),
                name: member.text.clone(),
                is_method,
                similar,
            },
        };

        self.report(kind, member.location, state);
    }

    fn method_call(
        &mut self,
        place: Location,
        object: &'a Expression,
        method: &'a Name,
        arguments: &'a [Expression],
        state: &mut State,
    ) -> Fact {
        let held = self.structure(object, state, Access::Read).held;
        let methods = self.index.methods();
        let own: Vec<_> = methods
            .iter()
            .filter(|known| held == Some(Held::Structure(known.structure)))
            .collect();
        let called = own.iter().find(|known| known.name == method.text);
        let candidates: Vec<_> = match called {
            Some(called) => vec![called.symbol],
            None => methods
                .iter()
                .filter(|known| known.name == method.text)
                .map(|known| known.symbol)
                .collect(),
        };

        if let Some(held) = held {
            let names = own.iter().map(|known| known.name.clone()).collect();

            self.check_member(object, method, names, held, true, state);
        }
        for argument in arguments {
            self.store(argument, state, false);
        }
        self.result_of(candidates, place)
    }

    /// `nombre[índice] = valor`, `*nombre = valor` o `nombre.campo = valor`. Sin valor, es un `leer`.
    fn write(&mut self, place: &'a Expression, value: Option<&'a Expression>, state: &mut State) {
        // Primero se lee dónde, después el valor, y al guardarlo se comprueba todo.
        let types: Vec<Held> = match &place.kind {
            ExpressionKind::Index { name, indexes } => {
                self.element(name, indexes, state, Access::Write);
                state
                    .get(self.symbol_at(name.location))
                    .held
                    .filter(|_| indexes.len() == 1)
                    .into_iter()
                    .collect()
            }
            ExpressionKind::Dereference(pointer) => self
                .target(pointer, state, Access::Write)
                .held
                .into_iter()
                .collect(),
            ExpressionKind::Field {
                object,
                field,
                indexes,
            } => {
                let held = self
                    .member(object, field, indexes, state, Access::Write)
                    .held;

                self.read_all(indexes, state);
                if indexes.is_empty() {
                    self.field_types(held, &field.text)
                } else {
                    Vec::new()
                }
            }
            _ => Vec::new(),
        };
        let Some(value) = value else {
            return;
        };

        self.store(value, state, true);

        let Some(constant) = constant_of(value) else {
            return;
        };
        let problems: Option<Vec<_>> = types
            .into_iter()
            .map(|held| match held {
                Held::Type(kind) => kind.explain(constant.as_given()),
                Held::Structure(_) => None,
            })
            .collect();

        if let Some(reason) = problems.and_then(|problems| problems.into_iter().next()) {
            self.report(Kind::Misfit { reason }, value.location, state);
        }
    }

    /// Los tipos que puede tener un campo: el de su estructura o, si no se sabe cuál es, los de todas.
    fn field_types(&self, held: Option<Held>, name: &str) -> Vec<Held> {
        let own = held
            .and_then(|held| match held {
                Held::Structure(symbol) => self.index.structure(self.program, symbol),
                Held::Type(_) => None,
            })
            .map_or_else(
                || {
                    self.index
                        .structures(self.program)
                        .map(|(_, structure)| structure)
                        .collect()
                },
                |structure| vec![structure],
            );

        own.into_iter()
            .flat_map(|structure| &structure.fields)
            .filter(|field| field.name.text == name)
            .filter_map(|field| Type::from_name(&field.value_type.text).map(Held::Type))
            .collect()
    }

    // ---- Llamadas

    fn call(
        &mut self,
        place: Location,
        function: &'a Name,
        arguments: &'a [Expression],
        state: &mut State,
    ) -> Fact {
        let symbol = self.symbol_at(function.location);
        let Some(known) = symbol.map(|symbol| self.index.symbol(symbol)) else {
            return UNKNOWN;
        };

        if known.library.is_none() {
            let is_function = known.is_only_function();

            self.use_variable(function.location, &function.text, state, Use::Read);
            for argument in arguments {
                self.store(argument, state, false);
            }
            return if is_function {
                self.result_of(symbol, place)
            } else {
                UNKNOWN
            };
        }

        let result = self.library_call(place, &function.text, arguments, state);

        if find_function(&function.text).is_some_and(|known| known.returns == Returns::Never) {
            state.is_reachable = false;
        }
        result
    }

    fn library_call(
        &mut self,
        place: Location,
        name: &str,
        arguments: &'a [Expression],
        state: &mut State,
    ) -> Fact {
        let Some((first, rest)) = arguments.split_first() else {
            return UNKNOWN;
        };
        let variable = match &first.kind {
            ExpressionKind::Variable(_) => self.symbol_at(first.location),
            _ => None,
        };
        let count = |rest: &[Expression]| match rest.first().and_then(constant_of) {
            Some(Constant::Number(number)) => whole_number(number),
            _ => None,
        };

        if let Some(ownership) = reserved_ownership(name) {
            self.read_all(rest, state);
            return reserve(
                state,
                place,
                Fact {
                    held: self.type_named(first),
                    count: if rest.is_empty() {
                        Some(1)
                    } else {
                        count(rest)
                    },
                    ownership: Some(ownership),
                    ..UNKNOWN
                },
            );
        }

        match name {
            memory::RELEASE => {
                self.release(first, variable, place, state);
                NOTHING
            }
            memory::TRANSFER => {
                if variable.is_none() {
                    return self.read(first, state, Use::Read);
                }

                let fact = self.received(first, state);

                if !fact.is_null {
                    end(variable, &fact, Cause::Moved, place, state);
                }
                Fact {
                    ended: None,
                    ..fact
                }
            }
            memory::RESIZE => {
                let fact = self.received(first, state);

                self.read_all(rest, state);
                end(variable, &fact, Cause::Resized, place, state);
                reserve(
                    state,
                    place,
                    Fact {
                        held: fact.held,
                        count: count(rest),
                        ownership: fact.ownership,
                        ..UNKNOWN
                    },
                )
            }
            memory::CLONE | memory::SHARE | memory::WEAKEN => {
                let fact = self.received(first, state);
                let ownership = match name {
                    memory::CLONE => fact.ownership.filter(|ownership| ownership.is_owner()),
                    memory::SHARE => Some(Ownership::Shared),
                    _ => Some(Ownership::Weak),
                };

                Fact {
                    ownership,
                    site: Some(place),
                    owner: None,
                    ended: None,
                    ..fact
                }
            }
            memory::LEND | memory::LEND_MUTABLE => {
                let fact = self.received(first, state);
                let is_owner = fact.ownership == Some(Ownership::Owned);

                Fact {
                    ownership: Some(if name == memory::LEND {
                        Ownership::ReadLoan
                    } else {
                        Ownership::WriteLoan
                    }),
                    site: None,
                    owner: variable.filter(|_| is_owner),
                    ended: None,
                    ..fact
                }
            }
            memory::END_LOAN => {
                let fact = self.received(first, state);

                end(variable, &fact, Cause::LoanEnded, place, state);
                NOTHING
            }
            memory::ADDRESS => self.address(first, state),
            memory::OFFSET => UNKNOWN,
            _ => {
                let is_block = NEED_BLOCK.contains(&name)
                    && variable.is_some_and(|symbol| {
                        let symbol = self.index.symbol(symbol);

                        !symbol.is(DeclaredKind::Structure) && !memory::is_type(&symbol.name)
                    });

                if is_block {
                    self.target(first, state, Access::Read);
                } else {
                    self.read(first, state, Use::Read);
                }
                self.read_all(rest, state);
                UNKNOWN
            }
        }
    }

    /// Un bloque que recibe una función de la biblioteca. Con NULO no falla.
    fn received(&mut self, value: &'a Expression, state: &mut State) -> Fact {
        let source = value.without_groups();

        if let ExpressionKind::Variable(name) = &source.kind {
            let symbol = self.symbol_at(source.location);

            if let Some(ended) = state.get(symbol).ended.filter(|ended| ended.is_certain) {
                return self.reject(
                    ended_kind(name, ended, false),
                    symbol,
                    source.location,
                    state,
                );
            }
        }
        self.read(value, state, Use::Read)
    }

    fn release(
        &mut self,
        value: &'a Expression,
        variable: Option<SymbolId>,
        call: Location,
        state: &mut State,
    ) {
        if let ExpressionKind::Variable(name) = &value.kind
            && let Some(ended) = state.get(variable).ended.filter(|ended| ended.is_certain)
        {
            self.reject(
                ended_kind(name, ended, true),
                variable,
                value.location,
                state,
            );
            return;
        }

        let fact = self.read(value, state, Use::Read);

        if !fact.is_null {
            let cause = if fact.ownership == Some(Ownership::Shared) {
                Cause::Left
            } else {
                Cause::Released
            };

            end(variable, &fact, cause, call, state);
        }
    }

    /// `Direccion(datos[2])` o `Direccion(x.clave)`.
    fn address(&mut self, place: &'a Expression, state: &mut State) -> Fact {
        let held = if let ExpressionKind::Index { name, indexes } = &place.kind {
            let fact = self.target_variable(name.location, &name.text, state, Access::Read);

            self.read_all(indexes, state);
            fact.held.filter(|_| indexes.len() == 1)
        } else {
            self.read(place, state, Use::Read);
            None
        };

        Fact {
            held,
            is_nullable: false,
            ..UNKNOWN
        }
    }

    /// El tipo o la estructura que nombra un argumento.
    fn type_named(&self, value: &Expression) -> Option<Held> {
        let ExpressionKind::Variable(name) = &value.kind else {
            return None;
        };

        self.symbol_at(value.location)
            .filter(|&symbol| self.index.symbol(symbol).is(DeclaredKind::Structure))
            .map(Held::Structure)
            .or_else(|| Type::from_name(name).map(Held::Type))
    }

    /// Una reserva que nadie guarda.
    fn check_stored(&mut self, call: &'a Expression, state: &State) {
        let ExpressionKind::Call {
            function,
            arguments,
        } = &call.kind
        else {
            return;
        };
        let is_library = self
            .symbol_at(function.location)
            .is_some_and(|symbol| self.index.symbol(symbol).library.is_some());

        if !is_library {
            return;
        }
        if function.text == memory::RESIZE {
            if let Some(pointer) = arguments.first() {
                self.report(
                    Kind::LostResize {
                        variable: pointer.to_string(),
                    },
                    call.location,
                    state,
                );
            }
        } else if let Some(ownership) = reserved_ownership(&function.text) {
            self.report(
                Kind::LostBlock {
                    is_owned: ownership.is_owner(),
                },
                call.location,
                state,
            );
        }
    }

    // ---- Avisos

    fn report(&mut self, kind: Kind, location: Location, state: &State) {
        if !self.is_searching && state.is_reachable {
            self.mistakes.push(Mistake { kind, location });
        }
    }

    /// Avisa, y olvida lo que se sabía de la variable: lo que sigue fallaría por lo mismo.
    fn reject(
        &mut self,
        kind: Kind,
        variable: Option<SymbolId>,
        location: Location,
        state: &mut State,
    ) -> Fact {
        self.report(kind, location, state);

        let forgotten = Fact {
            held: state.get(variable).held,
            ..UNKNOWN
        };

        state.set(variable, forgotten);
        forgotten
    }

    fn symbol_at(&self, place: Location) -> Option<SymbolId> {
        self.index.at(place)
    }
}

fn ended_kind(name: &str, ended: Ending, is_release: bool) -> Kind {
    Kind::Ended {
        name: name.to_owned(),
        ended,
        is_release,
    }
}

/// Cómo se tiene lo que da una reserva.
fn reserved_ownership(name: &str) -> Option<Ownership> {
    Some(match name {
        memory::RESERVE | memory::RESERVE_ZEROED | memory::RESERVE_ALIGNED => Ownership::Manual,
        memory::RESERVE_OWNED => Ownership::Owned,
        memory::RESERVE_SHARED => Ownership::Shared,
        _ => return None,
    })
}

/// El puntero que da una reserva. En otra vuelta de un ciclo, el que dio antes esa misma línea es de otro bloque.
fn reserve(state: &mut State, place: Location, fact: Fact) -> Fact {
    state.update_site(place, |known| Fact {
        held: known.held,
        ..UNKNOWN
    });
    Fact {
        is_nullable: false,
        site: Some(place),
        ..fact
    }
}

/// Un bloque deja de servir para una variable y para las demás que apuntan a él.
fn end(
    variable: Option<SymbolId>,
    fact: &Fact,
    cause: Cause,
    location: Location,
    state: &mut State,
) {
    let end = |known: Fact| {
        if known.ended.is_some() {
            return known;
        }
        Fact {
            ended: Some(Ending {
                cause,
                location,
                is_certain: !known.is_nullable,
            }),
            ..known
        }
    };

    if variable.is_none() {
        return;
    }
    if let Some(site) = fact.site {
        state.update_site(site, end);
    }

    let own = Fact {
        is_nullable: fact.is_nullable,
        ..state.get(variable)
    };

    state.set(variable, end(own));
}

/// La variable vale NULO, o no.
fn assume(variable: Option<SymbolId>, state: &mut State, is_null: bool) {
    let fact = state.get(variable);

    if is_null {
        state.set(variable, NOTHING);
    } else if fact.is_null {
        state.is_reachable = false;
    } else {
        state.set(
            variable,
            Fact {
                is_nullable: false,
                ..fact
            },
        );
    }
}

/// `x == NULO` o `x != NULO`: la variable, y si es la primera.
fn compared_with_null(value: &Expression) -> Option<(&Expression, bool)> {
    let ExpressionKind::Binary {
        operator: operator @ (BinaryOperator::Equal | BinaryOperator::NotEqual),
        left,
        right,
    } = &value.kind
    else {
        return None;
    };
    let (first, second) = (left.without_groups(), right.without_groups());
    let other = if first.kind == ExpressionKind::Null {
        second
    } else if second.kind == ExpressionKind::Null {
        first
    } else {
        return None;
    };

    matches!(other.kind, ExpressionKind::Variable(_))
        .then_some((other, *operator == BinaryOperator::Equal))
}

/// El valor de un literal.
enum Constant {
    Null,
    Boolean(bool),
    Number(f64),
    Text(String),
}

impl Constant {
    fn as_given(&self) -> Given {
        match self {
            Self::Null => Given::Null,
            Self::Boolean(value) => Given::Boolean(*value),
            Self::Number(number) => Given::Number(*number),
            Self::Text(text) => Given::Text {
                characters: text.chars().count(),
            },
        }
    }
}

/// El valor de un literal, también con signo y entre paréntesis.
fn constant_of(value: &Expression) -> Option<Constant> {
    Some(match &value.kind {
        ExpressionKind::Number { value, .. } => Constant::Number(*value),
        ExpressionKind::Text(text) => Constant::Text(decode_text(text)),
        ExpressionKind::Boolean(value) => Constant::Boolean(*value),
        ExpressionKind::Null => Constant::Null,
        ExpressionKind::Group(inside) => return constant_of(inside),
        ExpressionKind::Sign {
            is_negative,
            operand,
        } => match constant_of(operand)? {
            Constant::Number(number) => {
                Constant::Number(if *is_negative { -number } else { number })
            }
            _ => return None,
        },
        _ => return None,
    })
}

/// Una cantidad de elementos.
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "ya se comprobó que es un entero positivo que cabe"
)]
fn whole_number(number: f64) -> Option<u64> {
    (number.fract() == 0.0 && number > 0.0 && number < 1e15).then_some(number as u64)
}

#[allow(clippy::cast_precision_loss, reason = "una cantidad es menor que 1e15")]
const fn as_number(count: u64) -> f64 {
    count as f64
}
