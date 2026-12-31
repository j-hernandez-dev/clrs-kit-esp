//! Reservar, cambiar de tamaño y liberar bloques.

use std::collections::HashMap;

use bytecode::Line;
use catalogo::memory::{END_LOAN, RELEASE, RESIZE};

use super::blocks::{Origin, RECORD_SIZE};
use super::errors::describe_count;
use super::loans::LoanRef;
use super::pointers::{Cause, Detail, Ending, Holder, Link, Pointer};
use super::space::{LIMIT, UNIT, round_up};
use super::{Checked, Memory, Name};
use crate::value::{BlockRef, Packed};

/// Cómo se reserva un bloque.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Request<'a> {
    /// El número de su tipo.
    pub kind: u16,
    pub count: f64,
    pub is_zeroed: bool,
    pub alignment: f64,
    /// Con propiedad.
    pub is_owned: bool,
    /// Además, puede tener varios dueños.
    pub is_shared: bool,
    /// La función que lo pide, para los mensajes.
    pub name: &'a str,
    pub line: Option<Line>,
}

impl Memory {
    // ---- Dónde está cada puntero de un bloque

    /// Las direcciones donde un bloque puede tener punteros, desde uno de sus elementos.
    pub(super) fn pointer_addresses(
        &self,
        block: BlockRef,
        first: u32,
    ) -> impl Iterator<Item = u32> + use<> {
        let record = *self.blocks.get(block);
        let origin = self.blocks.origin(record.origin);
        let size = origin.size;
        let offsets = self.types.get(origin.kind).pointer_offsets();

        (first..record.count).flat_map(move |position| {
            let offsets = offsets.clone();

            (0..offsets.len()).map(move |part| record.address + position * size + offsets[part])
        })
    }

    // ---- Bloques

    fn add_block(&mut self, origin: Origin, address: u32, count: u32) -> Pointer {
        let number = self.blocks.origin_number(origin);
        let block = self.blocks.add(number, address, count);

        self.allocated += RECORD_SIZE;
        self.in_use += count * origin.size;
        self.peak = self.peak.max(self.in_use);
        Pointer::inside(block, 0)
    }

    /// Sus bytes siguen ocupados: los deja libres quien lo llama.
    fn end_block(&mut self, block: BlockRef, ending: Ending) {
        self.in_use -= self.blocks.size_of(block);
        self.work += 1;
        self.blocks.end(block, ending);
    }

