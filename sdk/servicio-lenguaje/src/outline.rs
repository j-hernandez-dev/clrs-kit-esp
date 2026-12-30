//! El esquema de un documento: sus funciones, sus variables y sus estructuras, cada cosa dentro de la que la contiene.

use std::collections::HashMap;

use clrsc::ast::{Function, StatementKind};
use clrsc::{DeclaredKind, FileId, Index, Location, Program, ScopeId, ScopeKind, SymbolId};

use crate::document::Document;
use crate::walk::all_statements;

/// Qué es algo del esquema.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada uno se llama como lo que es")]
pub enum OutlineKind {
    Function,
    Method,
    Variable,
    Parameter,
    Structure,
    Field,
}

/// Una parte del esquema.
#[derive(Debug)]
pub struct OutlineItem {
    /// Su nombre.
    pub name: String,
    /// Los parámetros de una función, el tipo de un campo o qué es.
    pub detail: String,
    /// Qué es.
    pub kind: OutlineKind,
    /// Desde su nombre hasta donde termina.
    pub location: Location,
    /// El lugar de su nombre.
    pub selection: Location,
    /// Lo que contiene.
    pub children: Vec<Self>,
    pub(crate) symbol: Option<SymbolId>,
}

/// El esquema del documento. Vacío, si no se puede leer.
pub fn outline(document: &Document) -> Vec<OutlineItem> {
    document
        .meaning()
        .map_or_else(Vec::new, |(program, index)| {
            let mut items = all_items(program, index);

            items.retain(|item| item.location.file == FileId::MAIN);
            items
        })
}

/// El de todos los archivos de un programa, en el orden en que se ejecutan.
pub(crate) fn all_items(program: &Program, index: &Index) -> Vec<OutlineItem> {
    let functions = Functions::of(program, index);

    Outliner {
        program,
        index,
        functions: &functions,
    }
    .items(Index::PROGRAM)
}

/// La declaración de cada función.
pub(crate) struct Functions<'a>(HashMap<SymbolId, (&'a Function, Location)>);

impl<'a> Functions<'a> {
    /// De dos con el mismo nombre queda la primera.
    pub fn of(program: &'a Program, index: &Index) -> Self {
        let mut functions = HashMap::new();

        for (statement, _) in all_statements(program.statements()) {
            if let StatementKind::Function(function) = &statement.kind
                && let Some(symbol) = index.at(function.name.location)
            {
                functions
                    .entry(symbol)
                    .or_insert((&**function, statement.location));
            }
        }
        Self(functions)
    }

    pub fn iter(&self) -> impl Iterator<Item = (SymbolId, &'a Function)> {
        self.0
            .iter()
            .map(|(symbol, (function, _))| (*symbol, *function))
    }
}

struct Outliner<'a> {
    program: &'a Program,
    index: &'a Index,
    functions: &'a Functions<'a>,
}

impl Outliner<'_> {
    fn items(&self, scope: ScopeId) -> Vec<OutlineItem> {
        let mut items: Vec<_> = self
            .symbols_within(scope)
            .into_iter()
            .filter_map(|symbol| self.item(symbol))
            .collect();

        items.sort_by_key(|item| {
            let place = item.selection;

            (
                self.program.position(place.file),
                place.start_line,
                place.start_column,
            )
        });
        items
    }

    /// Lo que declara un ámbito y sus bloques, sin entrar en otras funciones: las variables de los bloques se presentan junto
    /// a su función.
    fn symbols_within(&self, scope: ScopeId) -> Vec<SymbolId> {
        let mut symbols: Vec<_> = self.index.scope(scope).symbols().collect();

        for inside in self.index.inside(scope) {
            if self.index.scope(inside).kind == ScopeKind::Block {
                symbols.extend(self.symbols_within(inside));
            }
        }
        symbols
    }

    fn item(&self, id: SymbolId) -> Option<OutlineItem> {
        let symbol = self.index.symbol(id);
        let selection = symbol.definition().filter(|_| !symbol.is_receiver)?;
        let kind = symbol.main_kind()?;
        let mut location = selection;
        let mut children = Vec::new();
        let (kind, detail) = match kind {
            DeclaredKind::Function => {
                let declared = self.functions.0.get(&id);
                let mut detail = String::new();

                if let Some((function, whole)) = declared {
                    location = selection.to(*whole);
                    detail = describe_parameters(function);
                    if let Some(scope) = self.index.scope_of(function) {
                        children = self.items(scope);
                    }
                }

                let kind = if symbol.name.contains('.') {
                    OutlineKind::Method
                } else {
                    OutlineKind::Function
                };

                (kind, format!("({detail})"))
            }
            DeclaredKind::Parameter => (OutlineKind::Parameter, "parámetro".to_owned()),
            DeclaredKind::Variable => (OutlineKind::Variable, "variable implícita".to_owned()),
            DeclaredKind::Structure => {
                if let Some(structure) = self.index.structure(self.program, id) {
                    location = selection.to(structure.location);
                    children = structure
                        .fields
                        .iter()
                        .map(|field| OutlineItem {
                            name: field.name.text.clone(),
                            detail: field.value_type.text.clone(),
                            kind: OutlineKind::Field,
                            location: field.location,
                            selection: field.name.location,
                            children: Vec::new(),
                            symbol: None,
                        })
                        .collect();
                }
                (OutlineKind::Structure, "estructura".to_owned())
            }
        };

        Some(OutlineItem {
            name: symbol.name.clone(),
            detail,
            kind,
            location,
            selection,
            children,
            symbol: Some(id),
        })
    }
}

/// `a, b[]`.
fn describe_parameters(function: &Function) -> String {
    function
        .parameters
        .iter()
        .map(|parameter| parameter.name.text.clone() + &"[]".repeat(parameter.dimensions))
        .collect::<Vec<_>>()
        .join(", ")
}
