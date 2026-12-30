//! Lo que se declara: estructuras, funciones, métodos, parámetros y variables.

use std::collections::HashSet;

use catalogo::memory::{self, Type};
use catalogo::values::Kind as ValueKind;
use catalogo::{Library, RECEIVER, number_text};

use super::super::symbols::{Method, Names, SymbolId};
use super::{Binder, VariableDeclaration};
use crate::ast::{Expression, ExpressionKind, Function, Name, Structure};
use crate::errors::{Code, Data, Declared, DeclaredKind, Error};
use crate::location::Location;
use crate::paths::path_problem;
use crate::program::{invalid_path, repeated_library};
use crate::semantics::rules::{missing_memory, variable_for, with_similar};
use crate::text::{find_similar, list_names, suggest};

impl<'a> Binder<'a> {
    /// La forma de cada ruta y las bibliotecas repetidas del archivo principal. Lo que depende de otros
    /// archivos ya lo comprobó la unión.
    pub(super) fn check_includes(&mut self) {
        let mut libraries: Vec<(Library, &Name)> = Vec::new();

        for include in &self.names.program.main().includes {
            let path = &include.path;

            if let Some(problem) = path_problem(&path.text) {
                self.report(invalid_path(path, problem));
            } else if let Some(library) = Library::from_name(&path.text) {
                match libraries.iter().find(|(known, _)| *known == library) {
                    Some((_, first)) => self.report(repeated_library(path, library, first)),
                    None => libraries.push((library, path)),
                }
            }
        }
    }

    // ---- Estructuras

    pub(super) fn declare_structures(&mut self) {
        let program = self.names.program;

        for structure in program.structures() {
            self.declare_structure(structure);
        }
        for structure in program.structures() {
            self.check_fields(structure);
        }
    }

    fn declare_structure(&mut self, structure: &'a Structure) {
        let name = &structure.name;
        let existing = self.names.own(Names::PROGRAM, &name.text);

        if let Some(existing) = existing
            && !self.check_collision(existing, DeclaredKind::Structure, name.location)
        {
            let previous = self.previous(existing, DeclaredKind::Structure, name.location);

            self.report(Error::new(
                Code::DuplicateStructure,
                format!("La estructura «{}» ya fue declarada{previous}.", name.text),
                name.location,
            ));
        } else if let Some(library) = Library::of(&name.text)
            && self.names.program.uses(name.location.file, library)
        {
            let kind = if memory::is_type(&name.text) {
                "un tipo"
            } else {
                "una función"
            };

            self.report(Error::new(
                Code::StructureName,
                format!(
                    "«{}» ya es {kind} de «{}». La estructura necesita otro nombre.",
                    name.text,
                    library.name()
                ),
                name.location,
            ));
        }

        let symbol = self.names.define(
            Names::PROGRAM,
            &name.text,
            DeclaredKind::Structure,
            name.location,
        );

        self.names.bind(name.location, symbol, self.scope);
        if self
            .names
            .structures
            .iter()
            .all(|(known, _)| *known != symbol)
        {
            self.names.structures.push((symbol, structure));
        }
    }

    /// El tipo de cada campo es de la biblioteca: sin ella no hay estructuras.
    fn check_fields(&mut self, structure: &'a Structure) {
        let owner = &structure.name;
        let file = owner.location.file;

        if !self.names.program.uses(file, Library::Memory) {
            self.report(missing_memory(
                owner.location,
                &owner.text,
                &format!(
                    "Las estructuras son de «{}». Para declarar «{}»",
                    Library::Memory.name(),
                    owner.text
                ),
                "",
            ));
            return;
        }

        let mut names = HashSet::new();

        for field in &structure.fields {
            if !names.insert(&field.name.text) {
                self.report(Error::new(
                    Code::DuplicateField,
                    format!(
                        "El campo «{}» está repetido en la estructura «{}».",
                        field.name.text, owner.text
                    ),
                    field.name.location,
                ));
            }
            if memory::is_type(&field.value_type.text) {
                if let Some(known) = self.names.own(Names::ENVIRONMENT, &field.value_type.text) {
                    self.names
                        .bind_read(field.value_type.location, known, self.scope);
                }
            } else {
                let is_structure = self.names.structure(&field.value_type.text, file).is_some();

                self.report(explain_field_type(
                    &field.value_type,
                    &field.name.text,
                    is_structure,
                ));
            }
        }
    }

