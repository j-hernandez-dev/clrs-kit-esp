//! Lo que se sabe con seguridad de cada variable en un punto del programa.

use std::collections::HashMap;

use catalogo::memory::Type;
use clrsc::{Location, SymbolId};

/// Cómo tiene una variable su bloque.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ownership {
    Manual,
    Owned,
    Shared,
    ReadLoan,
    WriteLoan,
    Weak,
}

impl Ownership {
    /// Si la variable es dueña de su bloque, que se libera con ella.
    pub const fn is_owner(self) -> bool {
        matches!(self, Self::Owned | Self::Shared)
    }
}

/// Por qué una variable ya no sirve.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cause {
    /// Pasó su propiedad.
    Moved,
    /// Se liberó su bloque.
    Released,
    /// Dejó de ser uno de sus dueños.
    Left,
    /// Su bloque cambió de tamaño, y de sitio.
    Resized,
    /// Era un préstamo, y terminó.
    LoanEnded,
}

/// Dónde y por qué una variable dejó de servir.
#[derive(Debug, Clone, Copy)]
pub struct Ending {
    pub cause: Cause,
    pub location: Location,
    /// Falso, si pudo valer NULO al terminar.
    pub is_certain: bool,
}

/// Qué guarda un bloque.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Held {
    Type(Type),
    Structure(SymbolId),
}

/// Lo que se sabe de un valor. Nada, donde no se sabe.
#[derive(Debug, Clone, Copy)]
pub struct Fact {
    /// Qué guarda su bloque.
    pub held: Option<Held>,
    /// Cuántos elementos tiene, si es fijo.
    pub count: Option<u64>,
    pub ownership: Option<Ownership>,
    /// Dónde nació el puntero: dos variables con el mismo apuntan al mismo bloque.
    pub site: Option<Location>,
    /// De un préstamo, la variable que tiene el bloque, si se sabe que es su dueña.
    pub owner: Option<SymbolId>,
    pub is_null: bool,
    /// Si puede valer NULO.
    pub is_nullable: bool,
    /// Si ya no sirve.
    pub ended: Option<Ending>,
}

pub const UNKNOWN: Fact = Fact {
    held: None,
    count: None,
    ownership: None,
    site: None,
    owner: None,
    is_null: false,
    is_nullable: true,
    ended: None,
};

/// `NULO`.
pub const NOTHING: Fact = Fact {
    is_null: true,
    ..UNKNOWN
};

impl Fact {
    /// Lo que vale para los dos. De NULO y de un puntero queda lo que se sabe del puntero.
    pub fn join(self, other: Self) -> Self {
        if self.is_null != other.is_null {
            let known = if self.is_null { other } else { self };

            return if known.ended.is_none() {
                Self {
                    is_nullable: true,
                    ..known
                }
            } else {
                Self {
                    held: known.held,
                    ..UNKNOWN
                }
            };
        }

        Self {
            held: self.held.filter(|_| self.held == other.held),
            count: self.count.filter(|_| self.count == other.count),
            ownership: self.ownership.filter(|_| self.ownership == other.ownership),
            site: self.site.filter(|_| self.site == other.site),
            owner: self.owner.filter(|_| self.owner == other.owner),
            is_null: self.is_null,
            is_nullable: self.is_nullable || other.is_nullable,
            ended: match (self.ended, other.ended) {
                (Some(left), Some(right)) if left.cause == right.cause => Some(Ending {
                    is_certain: left.is_certain && right.is_certain,
                    ..left
                }),
                _ => None,
            },
        }
    }

    /// Si se sabe lo mismo de los dos. Dónde terminó cada uno no importa.
    pub fn is_same(&self, other: &Self) -> bool {
        let ending = |fact: &Self| fact.ended.map(|ended| (ended.cause, ended.is_certain));

        self.is_null == other.is_null
            && self.is_nullable == other.is_nullable
            && self.held == other.held
            && self.count == other.count
            && self.ownership == other.ownership
            && self.site == other.site
            && self.owner == other.owner
            && ending(self) == ending(other)
    }
}

/// Lo que se sabe de cada variable en un punto. De las que no están no se sabe nada.
#[derive(Debug, Clone)]
pub struct State {
    facts: HashMap<SymbolId, Fact>,
    /// Falso después de `retornar` o de `LanzarError`: lo que sigue no se ejecuta.
    pub is_reachable: bool,
}

impl State {
    pub fn new() -> Self {
        Self {
            facts: HashMap::new(),
            is_reachable: true,
        }
    }

    pub fn get(&self, symbol: Option<SymbolId>) -> Fact {
        symbol
            .and_then(|symbol| self.facts.get(&symbol))
            .copied()
            .unwrap_or(UNKNOWN)
    }

    pub fn set(&mut self, symbol: Option<SymbolId>, fact: Fact) {
        if let Some(symbol) = symbol {
            self.facts.insert(symbol, fact);
        }
    }

    /// Cambia todas las variables que apuntan a un bloque.
    pub fn update_site(&mut self, site: Location, change: impl Fn(Fact) -> Fact) {
        for fact in self.facts.values_mut() {
            if fact.site == Some(site) {
                *fact = change(*fact);
            }
        }
    }

    /// Lo que se sabe si se puede llegar aquí por cualquiera de los dos caminos.
    pub fn join(self, other: Self) -> Self {
        if !self.is_reachable {
            return other;
        }
        if !other.is_reachable {
            return self;
        }

        Self {
            is_reachable: true,
            // Una variable que sólo recibió un valor en uno de los caminos no se puede usar después.
            facts: self
                .facts
                .into_iter()
                .filter_map(|(symbol, fact)| Some((symbol, fact.join(*other.facts.get(&symbol)?))))
                .collect(),
        }
    }

    pub fn is_same(&self, other: &Self) -> bool {
        self.is_reachable == other.is_reachable
            && self.facts.len() == other.facts.len()
            && self.facts.iter().all(|(symbol, fact)| {
                other
                    .facts
                    .get(symbol)
                    .is_some_and(|known| fact.is_same(known))
            })
    }
}
