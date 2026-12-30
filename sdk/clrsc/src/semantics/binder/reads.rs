//! El uso de un nombre. Si todavía no hay ninguno visible, se decide al terminar su región, cuando ya se
//! conocen todos los que declara.

use catalogo::memory::Type;
use catalogo::{Library, RECEIVER, memory};

use super::super::symbols::{Names, ScopeId, ScopeKind, Symbol, SymbolId};
use super::Binder;
use crate::ast::Expression;
use crate::errors::{Code, Data, Error};
use crate::location::{FileId, Location};
use crate::semantics::rules::{variable_for, with_similar};
use crate::text::{find_similar, suggest};

/// Un nombre que se usa, y para qué.
#[derive(Clone, Copy)]
pub(super) struct Read<'a> {
    pub place: Location,
    pub name: &'a str,
    pub scope: ScopeId,
    /// Si se guarda algo en una de sus posiciones.
    pub is_position_write: bool,
    /// El campo o el método que se usa de él, como en `nodo.clave`.
    pub member: Option<&'a str>,
    /// Si está donde una función pide un tipo.
    pub is_type: bool,
    /// Lo que recibe, si es el nombre de una función a la que se llama.
    pub arguments: Option<&'a [Expression]>,
}

impl<'a> Read<'a> {
    pub const fn new(place: Location, name: &'a str, scope: ScopeId) -> Self {
        Self {
            place,
            name,
            scope,
            is_position_write: false,
            member: None,
            is_type: false,
            arguments: None,
        }
    }
}

impl<'a> Binder<'a> {
    pub(super) fn read(&mut self, read: Read<'a>) {
        match self.visible(read.name, read.place.file, |_| true) {
            Some(symbol) => self.names.bind_read(read.place, symbol, read.scope),
            None => self.region.pending.push(read),
        }
    }

    /// Un nombre ya declarado entre el bloque actual y su función.
    pub(super) fn visible(
        &self,
        name: &str,
        file: FileId,
        accepts: impl Fn(&Symbol) -> bool,
    ) -> Option<SymbolId> {
        self.names
            .chain(self.scope)
            .filter_map(|scope| self.names.own(scope, name))
            .find(|&id| accepts(self.names.symbol(id)) && self.names.is_visible(id, file))
    }

    /// Decide lo que quedó pendiente al terminar una región.
    pub(super) fn classify_pending(&mut self, boundary: ScopeId) {
        let mut pending = std::mem::take(&mut self.region.pending);

        // Primero las escrituras: si falta crear el arreglo, sus lecturas fallan por lo mismo.
        pending.sort_by_key(|read| !read.is_position_write);
        for read in pending {
            if let Some(error) = self.classify(boundary, read) {
                self.report(error);
            }
        }
    }

    fn classify(&mut self, boundary: ScopeId, read: Read<'a>) -> Option<Error> {
        let Read {
            place, name, scope, ..
        } = read;
        let file = place.file;
        let outer = self
            .names
            .resolve(self.names.scope(boundary).parent, name, file);
        let is_later = self
            .names
            .chain(scope)
            .filter_map(|scope| self.names.own(scope, name))
            .any(|id| self.names.is_visible(id, file));

        if is_later {
            // De una variable que se llama como una estructura ya se avisó.
            return self.names.structure(name, file).is_none().then(|| {
                let is_function = self.names.scope(boundary).kind == ScopeKind::Function;

                explain_early_use(place, name, outer.is_some() && is_function)
            });
        }

        // Fuera de toda función, asignar un nombre dentro de un bloque no oculta la función de biblioteca
        // del mismo nombre después de él.
        if outer.is_none() || boundary != Names::PROGRAM {
            let declarations: Vec<_> = self
                .region
                .declarations
                .get(name)
                .into_iter()
                .flatten()
                .filter(|declaration| self.names.program.sees(file, declaration.file))
                .collect();

            if !declarations.is_empty() {
                let is_loop = declarations.iter().all(|declaration| declaration.is_loop);

                return Some(explain_out_of_scope(place, name, is_loop));
            }
        }

        if let Some(outer) = outer {
            self.names.bind_read(place, outer, read.scope);
            return None;
        }
        if self.region.missing_arrays.contains(name) {
            return None;
        }
        if read.is_position_write {
            self.region.missing_arrays.insert(name);
            return Some(explain_missing_array(place, name));
        }

        Some(match Library::of(name) {
            Some(library) => explain_missing_library(place, name, library),
            None => self.explain_undefined(read),
        })
    }