    /// Una función, una variable o un parámetro no puede llamarse como una estructura.
    fn check_structure_name(&mut self, name: &str, place: Location, kind: DeclaredKind) {
        if self.names.structure(name, place.file).is_none() {
            return;
        }

        let subject = match kind {
            DeclaredKind::Function => "La función",
            DeclaredKind::Parameter => "El parámetro",
            _ => "La variable",
        };
        let example = variable_for(name);
        let hint = if kind == DeclaredKind::Function || example == name {
            String::new()
        } else {
            format!(", como «{example}»")
        };

        self.report(Error::new(
            Code::StructureName,
            format!("«{name}» es una estructura. {subject} necesita otro nombre{hint}."),
            place,
        ));
    }

    // ---- Funciones

    pub(super) fn declare_function(&mut self, function: &'a Function) {
        if let Some(structure) = &function.structure {
            self.declare_method(function, structure);
            return;
        }

        let name = &function.name;
        let existing = self.names.own(self.scope, &name.text);

        self.check_structure_name(&name.text, name.location, DeclaredKind::Function);
        if let Some(existing) = existing
            && !self.check_collision(existing, DeclaredKind::Function, name.location)
            && self.names.symbol(existing).is(DeclaredKind::Function)
        {
            let previous = self.previous(existing, DeclaredKind::Function, name.location);

            self.report(Error::new(
                Code::DuplicateFunction,
                format!("La función «{}» ya fue declarada{previous}.", name.text),
                name.location,
            ));
        }

        let symbol = self.names.define(
            self.scope,
            &name.text,
            DeclaredKind::Function,
            name.location,
        );

        self.names.bind(name.location, symbol, self.scope);
        self.region.functions.push((function, self.scope));
    }

    /// `Persona.CumplirAnios()`: una función que sólo se alcanza con un puntero a su estructura, que está en
    /// el mismo archivo.
    fn declare_method(&mut self, function: &'a Function, structure: &'a Name) {
        let name = &function.name;
        let full_name = function.full_name();
        let owner = self.names.structure(&structure.text, name.location.file);
        let existing = self.names.own(self.scope, &full_name);

        if let Some(problem) = self.explain_method(function, structure, owner, existing.is_some()) {
            self.report(problem);
        }

        let symbol = self.names.define(
            self.scope,
            &full_name,
            DeclaredKind::Function,
            name.location,
        );

        self.names.bind(name.location, symbol, self.scope);
        self.region.functions.push((function, self.scope));

        if let Some(owner) = owner {
            self.names.bind_read(structure.location, owner, self.scope);
            // De uno repetido vale el primero.
            if self
                .names
                .methods_of(owner)
                .all(|method| method.name != name.text)
            {
                self.names.methods.push(Method {
                    structure: owner,
                    name: &name.text,
                    symbol,
                    parameter_count: function.parameters.len(),
                });
            }
        }
    }

    /// Por qué no se puede declarar un método ahí.
    fn explain_method(
        &self,
        function: &Function,
        structure: &Name,
        owner: Option<SymbolId>,
        is_repeated: bool,
    ) -> Option<Error> {
        let name = &function.name;
        let place = structure.location.to(name.location);
        let full_name = function.full_name();
        let file = place.file;
        let fail = |code, message| Some(Error::new(code, message, place));

        if !self.names.program.uses(file, Library::Memory) {
            return Some(missing_memory(
                place,
                &full_name,
                &format!(
                    "Los métodos son de «{}». Para declarar «{full_name}»",
                    Library::Memory.name()
                ),
                "",
            ));
        }
        if self.scope != Names::PROGRAM {
            return fail(
                Code::InvalidMethod,
                format!(
                    "Un método se declara en el nivel principal del archivo: \
                     «{full_name}» va sin sangría."
                ),
            );
        }

        let Some(owner) = owner else {
            let similar = find_similar(
                &structure.text,
                self.names
                    .structures_from(file)
                    .map(|(_, structure)| structure.name.text.as_str()),
            );

            return Some(with_similar(
                similar,
                Error::new(
                    Code::UndefinedStructure,
                    format!(
                        "«{}» sería un método de «{}», pero no hay ninguna estructura que se llame \
                         así.{}",
                        name.text,
                        structure.text,
                        suggest(similar)
                    ),
                    structure.location,
                ),
            ));
        };
        let (_, declaration) = self
            .names
            .structures
            .iter()
            .find(|(symbol, _)| *symbol == owner)?;
        let declared_in = declaration.location.file;
        let is_in_file = self
            .names
            .symbol(owner)
            .declarations
            .iter()
            .any(|declaration| declaration.location.file == file);

        if !is_in_file {
            return fail(
                Code::InvalidMethod,
                format!(
                    "Los métodos de una estructura van en su mismo archivo, y «{}» está en {}. \
                     Aquí puedes usar una función que reciba un puntero a ella.",
                    structure.text,
                    self.names.program.name(declared_in)
                ),
            );
        }
        // De dos estructuras iguales en archivos distintos ya se avisó.
        if declared_in != file {
            return None;
        }
        if declaration
            .fields
            .iter()
            .any(|field| field.name.text == name.text)
        {
            return Some(Error::new(
                Code::InvalidMethod,
                format!(
                    "«{}» ya es un campo de «{}». El método necesita otro nombre.",
                    name.text, structure.text
                ),
                name.location,
            ));
        }
        if is_repeated {
            return fail(
                Code::DuplicateMethod,
                format!("El método «{full_name}» ya fue declarado."),
            );
        }
        None
    }

