//! Lo que nombra cada nombre, y dónde se puede usar.

use std::collections::HashMap;

use catalogo::{Library, RECEIVER};

use crate::ast::{Function, Structure};
use crate::errors::DeclaredKind;
use crate::index::Mention;
use crate::location::{FileId, Location};
use crate::program::Program;

/// Uno de los símbolos de un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct SymbolId(pub(crate) usize);

impl SymbolId {
    /// Su lugar entre todos los símbolos.
    pub const fn index(self) -> usize {
        self.0
    }
}

/// Uno de los ámbitos de un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ScopeId(pub(crate) usize);

/// Lo que nombra un nombre: una variable, una función, un parámetro, una estructura o algo de una
/// biblioteca. Si se declara más de una vez, sigue siendo el mismo.
#[derive(Debug)]
pub struct Symbol {
    /// Cómo se llama. Un método lleva delante el nombre de su estructura.
    pub name: String,
    /// Lo que fue al declararse por primera vez. Nada, si es de una biblioteca.
    pub kind: Option<DeclaredKind>,
    /// Dónde existe.
    pub scope: ScopeId,
    /// La biblioteca que hay que incluir para usarlo.
    pub library: Option<Library>,
    /// La primera de cada clase en cada archivo.
    pub declarations: Vec<Declaration>,
    /// Si es `este`, que nadie declara.
    pub is_receiver: bool,
}

/// Dónde se declara un nombre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Declaration {
    /// Qué declara.
    pub kind: DeclaredKind,
    /// El lugar del nombre.
    pub location: Location,
}

impl Symbol {
    /// Si alguna de sus declaraciones es de una clase.
    pub fn is(&self, kind: DeclaredKind) -> bool {
        self.declarations
            .iter()
            .any(|declaration| declaration.kind == kind)
    }

    /// Un nombre que siempre es esa función: ninguna asignación lo cambia.
    pub fn is_only_function(&self) -> bool {
        self.is(DeclaredKind::Function)
            && !self.is(DeclaredKind::Variable)
            && !self.is(DeclaredKind::Parameter)
    }

    /// Lo que es sobre todo, si se declara de varias formas.
    pub fn main_kind(&self) -> Option<DeclaredKind> {
        [
            DeclaredKind::Function,
            DeclaredKind::Parameter,
            DeclaredKind::Variable,
        ]
        .into_iter()
        .find(|kind| self.is(*kind))
        .or(self.kind)
    }

    /// Dónde nace: la primera declaración de lo que es sobre todo. Nada, si es de una biblioteca.
    pub fn definition(&self) -> Option<Location> {
        let kind = self.main_kind();

        self.declarations
            .iter()
            .find(|declaration| Some(declaration.kind) == kind)
            .or(self.declarations.first())
            .map(|declaration| declaration.location)
    }

    /// Una estructura que se llama como otra cosa. Es un error que ya se avisó, y no hay más que decir de
    /// sus usos.
    pub fn is_ambiguous_structure(&self) -> bool {
        self.is(DeclaredKind::Structure)
            && self
                .declarations
                .iter()
                .any(|declaration| declaration.kind != DeclaredKind::Structure)
    }
}

/// Dónde se puede usar un nombre. El programa y cada función abren un ámbito; dentro, los cuerpos de `si`,
/// `sino`, `mientras` y `para`, y el propio `para` para su variable, abren bloques.
#[derive(Debug)]
pub struct Scope {
    /// Qué lo abre.
    pub kind: ScopeKind,
    /// El que lo contiene.
    pub parent: Option<ScopeId>,
    names: HashMap<String, SymbolId>,
}

impl Scope {
    /// Un nombre declarado en él, y no en uno exterior.
    pub fn own(&self, name: &str) -> Option<SymbolId> {
        self.names.get(name).copied()
    }

    /// Todos los que declara, sin ningún orden.
    pub fn symbols(&self) -> impl Iterator<Item = SymbolId> {
        self.names.values().copied()
    }
}

/// Lo que abre un ámbito.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScopeKind {
    /// Lo que ya existe antes del programa: las bibliotecas.
    Environment,
    /// Todos los archivos del programa.
    Program,
    /// Una función o un método.
    Function,
    /// El cuerpo de una instrucción, o un `para`.
    Block,
}

