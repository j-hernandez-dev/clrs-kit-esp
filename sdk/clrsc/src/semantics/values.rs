//! Qué clases de valor puede tener cada expresión.
//!
//! Reúne todo lo que se asigna a cada nombre, sin seguir el orden en que ocurre: si falta una clase, la
//! expresión nunca la tiene. Lo que no se puede saber, como un parámetro, es [`Kinds::UNKNOWN`].

use std::collections::{HashMap, HashSet};
use std::ops::{BitOr, BitOrAssign};

use catalogo::memory::{self, Type};
use catalogo::values::{Kind, describe_kinds};
use catalogo::{Library, Returns, find_function, standard};

use super::symbols::{Names, SymbolId};
use super::usages::{Parent, Usage, Usages, Value};
use crate::ast::{BinaryOperator, Expression, ExpressionKind};
use crate::errors::DeclaredKind;
use crate::location::Location;

/// Un conjunto de clases de valor.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct Kinds(u8);

impl Kinds {
    pub const NUMBER: Self = Self(1);
    pub const TEXT: Self = Self(2);
    pub const BOOLEAN: Self = Self(4);
    pub const NULL: Self = Self(8);
    pub const ARRAY: Self = Self(16);
    pub const FUNCTION: Self = Self(32);
    pub const UNKNOWN: Self = Self(64);
    pub const POINTER: Self = Self(128);

    /// Las que tienen nombre en un mensaje, en el orden en que se dicen.
    const NAMED: [(Self, Kind); 6] = [
        (Self::NUMBER, Kind::Number),
        (Self::TEXT, Kind::Text),
        (Self::BOOLEAN, Kind::Boolean),
        (Self::NULL, Kind::Null),
        (Self::ARRAY, Kind::Array),
        (Self::FUNCTION, Kind::Function),
    ];

    /// Si no tiene ninguna: la expresión nunca llega a tener valor.
    pub fn is_empty(self) -> bool {
        self.0 == 0
    }

    /// Si tiene alguna de otro conjunto.
    pub fn has(self, others: Self) -> bool {
        self.0 & others.0 != 0
    }

    pub fn named(self) -> Vec<Kind> {
        Self::NAMED
            .into_iter()
            .filter(|(kinds, _)| self.has(*kinds))
            .map(|(_, kind)| kind)
            .collect()
    }

    /// «un número o una cadena»
    pub fn describe(self) -> String {
        describe_kinds(&self.named())
    }

    /// Si puede ser un puntero, contando lo que no se sabe qué es.
    pub fn may_be_pointer(self) -> bool {
        self.has(Self::POINTER | Self::UNKNOWN)
    }
}

impl BitOr for Kinds {
    type Output = Self;

    fn bitor(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }
}

impl BitOrAssign for Kinds {
    fn bitor_assign(&mut self, other: Self) {
        self.0 |= other.0;
    }
}

/// Las clases de valor de un programa.
pub(super) struct Values<'a> {
    names: &'a Names<'a>,
    /// Si algún archivo incluye la biblioteca de memoria: lo que no se sabe qué es puede ser un puntero.
    has_pointers: bool,
    /// Lo que puede tener cada variable.
    variables: Vec<Kinds>,
    /// Lo que puede haber en las posiciones de cada variable.
    items: Vec<Kinds>,
    /// Lo que puede devolver cada función.
    results: Vec<Kinds>,
    /// Lo que puede haber en los campos con cada nombre, sean de la estructura que sean.
    fields: HashMap<&'a str, Kinds>,
    /// Los métodos con cada nombre.
    methods: HashMap<&'a str, Vec<SymbolId>>,
    /// Los arreglos que otra parte del programa puede cambiar sin nombrarlos.
    shared: HashSet<SymbolId>,
    /// Los nombres del programa que se usan dentro de una función: quien incluya el archivo puede cambiarlos
    /// antes de llamarla.
    late: HashSet<Location>,
}

/// Algo cuyas clases se van reuniendo.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Site {
    Variable(SymbolId),
    Item(SymbolId),
    Result(SymbolId),
}

/// Lo que llega a un sitio.
struct Flow<'a> {
    site: Site,
    values: Vec<Value<'a>>,
    /// Si lo que llega son los elementos de cada valor, y no el valor.
    is_contents: bool,
}

