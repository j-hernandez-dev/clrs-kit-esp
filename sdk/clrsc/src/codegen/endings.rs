//! Lo que termina solo: con cada instrucción, lo que dieron sus llamadas y nadie guardó, y con cada bloque de código, lo que
//! tienen sus variables.
//!
//! El error de algo que no puede terminar todavía es de la última instrucción que se ejecutó. Si un bloque de código acaba
//! con un `si`, depende de por dónde se fue: por eso lo que lo cierra va al final de cada una de sus ramas.

use bytecode::{Held, Instruction, Operand, OwnersId, Register, Slot, Variable};

use super::builder::Home;
use super::{Generated, Generator};
use crate::semantics::symbols::SymbolId;

impl Generator<'_> {
    // ---- Instrucciones

    /// Genera una instrucción, o una parte de otra que termina antes que lo demás, como la condición de un `si`. `count`:
    /// cuántas de sus llamadas pueden dar un bloque que nadie guarda.
    pub(super) fn settled<T>(
        &mut self,
        count: usize,
        work: impl FnOnce(&mut Self) -> Generated<T>,
    ) -> Generated<T> {
        if count == 0 {
            return work(self);
        }

        let slots = self.far_slots(count);
        let (first, last) = (Slot(slots.start), Slot(slots.end));

        self.emit(Instruction::ClearSlots { first, last });
        self.builder().loose = slots;
        self.start_span(Held::Slots(first, last));

        let result = work(self)?;

        self.end_span();
        self.emit(Instruction::SettleSlots { first, last });
        self.builder().loose = 0..0;
        Ok(result)
    }

    /// Guarda hasta el final de la instrucción lo que dio una llamada.
    pub(super) fn keep(&mut self, source: Register) {
        let slot = self.builder().loose.next().expect("ya se contaron");

        self.emit(Instruction::StoreFar {
            slot: Slot(slot),
            source: Operand::register(source),
        });
    }

    // ---- Variables

    /// Si una variable puede ser dueña de un bloque, y termina con su bloque de código. La de un `para` nunca lo es.
    pub(super) fn is_held(&self, symbol: SymbolId) -> bool {
        self.builders
            .iter()
            .any(|builder| builder.held.contains(&symbol))
    }

    /// Guarda un valor ya calculado en una variable. Si puede ser dueña, lo que tenía termina.
    pub(super) fn store(&mut self, symbol: SymbolId, source: Operand) {
        if !self.is_held(symbol) {
            self.write_variable(symbol, source);
            return;
        }

        let names = self.names;
        let name = self.text(&names.symbol(symbol).name);
        let level = self.level();

        // Una función también puede cambiar una de fuera, con `leer`.
        if !self.is_own(symbol) {
            let variable = self.read_variable(symbol, None).as_register();

            self.emit(Instruction::SetOwner {
                variable,
                source,
                name,
            });
            self.write_variable(symbol, Operand::register(variable));
            self.release(level);
            return;
        }

        let home = self.home(symbol).expect("la variable ya existe");
        let variable = self.home_register(home, None);

        self.emit(Instruction::SetOwner {
            variable,
            source,
            name,
        });
        if let Home::Far(slot) = home {
            self.emit(Instruction::StoreFar {
                slot,
                source: Operand::register(variable),
            });
        }
        self.release(level);
    }

    // ---- Bloques de código

    /// Prepara las variables de un bloque que pueden ser dueñas. `received` son los parámetros, si es el de una función. No
    /// da nada si no hay ninguna.
    pub(super) fn open_owners(
        &mut self,
        received: &[SymbolId],
        declared: &[SymbolId],
    ) -> Option<OwnersId> {
        let [received, declared] = [received, declared].map(|symbols| {
            symbols
                .iter()
                .copied()
                .filter(|&symbol| self.owners.is_owner(symbol))
                .collect::<Vec<_>>()
        });

        if received.is_empty() && declared.is_empty() {
            return None;
        }

        self.builder().held.extend(received.iter().chain(&declared));

        let declared = self.describe_variables(&declared);
        let mut all = self.describe_variables(&received);

        if !declared.is_empty() {
            all.extend(&declared);

            let owners = self.builder().add_owners(declared);

            self.emit(Instruction::OpenOwners { owners });
        }
        for symbol in received {
            let home = self.home(symbol).expect("la variable ya existe");
            let variable = self.home_register(home, None);

            self.emit(Instruction::HoldOwner { variable });
        }

        let owners = self.builder().add_owners(all);

        self.builder().open.push(owners);
        self.start_span(Held::Owners(owners));
        Some(owners)
    }

    /// Lo que sigue ya no es del último bloque que se abrió.
    pub(super) fn leave_owners(&mut self) {
        self.builder().open.pop();
        self.end_span();
    }

    /// Cómo se llaman unas variables y dónde están.
    pub(super) fn describe_variables(&mut self, symbols: &[SymbolId]) -> Vec<Variable> {
        let names = self.names;

        symbols
            .iter()
            .map(|&symbol| Variable {
                name: self.text(&names.symbol(symbol).name),
                place: self.variable_place(symbol),
            })
            .collect()
    }

    /// Termina unos bloques de código, de dentro hacia fuera. Después de un `retornar`, que ya lo hizo, no hace falta.
    pub(super) fn close(&mut self, closing: &[OwnersId]) {
        if self.builder().ends_with_return() {
            return;
        }
        for &owners in closing {
            self.emit(Instruction::CloseOwners { owners });
        }
    }

    /// Termina todos los que están abiertos, para salir de la función.
    pub(super) fn close_all(&mut self) {
        let open: Vec<_> = self.builder().open.iter().rev().copied().collect();

        for owners in open {
            self.emit(Instruction::CloseOwners { owners });
        }
    }
}
