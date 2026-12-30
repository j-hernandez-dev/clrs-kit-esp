//! Lo que queda a medias cuando un error se atrapa y el programa sigue: ver `AfirmarError`.
//!
//! En `F(Crear(), A[-1])` nadie llega a guardar lo que dio `Crear`, y hay que liberarlo. Lo que ya estaba así antes es de quien
//! esperaba el error, y se conserva.

use std::collections::{HashMap, HashSet};

use super::Memory;
use super::loans::LoanRef;
use super::pointers::Cause;
use crate::value::{BlockRef, PointerRef, Value};

/// Lo que no guarda nadie en un momento.
#[derive(Default)]
pub(crate) struct Loose {
    /// Cuántos dueños de cada bloque, por el número de su reserva: su ficha puede pasar después a otro.
    owners: HashMap<u32, i64>,
    loans: Vec<LoanRef>,
}

impl Memory {
    /// Cuenta lo que no está guardado en ningún sitio. `held` da lo que guardan las variables y las instrucciones sin
    /// terminar. Sólo se busca si hace falta, porque hay que recorrer todas las llamadas en marcha.
    pub fn find_loose(&self, held: impl FnOnce() -> Vec<Value>) -> Loose {
        let mut owners: HashMap<u32, i64> = self
            .blocks
            .iter()
            .filter_map(|(block, record)| {
                let origin = self.blocks.origin(record.origin);
                let count = if origin.is_shared {
                    i64::from(self.blocks.owners(block))
                } else {
                    i64::from(record.has_no_holder())
                };

                origin.is_owned.then_some((record.serial, count))
            })
            .collect();
        let running: Vec<_> = self.loans.running().collect();

        if owners.is_empty() && running.is_empty() {
            return Loose::default();
        }

        let held = held();
        let mut discount = |block: BlockRef| {
            if let Some(count) = owners.get_mut(&self.blocks.get(block).serial) {
                *count -= 1;
            }
        };

        // Uno con un solo dueño ya sabe si está guardado, salvo que lo tenga una instrucción.
        for (block, _) in self.blocks.iter() {
            for inner in self.owned_blocks(block) {
                if self.blocks.origin_of(inner).is_shared {
                    discount(inner);
                }
            }
        }
        for pointer in held.iter().filter_map(|&value| self.view(value)) {
            if self.is_owner(&pointer)
                && self.ending_of(&pointer).is_none()
                && (self.is_shared(&pointer) || self.blocks.get(pointer.block).has_no_holder())
            {
                discount(pointer.block);
            }
        }

        let kept: HashSet<PointerRef> = held
            .iter()
            .filter_map(|&value| self.view(value)?.own)
            .collect();
        let loans = running
            .into_iter()
            .filter(|&loan| {
                self.loans
                    .get(loan)
                    .pointer
                    .is_none_or(|pointer| !kept.contains(&pointer))
            })
            .collect();

        Loose { owners, loans }
    }

    /// Termina lo que no guarda nadie ahora, salvo lo que ya estaba así antes.
    pub fn end_loose(&mut self, now: &Loose, before: &Loose) {
        let Loose { owners, loans } = now;

        for &loan in loans.iter().filter(|loan| !before.loans.contains(loan)) {
            self.loans.end(&mut self.blocks, loan, None);
        }

        // Primero, los últimos que se reservaron.
        let mut extra: Vec<_> = self
            .blocks
            .iter()
            .filter_map(|(block, record)| {
                let known = before.owners.get(&record.serial).copied().unwrap_or(0);
                let extra = owners.get(&record.serial)? - known;

                u32::try_from(extra)
                    .ok()
                    .filter(|&extra| extra > 0)
                    .map(|extra| (block, extra))
            })
            .collect();

        extra.reverse();
        for (block, extra) in extra {
            // Liberar uno puede liberar otro.
            if self.blocks.is_alive(block)
                && (!self.blocks.origin_of(block).is_shared
                    || self.blocks.remove_owners(block, extra) == 0)
            {
                self.release_all(block, Cause::Ended, None);
            }
        }
    }
}
