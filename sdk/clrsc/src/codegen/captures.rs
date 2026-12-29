//! Qué variables comparte una función con las que declara dentro, y qué funciones hay que crear al ejecutar.
//!
//! Casi todas las funciones son siempre la misma, y se llaman directamente. Una que usa variables de la función o del
//! bloque que la contiene es distinta cada vez que se pasa por ahí: hay que crearla con esas variables. Las del nivel
//! principal no cuentan, porque sólo hay una de cada.

use std::collections::HashSet;

use crate::ast::ExpressionKind;
use crate::semantics::Meaning;
use crate::semantics::symbols::{Names, ScopeId, SymbolId};
use crate::semantics::usages::Parent;

pub(super) struct Captures {
    /// Las variables que otra función usa: van en una caja.
    shared: HashSet<SymbolId>,
    /// Las del nivel principal que una función cambia con `leer`: el programa no puede suponer que siguen igual después
    /// de llamarla.
    changed: HashSet<SymbolId>,
    /// Las funciones que usan variables de otra, por su ámbito.
    closures: HashSet<ScopeId>,
}

/// El uso de un nombre dentro de una función distinta de la que lo declara.
struct Use {
    symbol: SymbolId,
    /// Las funciones que hay entre el uso y la declaración.
    crossed: Vec<ScopeId>,
    /// Si es el nombre de una función que siempre es la misma, su ámbito.
    function: Option<ScopeId>,
}

impl Captures {
    pub fn find(meaning: &Meaning<'_>) -> Self {
        let uses = collect(meaning);
        let mut captures = Self {
            shared: HashSet::new(),
            changed: find_changed(meaning),
            closures: HashSet::new(),
        };
        let mut has_changed = true;

        // Usar una función que hay que crear obliga a crear también la que la usa.
        while has_changed {
            has_changed = false;
            for item in &uses {
                let is_shared = item
                    .function
                    .is_none_or(|function| captures.closures.contains(&function));

                if is_shared {
                    has_changed |= captures.shared.insert(item.symbol);
                    for &function in &item.crossed {
                        has_changed |= captures.closures.insert(function);
                    }
                }
            }
        }
        captures
    }

    /// Si una variable va en una caja.
    pub fn is_shared(&self, symbol: SymbolId) -> bool {
        self.shared.contains(&symbol)
    }

    /// Si es del nivel principal y alguna función la cambia.
    pub fn is_changed(&self, symbol: SymbolId) -> bool {
        self.changed.contains(&symbol)
    }

    /// Si una función usa variables de la que la contiene.
    pub fn is_closure(&self, function: ScopeId) -> bool {
        self.closures.contains(&function)
    }
}

fn find_changed(meaning: &Meaning<'_>) -> HashSet<SymbolId> {
    let Meaning { names, usages, .. } = meaning;

    usages
        .variables
        .iter()
        .filter(|usage| usage.owner.is_some() && matches!(usage.parent, Parent::Read))
        .filter_map(|usage| names.at(usage.expression.location))
        .filter(|&id| names.symbol(id).scope == Names::PROGRAM)
        .collect()
}

fn collect(meaning: &Meaning<'_>) -> Vec<Use> {
    let Meaning { names, usages, .. } = meaning;
    let declarations = usages.declarations(names);

    usages
        .variables
        .iter()
        .chain(&usages.indexed)
        .chain(&usages.calls)
        .filter_map(|usage| {
            let place = match &usage.expression.kind {
                ExpressionKind::Index { name, .. }
                | ExpressionKind::Call { function: name, .. } => name.location,
                _ => usage.expression.location,
            };
            let from = names.scope_of(usage.owner?);
            let id = names.at(place)?;
            let symbol = names.symbol(id);

            if symbol.library.is_some() || symbol.scope == Names::PROGRAM {
                return None;
            }

            let owner = names.owner(symbol.scope);
            let crossed: Vec<_> = functions_from(names, from)
                .take_while(|&function| function != owner)
                .collect();
            let function = symbol
                .is_only_function()
                .then(|| declarations.get(&id)?.first())
                .flatten()
                .map(|function| names.scope_of(function));

            (!crossed.is_empty()).then_some(Use {
                symbol: id,
                crossed,
                function,
            })
        })
        .collect()
}

/// Una función y las que la contienen, de dentro a fuera.
fn functions_from(names: &Names<'_>, function: ScopeId) -> impl Iterator<Item = ScopeId> {
    std::iter::successors(Some(function), |&current| {
        names
            .scope(current)
            .parent
            .map(|parent| names.owner(parent))
            .filter(|&owner| owner != Names::PROGRAM)
    })
}