impl<'a> Values<'a> {
    pub fn solve(names: &'a Names<'a>, usages: &Usages<'a>) -> Self {
        let count = names.symbol_count();
        let mut values = Self {
            names,
            has_pointers: names
                .program
                .uses(crate::location::FileId::MAIN, Library::Memory),
            variables: vec![Kinds::default(); count],
            items: vec![Kinds::default(); count],
            results: vec![Kinds::default(); count],
            fields: HashMap::new(),
            methods: HashMap::new(),
            shared: HashSet::new(),
            late: HashSet::new(),
        };

        values.collect_structures(usages);
        values.collect_uses(usages);

        let flows = values.collect_flows(usages);

        // Hasta que ningún nombre gana otra clase: una asignación puede depender de otra.
        let mut has_changed = true;

        while has_changed {
            has_changed = false;
            for flow in &flows {
                let known = values.at(flow.site);
                let found = flow
                    .values
                    .iter()
                    .fold(known, |kinds, value| kinds | values.arriving(value, flow));

                if found != known {
                    values.set(flow.site, found);
                    has_changed = true;
                }
            }
        }
        values
    }

    fn collect_structures(&mut self, usages: &Usages<'a>) {
        for structure in self.names.program.structures() {
            for field in &structure.fields {
                let kinds = match Type::from_name(&field.value_type.text) {
                    Some(Type::Boolean) => Kinds::BOOLEAN,
                    Some(Type::Character) => Kinds::TEXT,
                    Some(Type::Pointer) => Kinds::POINTER | Kinds::NULL,
                    _ => Kinds::NUMBER,
                };

                *self.fields.entry(&field.name.text).or_default() |= kinds;
            }
        }
        for function in &usages.functions {
            if function.structure.is_some()
                && let Some(symbol) = self.names.at(function.name.location)
            {
                self.methods
                    .entry(&function.name.text)
                    .or_default()
                    .push(symbol);
            }
        }
    }

    fn collect_uses(&mut self, usages: &Usages<'a>) {
        for usage in &usages.variables {
            if let Some(symbol) = self.names.at(usage.expression.location)
                && !self.only_looks(usage.parent)
            {
                self.shared.insert(symbol);
            }
        }

        let uses = usages
            .variables
            .iter()
            .chain(&usages.indexed)
            .chain(&usages.calls);

        for Usage {
            expression, owner, ..
        } in uses
        {
            let place = match &expression.kind {
                ExpressionKind::Index { name, .. }
                | ExpressionKind::Call { function: name, .. } => name.location,
                _ => expression.location,
            };

            if owner.is_some()
                && self
                    .names
                    .symbol_at(place)
                    .is_some_and(|symbol| symbol.scope == Names::PROGRAM)
            {
                self.late.insert(place);
            }
        }
    }

    /// Un uso que no deja el arreglo en otras manos: ni otra variable ni una función pueden cambiarlo.
    fn only_looks(&self, parent: Parent<'_>) -> bool {
        match parent {
            Parent::Target
            | Parent::Write
            | Parent::Index
            | Parent::FieldIndex
            | Parent::FieldOwner
            | Parent::Not => true,
            Parent::Operand { operator, .. } => !operator.is_logical(),
            Parent::Argument { function, .. } => {
                function.text == standard::LENGTH && self.names.is_library(function.location)
            }
            Parent::Program
            | Parent::Block
            | Parent::Read
            | Parent::MethodOwner
            | Parent::Dereference
            | Parent::Other => false,
        }
    }

