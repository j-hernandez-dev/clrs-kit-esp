//! A qué se refiere cada nombre de un programa analizado. Es lo que un editor necesita para ir a una declaración, buscar los
//! usos de algo o cambiarle el nombre.

use std::collections::HashMap;

use catalogo::RECEIVER;

use crate::ast::{ExpressionKind, Function, Structure};
use crate::location::{FileId, Location};
use crate::program::Program;
use crate::semantics::symbols::{Names, Scope, ScopeId, ScopeKind, Symbol, SymbolId};
use crate::semantics::usages::Usages;

/// Los nombres de un programa, tenga o no errores.
#[derive(Debug)]
pub struct Index {
    symbols: Vec<Symbol>,
    scopes: Vec<Scope>,
    mentions: Vec<Mention>,
    /// El símbolo de cada lugar.
    places: HashMap<Location, SymbolId>,
    /// El ámbito de cada función, por el lugar de su nombre.
    functions: HashMap<Location, ScopeId>,
    /// Cada estructura: su símbolo, su archivo y su lugar en él.
    structures: Vec<(SymbolId, FileId, usize)>,
    methods: Vec<Method>,
}

/// Un lugar donde está escrito un nombre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mention {
    /// Dónde.
    pub place: Location,
    /// A qué se refiere. La llamada a un método se menciona una vez por cada uno que se llame así: cuál es se sabe al ejecutar.
    pub symbol: SymbolId,
    /// El ámbito desde el que se usa.
    pub scope: ScopeId,
    /// Si se usa lo que nombra, y no se declara ni se le da un valor.
    pub is_read: bool,
}

/// Un método de una estructura.
#[derive(Debug)]
pub struct Method {
    /// Su estructura.
    pub structure: SymbolId,
    /// Su nombre, sin el de ella.
    pub name: String,
    /// La función que es.
    pub symbol: SymbolId,
}

impl Index {
    /// El ámbito que reúne los archivos del programa.
    pub const PROGRAM: ScopeId = Names::PROGRAM;

    pub(crate) fn new(names: Names<'_>, usages: &Usages<'_>) -> Self {
        let program = names.program;
        let mut mentions: Vec<_> = names
            .found
            .iter()
            .map(|(&place, &found)| Mention { place, ..found })
            .collect();

        for usage in &usages.method_calls {
            if let ExpressionKind::MethodCall { method, .. } = &usage.expression.kind {
                let scope = usage
                    .owner
                    .map_or(Self::PROGRAM, |function| names.scope_of(function));

                mentions.extend(names.methods_from(method.location.file, &method.text).map(
                    |found| Mention {
                        place: method.location,
                        symbol: found.symbol,
                        scope,
                        is_read: true,
                    },
                ));
            }
        }
        // Los métodos que puede ser una llamada quedan en el orden de sus estructuras.
        mentions.sort_by_key(|mention| {
            let place = mention.place;

            (
                program.position(place.file),
                place.start_line,
                place.start_column,
            )
        });

        let structures = names
            .structures
            .iter()
            .filter_map(|(symbol, structure)| {
                let file = structure.location.file;
                let place = program
                    .tree(file)?
                    .structures
                    .iter()
                    .position(|other| std::ptr::eq(other, *structure))?;

                Some((*symbol, file, place))
            })
            .collect();
        let methods = names
            .methods
            .iter()
            .map(|method| Method {
                structure: method.structure,
                name: method.name.to_owned(),
                symbol: method.symbol,
            })
            .collect();

        Self {
            mentions,
            structures,
            methods,
            places: names
                .found
                .into_iter()
                .map(|(place, mention)| (place, mention.symbol))
                .collect(),
            symbols: names.symbols,
            scopes: names.scopes,
            functions: names.function_scopes,
        }
    }

    /// Todos los lugares donde está escrito algún nombre, en el orden del programa.
    pub fn mentions(&self) -> &[Mention] {
        &self.mentions
    }

    /// Un símbolo.
    pub fn symbol(&self, id: SymbolId) -> &Symbol {
        &self.symbols[id.0]
    }

    /// Un ámbito.
    pub fn scope(&self, id: ScopeId) -> &Scope {
        &self.scopes[id.0]
    }

    /// Los ámbitos que hay directamente dentro de otro.
    pub fn inside(&self, outer: ScopeId) -> impl Iterator<Item = ScopeId> {
        self.scopes
            .iter()
            .enumerate()
            .filter(move |(_, scope)| scope.parent == Some(outer))
            .map(|(index, _)| ScopeId(index))
    }

    /// A qué se refiere el nombre que está en un lugar. Nada, si no existe.
    pub fn at(&self, place: Location) -> Option<SymbolId> {
        self.places.get(&place).copied()
    }

    /// El ámbito de una función del programa.
    pub fn scope_of(&self, function: &Function) -> Option<ScopeId> {
        self.functions.get(&function.name.location).copied()
    }

    /// El símbolo de `este` en un método.
    pub fn receiver(&self, method: &Function) -> Option<SymbolId> {
        method.structure.as_ref()?;
        self.scope(self.scope_of(method)?).own(RECEIVER)
    }

    /// El ámbito de la función que contiene a otro, o el del programa si no está en ninguna.
    pub fn owner(&self, scope: ScopeId) -> ScopeId {
        let mut current = scope;

        while let Scope {
            kind: ScopeKind::Block,
            parent: Some(parent),
            ..
        } = self.scope(current)
        {
            current = *parent;
        }
        current
    }

    /// Busca un nombre hacia afuera, lo vea o no el archivo.
    pub fn resolve(&self, scope: ScopeId, name: &str) -> Option<SymbolId> {
        let mut next = Some(scope);

        while let Some(current) = next {
            let scope = self.scope(current);

            if let Some(found) = scope.own(name) {
                return Some(found);
            }
            next = scope.parent;
        }
        None
    }

    /// Las estructuras, en el orden en que se declaran. `program` es el analizado.
    pub fn structures<'a>(
        &self,
        program: &'a Program,
    ) -> impl Iterator<Item = (SymbolId, &'a Structure)> {
        self.structures.iter().filter_map(|&(symbol, file, place)| {
            Some((symbol, program.tree(file)?.structures.get(place)?))
        })
    }

    /// Una estructura, por su símbolo.
    pub fn structure<'a>(&self, program: &'a Program, id: SymbolId) -> Option<&'a Structure> {
        self.structures(program)
            .find(|(symbol, _)| *symbol == id)
            .map(|(_, structure)| structure)
    }

    /// Los métodos de todas las estructuras.
    pub fn methods(&self) -> &[Method] {
        &self.methods
    }
}