    pub(super) fn declare_parameters(&mut self, function: &'a Function) {
        let mut names = HashSet::new();

        if let Some(structure) = &function.structure {
            let receiver = self.names.define(
                self.scope,
                RECEIVER,
                DeclaredKind::Parameter,
                structure.location,
            );

            self.names.mark_receiver(receiver);
            self.check_structure_name(RECEIVER, structure.location, DeclaredKind::Parameter);
            names.insert(RECEIVER);
        }

        for parameter in &function.parameters {
            let name = &parameter.name;

            if !names.insert(name.text.as_str()) {
                let error = if function.structure.is_some() && name.text == RECEIVER {
                    Error::new(
                        Code::Receiver,
                        "«este» no se escribe entre los parámetros: un método siempre lo tiene.",
                        name.location,
                    )
                } else {
                    Error::new(
                        Code::DuplicateParameter,
                        format!(
                            "El parámetro «{}» está repetido en la misma función.",
                            name.text
                        ),
                        name.location,
                    )
                };

                self.report(error);
            }
            self.check_structure_name(&name.text, name.location, DeclaredKind::Parameter);

            let symbol = self.names.define(
                self.scope,
                &name.text,
                DeclaredKind::Parameter,
                name.location,
            );

            self.names.bind(name.location, symbol, self.scope);
        }
    }

    // ---- Variables

    /// Cambia la variable visible en la misma función, o declara una nueva en el bloque actual.
    pub(super) fn assign(&mut self, name: &'a str, place: Location, is_loop: bool) {
        let visible = self.visible(name, place.file, |symbol| {
            symbol.is(DeclaredKind::Variable) || symbol.is(DeclaredKind::Parameter)
        });

        if let Some(symbol) = visible {
            self.check_receiver(place, symbol);
            self.names.declare(symbol, DeclaredKind::Variable, place);
            self.names.bind(place, symbol, self.scope);
            return;
        }

        if let Some(existing) = self.names.own(self.scope, name) {
            self.check_collision(existing, DeclaredKind::Variable, place);
        }
        self.check_structure_name(name, place, DeclaredKind::Variable);

        let symbol = self
            .names
            .define(self.scope, name, DeclaredKind::Variable, place);

        self.names.bind(place, symbol, self.scope);
        self.region
            .declarations
            .entry(name)
            .or_default()
            .push(VariableDeclaration {
                file: place.file,
                is_loop,
            });
    }

    /// Un paso escrito como literal se comprueba aquí; uno calculado, al ejecutar el ciclo. Como en CLRS, el
    /// paso es una magnitud: la dirección la da `hasta` o `bajahasta`.
    pub(super) fn check_step(&mut self, step: &Expression, is_descending: bool) {
        const RULE: &str = "El paso del ciclo «para» debe ser un número mayor que cero";

        let error = match literal_step(step) {
            Some(Ok(value)) if value > 0.0 => return,
            Some(Ok(value)) => {
                let magnitude = number_text(value.abs());
                let hint = if value == 0.0 {
                    "Con paso 0 la variable del ciclo nunca cambiaría.".to_owned()
                } else if is_descending {
                    format!(
                        "«bajahasta» ya indica el recorrido descendente; \
                         escribe «paso {magnitude}»."
                    )
                } else {
                    format!("Para recorrer hacia abajo, usa «bajahasta» con «paso {magnitude}».")
                };

                Error::new(
                    Code::StepNotPositive,
                    format!("{RULE}. {hint}"),
                    step.location,
                )
                .with_data(Data::StepNotPositive {
                    value,
                    is_descending,
                })
            }
            Some(Err(kind)) => {
                let described = if kind == ValueKind::Null {
                    "nulo"
                } else {
                    kind.describe()
                };

                Error::new(
                    Code::StepNotNumber,
                    format!("{RULE}, no {described}."),
                    step.location,
                )
                .with_data(Data::StepNotNumber {
                    kind,
                    is_descending,
                })
            }
            None => return,
        };

        self.report(error);
    }