    /// Lo que llega a cada sitio. El orden importa poco: cada vuelta repite todos.
    fn collect_flows(&self, usages: &Usages<'a>) -> Vec<Flow<'a>> {
        let mut variables = Flows::default();
        let mut results = Flows::default();
        let mut items = Flows::default();

        for stored in &usages.stored {
            if let Some(symbol) = self.names.at(stored.place) {
                if stored.is_position {
                    items.add(Site::Item(symbol), stored.value);
                } else {
                    variables.add(Site::Variable(symbol), stored.value);
                }
            }
        }
        for (function, value) in &usages.returned {
            if let Some(symbol) = self.names.at(function.name.location) {
                results.add(Site::Result(symbol), Value::Expression(value));
            }
        }

        // Los arreglos escritos con sus elementos también dicen qué hay en sus posiciones.
        let contents: Vec<_> = variables
            .flows
            .iter()
            .filter_map(|flow| match flow.site {
                Site::Variable(symbol) => Some(Flow {
                    site: Site::Item(symbol),
                    values: flow.values.clone(),
                    is_contents: true,
                }),
                _ => None,
            })
            .collect();

        [variables.flows, results.flows, items.flows, contents]
            .into_iter()
            .flatten()
            .collect()
    }

    fn at(&self, site: Site) -> Kinds {
        match site {
            Site::Variable(symbol) => self.variables[symbol.index()],
            Site::Item(symbol) => self.items[symbol.index()],
            Site::Result(symbol) => self.results[symbol.index()],
        }
    }

    fn set(&mut self, site: Site, kinds: Kinds) {
        match site {
            Site::Variable(symbol) => self.variables[symbol.index()] = kinds,
            Site::Item(symbol) => self.items[symbol.index()] = kinds,
            Site::Result(symbol) => self.results[symbol.index()] = kinds,
        }
    }

    fn arriving(&self, value: &Value<'_>, flow: &Flow<'_>) -> Kinds {
        match (value, flow.is_contents) {
            (Value::Expression(value), false) => self.of(value),
            (Value::Expression(value), true) => self.of_elements(value),
            (Value::Input, false) => Kinds::NUMBER | Kinds::TEXT | Kinds::BOOLEAN,
            (Value::Input, true) => Kinds::default(),
            (Value::Step(cycle), is_contents) => {
                let step = cycle
                    .step
                    .as_ref()
                    .map_or(Kinds::NUMBER, |step| self.of(step));
                let operator = if cycle.is_descending {
                    BinaryOperator::Subtract
                } else {
                    BinaryOperator::Add
                };
                let kinds =
                    self.of_operation(operator, self.of_name(cycle.variable.location), step);

                if is_contents {
                    contents_of(kinds)
                } else {
                    kinds
                }
            }
        }
    }

    /// Las clases de una expresión.
    pub fn of(&self, value: &Expression) -> Kinds {
        match &value.kind {
            ExpressionKind::Number { .. } | ExpressionKind::Sign { .. } => Kinds::NUMBER,
            ExpressionKind::Text(_) => Kinds::TEXT,
            ExpressionKind::Boolean(_) | ExpressionKind::Not(_) => Kinds::BOOLEAN,
            ExpressionKind::Null => Kinds::NULL,
            ExpressionKind::Array(_) => Kinds::ARRAY,
            ExpressionKind::Group(inside) => self.of(inside),
            ExpressionKind::Variable(_) => self.of_name(value.location),
            ExpressionKind::Index { name, indexes } if indexes.len() == 1 => {
                self.of_items(name.location)
            }
            ExpressionKind::Field { field, indexes, .. } if indexes.is_empty() => {
                self.of_field(&field.text)
            }
            ExpressionKind::Index { .. }
            | ExpressionKind::Field { .. }
            | ExpressionKind::Dereference(_) => Kinds::UNKNOWN,
            ExpressionKind::Call { function, .. } => self.of_call(function.location),
            ExpressionKind::MethodCall { method, .. } => {
                match self.methods.get(method.text.as_str()) {
                    Some(methods) => methods.iter().fold(Kinds::default(), |kinds, method| {
                        kinds | self.of_result(*method)
                    }),
                    None => Kinds::UNKNOWN,
                }
            }
            ExpressionKind::Binary {
                operator,
                left,
                right,
            } => {
                if operator.is_comparison() {
                    Kinds::BOOLEAN
                } else {
                    self.of_operation(*operator, self.of(left), self.of(right))
                }
            }
        }
    }

    /// Lo que se puede leer de un campo. Vale para cualquier objeto: sólo tienen campos las estructuras del
    /// programa.
    pub fn of_field(&self, name: &str) -> Kinds {
        self.fields.get(name).copied().unwrap_or(Kinds::UNKNOWN)
    }

    /// Lo que puede tener el nombre que está en un lugar.
    pub fn of_name(&self, place: Location) -> Kinds {
        let Some(id) = self.names.at(place) else {
            return Kinds::UNKNOWN;
        };
        let symbol = self.names.symbol(id);

        if symbol.is_receiver {
            return Kinds::POINTER;
        }
        if symbol.library.is_some() {
            // Un tipo no es un valor: lo revisa `rules::types`.
            return if memory::is_type(&symbol.name) {
                Kinds::UNKNOWN
            } else {
                Kinds::FUNCTION
            };
        }
        if self.late.contains(&place)
            || symbol.is(DeclaredKind::Parameter)
            || symbol.is(DeclaredKind::Structure)
        {
            return Kinds::UNKNOWN;
        }
        if symbol.is(DeclaredKind::Function) {
            return if symbol.is(DeclaredKind::Variable) {
                Kinds::UNKNOWN
            } else {
                Kinds::FUNCTION
            };
        }

        self.variables[id.index()]
    }

    /// Lo que puede haber en las posiciones de la variable que está en un lugar.
    pub fn of_items(&self, place: Location) -> Kinds {
        let kinds = self.of_name(place);

        if kinds == Kinds::TEXT {
            return Kinds::TEXT | Kinds::NULL;
        }

        match self.names.at(place) {
            Some(symbol) if !kinds.may_be_pointer() && !self.shared.contains(&symbol) => {
                self.items[symbol.index()] | Kinds::NULL
            }
            _ => Kinds::UNKNOWN,
        }
    }

    /// Lo que hay en un arreglo recién escrito. De otro que ya existía no se sabe.
    fn of_elements(&self, value: &Expression) -> Kinds {
        match &value.kind {
            ExpressionKind::Group(inside) => self.of_elements(inside),
            ExpressionKind::Array(elements) => elements
                .iter()
                .fold(Kinds::default(), |kinds, element| kinds | self.of(element)),
            _ => contents_of(self.of(value)),
        }
    }

    fn of_call(&self, function: Location) -> Kinds {
        let Some(id) = self.names.at(function) else {
            return Kinds::UNKNOWN;
        };
        let symbol = self.names.symbol(id);

        if symbol.library.is_some() {
            return find_function(&symbol.name).map_or(Kinds::UNKNOWN, |known| {
                match known.returns {
                    Returns::Nothing => Kinds::NULL,
                    Returns::Never => Kinds::default(),
                    Returns::Number => Kinds::NUMBER,
                    Returns::Text => Kinds::TEXT,
                    Returns::Boolean => Kinds::BOOLEAN,
                    Returns::Array => Kinds::ARRAY,
                    Returns::Pointer => Kinds::POINTER | Kinds::NULL,
                    Returns::Unknown => Kinds::UNKNOWN,
                }
            });
        }
        // El nombre de una función puede tener otra cosa si también es una variable.
        if (symbol.kind != Some(DeclaredKind::Function)
            && self.of_name(function) != Kinds::FUNCTION)
            || symbol.is(DeclaredKind::Variable)
        {
            return Kinds::UNKNOWN;
        }
        self.of_result(id)
    }

    /// Lo que devuelve una función del programa. La que termina sin `retornar` da NULO.
    fn of_result(&self, function: SymbolId) -> Kinds {
        self.results[function.index()] | Kinds::NULL
    }

    fn of_operation(&self, operator: BinaryOperator, left: Kinds, right: Kinds) -> Kinds {
        // `y` y `o` devuelven uno de sus lados.
        if operator.is_logical() {
            return left | right;
        }

        let is_sum = operator == BinaryOperator::Add;
        let mut result = Kinds::default();

        // `p + 1` y `p - 1` son punteros.
        if (is_sum || operator == BinaryOperator::Subtract)
            && (self.may_point(left) || self.may_point(right))
        {
            result |= Kinds::POINTER;
        }
        if !is_sum {
            return result | Kinds::NUMBER;
        }
        if left.is_empty() || right.is_empty() {
            return Kinds::default();
        }

        let joins = Kinds::TEXT | Kinds::ARRAY | Kinds::FUNCTION | Kinds::UNKNOWN;
        let adds = Kinds::NUMBER | Kinds::BOOLEAN | Kinds::NULL | Kinds::UNKNOWN;

        if left.has(joins) || right.has(joins) {
            result |= Kinds::TEXT;
        }
        if left.has(adds) && right.has(adds) {
            result |= Kinds::NUMBER;
        }
        result
    }

    /// Si puede ser un puntero en este programa: sin la biblioteca de memoria no hay ninguno.
    pub fn may_point(&self, kinds: Kinds) -> bool {
        kinds.has(Kinds::POINTER) || (self.has_pointers && kinds.has(Kinds::UNKNOWN))
    }
}

/// Lo que hay dentro de algo que no se escribió ahí mismo.
fn contents_of(kinds: Kinds) -> Kinds {
    if kinds.has(Kinds::ARRAY | Kinds::UNKNOWN | Kinds::POINTER) {
        Kinds::UNKNOWN
    } else {
        Kinds::default()
    }
}

/// Lo que llega a cada sitio, en el orden en que aparece el primero.
#[derive(Default)]
struct Flows<'a> {
    flows: Vec<Flow<'a>>,
    positions: HashMap<Site, usize>,
}

impl<'a> Flows<'a> {
    fn add(&mut self, site: Site, value: Value<'a>) {
        let position = *self.positions.entry(site).or_insert_with(|| {
            self.flows.push(Flow {
                site,
                values: Vec::new(),
                is_contents: false,
            });
            self.flows.len() - 1
        });

        self.flows[position].values.push(value);
    }
}
