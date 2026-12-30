//! Lo que un programa necesita para seguirlo paso a paso: por dónde va, en qué función está y qué variables tiene.
//!
//! Sólo lo lleva el que se compila para eso. Cada instrucción empieza con `paso`, cada función avisa al empezar y al
//! terminar, y un bloque de código dice qué variables declara y entre qué instrucciones se ven.

use bytecode::{Instruction, Outline, ScopeId, Step, StepId, VariablePlace};

use super::Generator;
use super::builder::place_of;
use crate::errors::DeclaredKind;
use crate::location::{Location, size};
use crate::semantics::symbols::{Names, SymbolId};

impl Generator<'_> {
    /// El programa llega a algo que está en un lugar. `can_stop`: si ahí se puede detener.
    pub(super) fn step(&mut self, place: Location, can_stop: bool) {
        if !self.follows {
            return;
        }

        let step = StepId(size(self.program.steps.len()));

        self.program.steps.push(Step {
            place: place_of(place),
            can_stop,
        });
        self.emit(Instruction::Step { step });
    }

    /// Prepara la función en curso para seguirla.
    pub(super) fn outline(&mut self, place: Option<Location>, parameters: &[SymbolId]) {
        if !self.follows {
            return;
        }

        let parameters = self.describe_variables(parameters);

        self.builder().set_outline(Outline {
            place: place.map(place_of).unwrap_or_default(),
            parameters,
            scopes: Vec::new(),
        });
        // El programa principal no es una función a la que se entre.
        if place.is_some() {
            self.emit(Instruction::Enter {});
        }
    }

    /// Termina la función en curso. Va justo antes de devolver su resultado.
    pub(super) fn leave(&mut self) {
        if self.follows && self.builder().scope != Names::PROGRAM {
            self.emit(Instruction::Leave {});
        }
    }

    /// Empieza a ver las variables que declara un bloque de código. Da si hay alguna: entonces hay que cerrar el ámbito.
    pub(super) fn open_scope(&mut self, declared: &[SymbolId]) -> bool {
        if !self.follows {
            return false;
        }

        // Una función que cambia de valor no se enseña como variable.
        let shown: Vec<_> = declared
            .iter()
            .copied()
            .filter(|&symbol| {
                let symbol = self.names.symbol(symbol);

                !symbol.is(DeclaredKind::Function) && !symbol.is(DeclaredKind::Parameter)
            })
            .collect();

        if shown.is_empty() {
            return false;
        }

        let variables = self.describe_variables(&shown);
        let needs_clearing = variables.iter().any(|variable| {
            matches!(
                variable.place,
                VariablePlace::Register(_) | VariablePlace::Far(_)
            )
        });
        let scope = self.builder().open_scope(variables);

        // Las que van en una caja estrenan la suya.
        if needs_clearing {
            self.emit(Instruction::ClearVariables {
                scope: ScopeId(scope),
            });
        }
        true
    }

    /// Las variables del último ámbito abierto ya no se ven.
    pub(super) fn close_scope(&mut self) {
        self.builder().close_scope();
    }
}