/// Todos los símbolos de un programa y a cuál se refiere cada nombre escrito.
#[derive(Debug)]
pub(crate) struct Names<'a> {
    pub program: &'a Program,
    pub(crate) symbols: Vec<Symbol>,
    pub(crate) scopes: Vec<Scope>,
    /// A qué se refiere cada nombre, por el lugar donde está escrito.
    pub(crate) found: HashMap<Location, Mention>,
    /// El ámbito de cada función, por el lugar donde está su nombre.
    pub(crate) function_scopes: HashMap<Location, ScopeId>,
    /// Las estructuras, en el orden en que se declaran.
    pub structures: Vec<(SymbolId, &'a Structure)>,
    /// Los métodos de cada estructura.
    pub methods: Vec<Method<'a>>,
}

/// Un método, por la estructura a la que pertenece.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Method<'a> {
    pub structure: SymbolId,
    pub name: &'a str,
    pub symbol: SymbolId,
    pub parameter_count: usize,
}

impl<'a> Names<'a> {
    pub const ENVIRONMENT: ScopeId = ScopeId(0);
    pub const PROGRAM: ScopeId = ScopeId(1);

    pub fn new(program: &'a Program) -> Self {
        let scope = |kind, parent| Scope {
            kind,
            parent,
            names: HashMap::new(),
        };
        let mut names = Self {
            program,
            symbols: Vec::new(),
            scopes: vec![
                scope(ScopeKind::Environment, None),
                scope(ScopeKind::Program, Some(Self::ENVIRONMENT)),
            ],
            found: HashMap::new(),
            function_scopes: HashMap::new(),
            structures: Vec::new(),
            methods: Vec::new(),
        };

        for library in Library::ALL {
            names.add_library(library);
        }
        names
    }

    fn add_library(&mut self, library: Library) {
        let types = catalogo::memory::Type::ALL
            .into_iter()
            .filter(|_| library == Library::Memory)
            .map(catalogo::memory::Type::name);

        for name in library
            .functions()
            .iter()
            .map(|function| function.name)
            .chain(types)
        {
            self.add(name, None, Self::ENVIRONMENT, Some(library));
        }
    }

    fn add(
        &mut self,
        name: &str,
        kind: Option<DeclaredKind>,
        scope: ScopeId,
        library: Option<Library>,
    ) -> SymbolId {
        let id = SymbolId(self.symbols.len());

        self.symbols.push(Symbol {
            name: name.to_owned(),
            kind,
            scope,
            library,
            declarations: Vec::new(),
            is_receiver: false,
        });
        self.scopes[scope.0].names.insert(name.to_owned(), id);
        id
    }

    /// Declara un nombre en un ámbito. Si ya estaba, añade la declaración.
    pub fn define(
        &mut self,
        scope: ScopeId,
        name: &str,
        kind: DeclaredKind,
        location: Location,
    ) -> SymbolId {
        let id = self
            .own(scope, name)
            .unwrap_or_else(|| self.add(name, Some(kind), scope, None));

        self.declare(id, kind, location);
        id
    }

    /// Añade una declaración a un símbolo. De las que se repiten en un archivo basta con la primera.
    pub fn declare(&mut self, id: SymbolId, kind: DeclaredKind, location: Location) {
        let declarations = &mut self.symbols[id.0].declarations;
        let is_known = declarations
            .iter()
            .any(|known| known.kind == kind && known.location.file == location.file);

        if !is_known {
            declarations.push(Declaration { kind, location });
        }
    }

    pub fn mark_receiver(&mut self, id: SymbolId) {
        self.symbols[id.0].is_receiver = true;
    }

    pub fn open(&mut self, kind: ScopeKind, parent: ScopeId) -> ScopeId {
        self.scopes.push(Scope {
            kind,
            parent: Some(parent),
            names: HashMap::new(),
        });
        ScopeId(self.scopes.len() - 1)
    }

    /// Abre el ámbito de una función.
    pub fn open_function(&mut self, function: &Function, parent: ScopeId) -> ScopeId {
        let scope = self.open(ScopeKind::Function, parent);

        self.function_scopes.insert(function.name.location, scope);
        scope
    }

    /// El ámbito de una función del programa.
    pub fn scope_of(&self, function: &Function) -> ScopeId {
        self.function_scopes[&function.name.location]
    }

    /// El símbolo de `este` en un método.
    pub fn receiver(&self, method: &Function) -> Option<SymbolId> {
        self.own(self.scope_of(method), RECEIVER)
            .filter(|_| method.structure.is_some())
    }

    /// El ámbito de la función que contiene a otro, o el del programa si no está en ninguna.
    pub fn owner(&self, scope: ScopeId) -> ScopeId {
        self.chain(scope).last().unwrap_or(scope)
    }

    pub fn scope(&self, id: ScopeId) -> &Scope {
        &self.scopes[id.0]
    }