    /// Un nombre que no existe, según lo que se esperaba en su lugar.
    fn explain_undefined(&self, read: Read<'_>) -> Error {
        let Read { place, name, .. } = read;
        let file = place.file;
        let structures = || self.names.structures_from(file);

        if name == RECEIVER && self.names.program.uses(file, Library::Memory) {
            let example = structures()
                .next()
                .map_or("Nodo", |(_, structure)| &structure.name.text);

            return Error::new(
                Code::Receiver,
                format!("«este» sólo existe dentro de un método, como «{example}.Mostrar()»."),
                place,
            );
        }

        if let Some(arguments) = read.arguments
            && let Some(method) = self.names.methods_from(file, name).next()
        {
            return self.explain_method_as_function(
                read,
                arguments,
                method.structure,
                method.parameter_count,
            );
        }

        if read.is_type {
            let similar = find_similar(
                name,
                structures()
                    .map(|(_, structure)| structure.name.text.as_str())
                    .chain(Type::ALL.map(Type::name)),
            );

            return with_similar(
                similar,
                Error::new(
                    Code::UndefinedStructure,
                    format!(
                        "No hay ningún tipo ni ninguna estructura «{name}».{}",
                        suggest(similar)
                    ),
                    place,
                ),
            );
        }

        let owner = read.member.and_then(|member| {
            structures().find(|(symbol, structure)| {
                structure
                    .fields
                    .iter()
                    .any(|field| field.name.text == member)
                    || self
                        .names
                        .methods_of(*symbol)
                        .any(|method| method.name == member)
            })
        });
        let message = match owner {
            Some((_, structure)) => format!(
                "«{name}» no existe todavía. Antes de usar sus campos hay que reservarlo, \
                 como en «{name} = {}({})».",
                memory::RESERVE,
                structure.name.text
            ),
            None => format!("El identificador «{name}» no está definido."),
        };

        Error::new(Code::UndefinedName, message, place)
    }

    /// `Ver(x)`, si `Ver` es un método. `x` ya es el puntero; en `Depositar(50)` falta, y dentro de otro
    /// método es `este`.
    fn explain_method_as_function(
        &self,
        read: Read<'_>,
        arguments: &[Expression],
        structure: SymbolId,
        parameter_count: usize,
    ) -> Error {
        let structure = &self.names.symbol(structure).name;
        let mut values: Vec<_> = arguments.iter().map(ToString::to_string).collect();
        let object = if values.len() > parameter_count {
            values.remove(0)
        } else if self
            .names
            .resolve(Some(read.scope), RECEIVER, read.place.file)
            .is_some()
        {
            RECEIVER.to_owned()
        } else {
            variable_for(structure)
        };

        Error::new(
            Code::InvalidMethod,
            format!(
                "«{name}» es un método de «{structure}», y se llama con un puntero: \
                 «{object}.{name}({})».",
                values.join(", "),
                name = read.name
            ),
            read.place,
        )
    }
}

/// `hides_outer`: la función asigna el nombre de una variable de fuera y, por tanto, es suya.
fn explain_early_use(place: Location, name: &str, hides_outer: bool) -> Error {
    let message = if hides_outer {
        format!(
            "En esta función, «{name}» es una variable local y se usa antes de asignarle un valor. \
             Una función no modifica la variable exterior del mismo nombre."
        )
    } else {
        format!("La variable «{name}» se usa antes de asignarle un valor.")
    };

    Error::new(Code::UsedBeforeAssignment, message, place).with_data(Data::UsedBeforeAssignment {
        name: name.to_owned(),
        hides_outer,
    })
}

fn explain_out_of_scope(place: Location, name: &str, is_loop_variable: bool) -> Error {
    let message = if is_loop_variable {
        format!(
            "La variable «{name}» sólo existe dentro del ciclo «para» que la controla. \
             Para usarla después del ciclo, asígnale un valor antes de él."
        )
    } else {
        format!(
            "La variable «{name}» sólo existe dentro del bloque donde se asignó. \
             Para usarla aquí, asígnale un valor antes de ese bloque."
        )
    };

    Error::new(Code::OutOfScope, message, place).with_data(Data::OutOfScope {
        name: name.to_owned(),
        is_loop_variable,
    })
}

/// Guardar en una posición no crea el arreglo.
fn explain_missing_array(place: Location, name: &str) -> Error {
    Error::new(
        Code::ArrayNotCreated,
        format!(
            "El arreglo «{name}» no existe todavía. Créalo antes de usar sus posiciones con \
             «{name} = []»."
        ),
        place,
    )
    .with_data(Data::ArrayNotCreated {
        name: name.to_owned(),
    })
}

fn explain_missing_library(place: Location, name: &str, library: Library) -> Error {
    let (what, use_it) = if memory::is_type(name) {
        ("El tipo", "usarlo")
    } else {
        ("La función", "usarla")
    };
    let library_name = library.name();

    Error::new(
        Code::LibraryNotIncluded,
        format!(
            "{what} «{name}» es de «{library_name}». Para {use_it}, agrega \
             «incluir \"{library_name}\"» al inicio del archivo."
        ),
        place,
    )
    .with_data(Data::MissingLibrary {
        name: name.to_owned(),
        library,
    })
}