    /// Una dirección para esos bytes. Nada, si no hay memoria.
    fn allocate(&mut self, size: f64, alignment: f64, is_zeroed: bool) -> Option<u32> {
        if size > f64::from(LIMIT) || alignment > f64::from(LIMIT) || self.blocks.is_full() {
            return None;
        }

        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "están dentro del límite"
        )]
        let (size, alignment) = (round_up(size as u32), (alignment as u32).max(UNIT));
        let address = self.space.reserve(size, alignment)?;

        if self.bytes.occupy(address, size, is_zeroed) {
            Some(address)
        } else {
            self.space.release(address, size);
            None
        }
    }

    /// El redondeo a 16 deja bytes tras el último elemento, que no tienen valor.
    fn clear_rest(&mut self, start: u32, end: u32) {
        for address in start..end {
            self.bytes.set_value(address, false);
        }
    }

    /// Una cantidad de elementos que se puede reservar.
    #[allow(clippy::unused_self, reason = "se pregunta como lo demás")]
    pub fn require_count(&self, count: Packed, name: &str) -> Checked<f64> {
        match count.as_number() {
            Some(number) if number.fract() == 0.0 && number.is_finite() && number >= 1.0 => {
                Ok(number)
            }
            number => Err(format!(
                "«{name}» necesita una cantidad entera mayor que cero, y recibió {}.",
                describe_count(number, count.value().kind())
            )),
        }
    }

    /// Reserva un bloque. Nada, si no hay memoria; con propiedad, es un error.
    pub fn reserve(&mut self, request: &Request<'_>) -> Checked<Option<Pointer>> {
        let kind = self.types.get(request.kind);
        let size = request.count * f64::from(kind.size);
        let mut origin = Origin {
            kind: request.kind,
            size: kind.size,
            simple: kind.simple,
            has_pointers: kind.has_pointers(),
            alignment: UNIT,
            is_owned: request.is_owned,
            is_shared: request.is_shared,
            line: request.line,
        };
        let Some(address) = self.allocate(size, request.alignment, request.is_zeroed) else {
            return if request.is_owned {
                Err(self.explain_full(size, request.name))
            } else {
                Ok(None)
            };
        };

        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "ya cupo en la memoria"
        )]
        let (count, size) = (request.count as u32, size as u32);

        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "ya cupo en la memoria"
        )]
        {
            origin.alignment = (request.alignment as u32).max(UNIT);
        }
        if request.is_zeroed {
            self.work += u64::from(count);
            self.clear_rest(address + size, address + round_up(size));
        }
        Ok(Some(self.add_block(origin, address, count)))
    }

    /// Libera un bloque y todo lo que posee. No es recursiva: una lista larga agotaría la pila.
    pub(super) fn release_all(&mut self, first: BlockRef, cause: Cause, line: Option<Line>) {
        let ending = Ending { cause, line };
        // Los que quedan por liberar.
        let mut pending = Vec::new();
        let mut next = Some(first);

        while let Some(block) = next {
            let address = self.blocks.get(block).address;
            let size = round_up(self.blocks.size_of(block));

            if self.blocks.get(block).points() {
                for address in self.pointer_addresses(block, 0) {
                    let link = self.bytes.link(address);

                    pending.extend(self.leave_link(link));
                }
            }
            self.end_block(block, ending);
            self.bytes.vacate(address, size);
            self.space.release(address, size);
            next = pending.pop();
        }
    }

    /// Un puntero deja de ser dueño de un bloque compartido. Dice si era el último.
    pub(super) fn leave(&mut self, pointer: &Pointer, line: Option<Line>) -> bool {
        let detail = Detail::Left(Ending {
            cause: Cause::Left,
            line,
        });

        self.update(pointer, |pointer| pointer.detail = detail);
        // Donde estaba guardado sigue el mismo puntero, que ahora dice cuándo dejó de serlo.
        if let (Detail::Stored(address), Holder::Block(holder)) = (pointer.detail, pointer.holder) {
            let link = self.link_to(holder, &Pointer { detail, ..*pointer });

            self.bytes.store_link(address, link);
            self.blocks.unlink(pointer.block);
        }
        self.blocks.remove_owners(pointer.block, 1) == 0
    }

    /// `Liberar(bloque)`
    pub fn release(&mut self, pointer: &Pointer, line: Option<Line>) -> Checked<()> {
        self.require_whole_block(pointer, RELEASE)?;
        if !self.is_shared(pointer) || self.leave(pointer, line) {
            self.release_all(pointer.block, Cause::Released, line);
        }
        Ok(())
    }

    /// Termina un dueño: su bloque se libera, si no se había liberado ni le queda otro.
    pub(super) fn drop_owner(&mut self, pointer: &Pointer) {
        if self.ending_of(pointer).is_none()
            && (!self.is_shared(pointer) || self.leave(pointer, None))
        {
            self.release_all(pointer.block, Cause::Ended, None);
        }
    }

    /// El bloque que una función va a terminar: con propiedad, sólo puede su dueño y sin nada prestado.
    fn require_whole_block(&self, pointer: &Pointer, name: &str) -> Checked<()> {
        self.require_block(pointer, name)?;

        if let Some(loan) = pointer.loan {
            let hint = if name == RELEASE && !self.loans.get(loan).is_method {
                format!(" «{END_LOAN}» lo termina sin liberar el bloque.")
            } else {
                String::new()
            };

            return Err(format!(
                "«{name}» necesita el dueño del bloque, y recibió un préstamo.{hint}"
            ));
        }
        if pointer.is_weak {
            return Err(format!(
                "«{name}» necesita un dueño del bloque, y recibió una referencia débil."
            ));
        }
        if self.is_shared(pointer) {
            // Lo que cambia es el sitio que lo guarda: el bloque puede tener otros dueños.
            if let Holder::Block(holder) = pointer.holder {
                self.guard_write(holder)?;
            }
        } else if self.is_owned(pointer) {
            self.guard(pointer, true, Name::Unknown)?;
        }
        self.require_ending(pointer.block, Name::Unknown)
    }

    /// Que nada prestado impida cambiar un bloque, como dueño.
    fn guard_write(&self, block: BlockRef) -> Checked<()> {
        match self.loans.find_blocker(&self.blocks, block, None) {
            Some(loan) => Err(self.explain_conflict(loan, Name::Unknown, false)),
            None => Ok(()),
        }
    }

    /// Un dueño no puede terminar si con él se liberaría algo prestado.
    pub(super) fn require_ending(&self, block: BlockRef, name: Name<'_>) -> Checked<()> {
        match self.ending_loan(block) {
            Some(loan) => {
                let is_part = self.loans.get(loan).block != block;

                Err(self.explain_conflict(loan, name, is_part))
            }
            None => Ok(()),
        }
    }

    /// Un préstamo que impide que termine un dueño de un bloque.
    pub(super) fn ending_loan(&self, block: BlockRef) -> Option<LoanRef> {
        if self.loans.are_none() {
            return None;
        }

        let origin = self.blocks.origin_of(block);

        if !origin.is_owned || (origin.is_shared && self.blocks.owners(block) > 1) {
            return None;
        }
        self.loans.find(&self.blocks, block).or_else(|| {
            (self.blocks.get(block).owns() && self.loans.has_shared(&self.blocks))
                .then(|| self.doomed_loan(block))
                .flatten()
        })
    }

    /// Lo mismo entre los bloques compartidos que se quedarían sin dueños, a cualquier profundidad.
    fn doomed_loan(&self, first: BlockRef) -> Option<LoanRef> {
        let mut remaining: HashMap<BlockRef, u32> = HashMap::new();
        let mut pending = vec![first];
        let mut done = 0;

        while let Some(&block) = pending.get(done) {
            done += 1;
            if let Some(loan) = self.loans.find_direct(&self.blocks, block) {
                return Some(loan);
            }
            for inner in self.owned_blocks(block) {
                if self.blocks.origin_of(inner).is_shared {
                    let owners = remaining
                        .entry(inner)
                        .or_insert_with(|| self.blocks.owners(inner));

                    *owners -= 1;
                    if *owners > 0 {
                        continue;
                    }
                }
                pending.push(inner);
            }
        }
        None
    }

    /// Los bloques que posee otro y siguen sin liberar. Uno compartido puede salir varias veces.
    pub(super) fn owned_blocks(&self, block: BlockRef) -> impl Iterator<Item = BlockRef> {
        self.blocks
            .get(block)
            .owns()
            .then(|| self.pointer_addresses(block, 0))
            .into_iter()
            .flatten()
            .filter_map(|address| self.owned_by(self.bytes.link(address)))
    }

    /// Crece o encoge donde está si puede; si no, se muda. Los punteros anteriores dejan de valer en los dos casos, para
    /// que un programa no dependa de la suerte. Nada, si no hay memoria, y el bloque sigue como estaba; con propiedad, es un
    /// error.
    pub fn resize(
        &mut self,
        pointer: &Pointer,
        count: Packed,
        line: Option<Line>,
    ) -> Checked<Option<Pointer>> {
        self.require_whole_block(pointer, RESIZE)?;

        let block = pointer.block;
        let record = *self.blocks.get(block);
        let origin = Origin {
            line,
            ..*self.blocks.origin(record.origin)
        };

        if origin.is_shared {
            return Err(format!(
                "«{RESIZE}» no cambia un bloque compartido, \
                 porque sus otros dueños se quedarían con el anterior."
            ));
        }

        let count = self.require_count(count, RESIZE)?;
        let bytes = count * f64::from(origin.size);
        let previous = record.address;
        let previous_size = round_up(self.blocks.size_of(block));
        // Los punteros que ya no caben. Encoger siempre se puede, así que no hará falta devolverlos.
        let lost: Vec<Link> = if record.points() && count < f64::from(record.count) {
            #[allow(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "es menor que los que tiene"
            )]
            let first = count as u32;

            self.pointer_addresses(block, first)
                .map(|address| self.bytes.link(address))
                .collect()
        } else {
            Vec::new()
        };
        let stays = self.resize_in_place(previous, previous_size, bytes);
        let address = if stays {
            Some(previous)
        } else {
            self.allocate(bytes, f64::from(origin.alignment), false)
        };
        let Some(address) = address else {
            return if origin.is_owned {
                Err(self.explain_full(bytes, RESIZE))
            } else {
                Ok(None)
            };
        };

        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "ya cupo en la memoria"
        )]
        let (count, bytes) = (count as u32, bytes as u32);
        let size = round_up(bytes);
        let ending = Ending {
            cause: Cause::Resized,
            line,
        };

        // Al mudarse, el bloque viejo y el nuevo existen a la vez, y cuenta para el máximo.
        if stays {
            self.end_block(block, ending);
        }

        let next = self.add_block(origin, address, count);

        if !stays {
            self.work += u64::from(count.min(record.count));
            self.bytes
                .copy(address, previous, size.min(previous_size), UNIT);
            self.end_block(block, ending);
            self.bytes.vacate(previous, previous_size);
            self.space.release(previous, previous_size);
        }
        self.clear_rest(address + bytes, address + size);

        // Los punteros que contenía van con sus bytes, y lo que poseía cambia de dueño.
        if record.points() {
            self.blocks.set_points(next.block);
        }
        if record.owns() {
            self.blocks.set_owns(next.block);
            for inner in self.owned_blocks(next.block).collect::<Vec<_>>() {
                if !self.blocks.origin_of(inner).is_shared {
                    self.blocks.set_holder(inner, Holder::Block(next.block));
                }
            }
        }
        for link in lost {
            self.drop_link(link);
        }
        Ok(Some(next))
    }

    /// Falso, si lo que sigue está ocupado o si el equipo no tiene más memoria.
    fn resize_in_place(&mut self, address: u32, size: u32, bytes: f64) -> bool {
        if bytes > f64::from(LIMIT) {
            return false;
        }

        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "está dentro del límite"
        )]
        let next = round_up(bytes as u32);

        if !self.space.resize(address, size, next) {
            return false;
        }
        if next < size {
            self.bytes.vacate(address + next, size - next);
        } else if next > size && !self.bytes.occupy(address + size, next - size, false) {
            self.space.resize(address, next, size);
            return false;
        }
        true
    }
}