    pub fn symbol(&self, id: SymbolId) -> &Symbol {
        &self.symbols[id.0]
    }

    pub const fn symbol_count(&self) -> usize {
        self.symbols.len()
    }

    /// Apunta qué símbolo declara o cambia un nombre.
    pub fn bind(&mut self, place: Location, symbol: SymbolId, scope: ScopeId) {
        self.mention(place, symbol, scope, false);
    }

    /// Apunta a qué se refiere un nombre que se usa.
    pub fn bind_read(&mut self, place: Location, symbol: SymbolId, scope: ScopeId) {
        self.mention(place, symbol, scope, true);
    }

    fn mention(&mut self, place: Location, symbol: SymbolId, scope: ScopeId, is_read: bool) {
        self.found.insert(
            place,
            Mention {
                place,
                symbol,
                scope,
                is_read,
            },
        );
    }

    /// A qué se refiere el nombre que está en un lugar. Nada, si no existe.
    pub fn at(&self, place: Location) -> Option<SymbolId> {
        self.found.get(&place).map(|mention| mention.symbol)
    }

    /// Lo mismo, con el símbolo.
    pub fn symbol_at(&self, place: Location) -> Option<&Symbol> {
        self.at(place).map(|id| self.symbol(id))
    }

    /// Si el nombre que está en un lugar es de una biblioteca, y no uno del programa que se llama igual.
    pub fn is_library(&self, place: Location) -> bool {
        self.symbol_at(place)
            .is_some_and(|symbol| symbol.library.is_some())
    }

    /// Un nombre declarado en ese ámbito, y no en uno exterior.
    pub fn own(&self, scope: ScopeId, name: &str) -> Option<SymbolId> {
        self.scope(scope).own(name)
    }

    /// Los ámbitos desde uno hasta el de su función, o hasta el del programa si no está en ninguna.
    pub fn chain(&self, scope: ScopeId) -> impl Iterator<Item = ScopeId> {
        let mut next = Some(scope);

        std::iter::from_fn(move || {
            let current = next?;
            let scope = self.scope(current);

            next = scope.parent.filter(|_| scope.kind == ScopeKind::Block);
            Some(current)
        })
    }

    /// Si un archivo puede usar un símbolo: los nombres del programa, si ve alguna de sus declaraciones; los
    /// de una biblioteca, si la incluye.
    pub fn is_visible(&self, id: SymbolId, file: FileId) -> bool {
        let symbol = self.symbol(id);

        match symbol.library {
            Some(library) => self.program.uses(file, library),
            None => symbol.scope != Self::PROGRAM || self.is_declared_in_view(id, file),
        }
    }

    /// Si alguna de sus declaraciones está en un archivo que otro ve.
    pub fn is_declared_in_view(&self, id: SymbolId, file: FileId) -> bool {
        self.symbol(id)
            .declarations
            .iter()
            .any(|declaration| self.program.sees(file, declaration.location.file))
    }

    /// Busca hacia afuera un nombre que un archivo pueda ver. El que declara un archivo que no ve no oculta
    /// la función de biblioteca que sí ve.
    pub fn resolve(&self, scope: Option<ScopeId>, name: &str, file: FileId) -> Option<SymbolId> {
        let mut next = scope;

        while let Some(current) = next {
            if let Some(id) = self.own(current, name)
                && self.is_visible(id, file)
            {
                return Some(id);
            }
            next = self.scope(current).parent;
        }
        None
    }

    /// La estructura con ese nombre que ve un archivo.
    pub fn structure(&self, name: &str, file: FileId) -> Option<SymbolId> {
        self.own(Self::PROGRAM, name)
            .filter(|&id| self.symbol(id).is(DeclaredKind::Structure) && self.is_visible(id, file))
    }

    /// Las estructuras que puede usar un archivo.
    pub fn structures_from(&self, file: FileId) -> impl Iterator<Item = (SymbolId, &'a Structure)> {
        self.structures
            .iter()
            .copied()
            .filter(move |(_, structure)| self.program.sees(file, structure.location.file))
    }

    /// Los métodos de una estructura.
    pub fn methods_of(&self, structure: SymbolId) -> impl Iterator<Item = &Method<'a>> {
        self.methods
            .iter()
            .filter(move |method| method.structure == structure)
    }

    /// Los métodos con un nombre de las estructuras que puede usar un archivo.
    pub fn methods_from(&self, file: FileId, name: &str) -> impl Iterator<Item = &Method<'a>> {
        self.structures_from(file)
            .filter_map(move |(structure, _)| {
                self.methods_of(structure)
                    .find(|method| method.name == name)
            })
    }
}