    // ---- Varios archivos

    /// Si un nombre ya lo declaró un archivo que éste no ve: los dos chocan en la inclusión que los reúne.
    fn check_collision(&mut self, existing: SymbolId, kind: DeclaredKind, place: Location) -> bool {
        let program = self.names.program;
        let symbol = self.names.symbol(existing);
        let Some(first) = symbol.declarations.first().copied() else {
            return false;
        };

        if symbol.scope != Names::PROGRAM || self.names.is_declared_in_view(existing, place.file) {
            return false;
        }

        let mut both = [
            Declared {
                file: first.location.file,
                kind: first.kind,
            },
            Declared {
                file: place.file,
                kind,
            },
        ];

        both.sort_by_key(|declared| program.position(declared.file));

        let [earlier, later] = both;
        let name = symbol.name.clone();
        let other = if earlier.kind == later.kind {
            "la".to_owned()
        } else {
            format!("la {} «{name}»", describe(earlier.kind))
        };
        let message = format!(
            "La {} «{name}» de {} choca con {other} de {}.",
            describe(later.kind),
            program.name(later.file),
            program.name(earlier.file)
        );
        let site = program
            .meeting_place(earlier.file, later.file)
            .unwrap_or(place);

        self.report(
            Error::new(Code::IncludeCollision, message, site).with_data(Data::Collision {
                name,
                earlier,
                later,
            }),
        );
        true
    }

    /// Dónde está la primera declaración, si es en otro archivo: ` en lista.clrs, línea 2`.
    fn previous(&self, existing: SymbolId, kind: DeclaredKind, place: Location) -> String {
        self.names
            .symbol(existing)
            .declarations
            .iter()
            .find(|declaration| declaration.kind == kind)
            .map(|declaration| declaration.location)
            .filter(|first| first.file != place.file)
            .map_or_else(String::new, |first| {
                format!(
                    " en {}, línea {}",
                    self.names.program.name(first.file),
                    first.start_line
                )
            })
    }
}

const fn describe(kind: DeclaredKind) -> &'static str {
    match kind {
        DeclaredKind::Function => "función",
        DeclaredKind::Structure => "estructura",
        DeclaredKind::Variable | DeclaredKind::Parameter => "variable global",
    }
}

fn explain_field_type(written: &Name, field: &str, is_structure: bool) -> Error {
    let message = if is_structure {
        format!(
            "Un campo no puede ser otra estructura. Para enlazarla se guarda un puntero a ella: \
             «{field}: {}».",
            Type::Pointer.name()
        )
    } else {
        let types = Type::ALL.map(Type::name);
        let similar = types
            .into_iter()
            .find(|name| name.eq_ignore_ascii_case(&written.text));
        let hint = if similar.is_some() {
            suggest(similar)
        } else {
            format!(" Los que hay son {}.", list_names(types))
        };

        format!("«{}» no es un tipo.{hint}", written.text)
    };

    Error::new(Code::FieldType, message, written.location)
}

/// El paso, si es un número escrito tal cual, o qué es si es otro literal. Nada, si se calcula.
pub(crate) fn literal_step(step: &Expression) -> Option<Result<f64, ValueKind>> {
    let mut inside = step;
    let mut is_negated = false;

    loop {
        inside = match &inside.kind {
            ExpressionKind::Group(next) => next,
            ExpressionKind::Sign {
                is_negative,
                operand,
            } => {
                is_negated ^= is_negative;
                operand
            }
            ExpressionKind::Number {
                value,
                is_scientific: false,
            } => return Some(Ok(if is_negated { -value } else { *value })),
            ExpressionKind::Text(_) => return Some(Err(ValueKind::Text)),
            ExpressionKind::Boolean(_) => return Some(Err(ValueKind::Boolean)),
            ExpressionKind::Null => return Some(Err(ValueKind::Null)),
            ExpressionKind::Array(_) => return Some(Err(ValueKind::Array)),
            _ => return None,
        };
    }
}
