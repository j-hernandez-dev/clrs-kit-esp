//! La propiedad de los bloques: pasarla, prestar, compartir y copiar.

use bytecode::{Line, MemberId};
use catalogo::memory::{
    CLONE, COPY, COUNT_OWNERS, END_LOAN, IS_ALIVE, LEND, LEND_MUTABLE, RELEASE, RESERVE_SHARED,
    SHARE, Type, WEAKEN,
};
use catalogo::values::Kind;

use super::access::{Item, element_label};
use super::errors::{FULL_BLOCK, choose_how};
use super::lifetime::Request;
use super::loans::{LOAN_SIZE, LoanRef, Start};
use super::pointers::{Cause, Detail, Ending, Holder, Link, Pointer};
use super::space::{UNIT, round_up};
use super::{Checked, Memory, Name};
use crate::heap::Heap;
use crate::value::{BlockRef, Packed, Value};

/// Qué es lo que recibió una función que necesita otra cosa.
fn explain_not_pointer(name: &str, kind: Kind) -> String {
    format!(
        "«{name}» necesita un puntero, y recibió {}.",
        kind.describe()
    )
}

impl Memory {
    /// El puntero que recibe una función.
    pub fn require_pointer(&self, value: Value, name: &str) -> Checked<Pointer> {
        self.view(value)
            .ok_or_else(|| explain_not_pointer(name, value.kind()))
    }

    // ---- Quién lo tiene

    /// Alguien guarda un bloque y pasa a ser su dueño.
    pub(super) fn hold(&mut self, pointer: &Pointer, holder: Holder) -> Checked<()> {
        let block = pointer.block;
        let is_shared = self.is_shared(pointer);
        let known = if is_shared {
            pointer.holder
        } else {
            self.blocks.holder(block)
        };

        if !self.blocks.is_alive(block) || known != Holder::Nobody {
            return Err(format!(
                "Este bloque ya tiene un dueño, y no puede tener dos. {}",
                choose_how()
            ));
        }
        self.require_owning_holder(holder)?;

        // Uno compartido sí puede guardarse en sí mismo: nunca se queda sin dueños, y lo cuenta el aviso del final.
        if !is_shared
            && let Holder::Block(container) = holder
            && self.would_hold_itself(block, container)
        {
            return Err(FULL_BLOCK.to_owned());
        }
        self.set_holder(pointer, holder);
        Ok(())
    }

    /// Si un bloque quedaría dentro de sí mismo al guardarlo en otro. Sin otros bloques dentro, sólo podría ser guardándolo
    /// directamente en él.
    pub(super) fn would_hold_itself(&self, block: BlockRef, container: BlockRef) -> bool {
        let owns = self.blocks.get(block).owns();
        let mut next = Some(container);

        while let Some(outer) = next {
            if outer == block {
                return true;
            }
            next = self.blocks.outer(outer).filter(|_| owns);
        }
        false
    }

    fn set_holder(&mut self, pointer: &Pointer, holder: Holder) {
        if self.is_shared(pointer) {
            self.update(pointer, |pointer| pointer.holder = holder);
        } else {
            self.blocks.set_holder(pointer.block, holder);
        }
    }

    // ---- Transferir

    /// Un puntero que puede pasar la propiedad de su bloque.
    fn require_owner(&self, pointer: &Pointer, name: Name<'_>) -> Checked<()> {
        if self.is_borrowed(pointer) {
            return Err(format!(
                "«{name}» es un préstamo: sólo el dueño del bloque puede pasar la propiedad."
            ));
        }
        if pointer.is_weak {
            return Err(format!(
                "«{name}» es una referencia débil, que no tiene la propiedad: se copia con «=»."
            ));
        }
        if !self.is_owned(pointer) {
            return Err(format!(
                "«{name}» apunta a un bloque de la memoria manual, que no tiene dueño: \
                 el puntero se copia con «=», y el bloque se libera con «{RELEASE}»."
            ));
        }
        self.require_target(pointer, name)?;

        // Uno compartido no termina al pasar de un dueño a otro.
        if self.is_shared(pointer) {
            return Ok(());
        }
        match self.loans.find(&self.blocks, pointer.block) {
            Some(loan) => {
                let is_part = self.loans.get(loan).block != pointer.block;

                Err(self.explain_conflict(loan, name, is_part))
            }
            None => Ok(()),
        }
    }

    /// Lo que no tiene ningún bloque que transferir.
    pub(super) fn explain_nothing_to_transfer(name: Name<'_>, kind: Kind) -> String {
        format!(
            "«{name}» es {} y no tiene ningún bloque que transferir.",
            kind.describe()
        )
    }

    /// El bloque sale de una variable, que deja de servir, y espera a que alguien lo guarde.
    pub(super) fn move_out(&mut self, pointer: &Pointer, line: Option<Line>) -> Pointer {
        self.set_holder(pointer, Holder::Nobody);
        self.update(pointer, |pointer| {
            pointer.detail = Detail::Left(Ending {
                cause: Cause::Moved,
                line,
            });
        });
        Pointer::inside(pointer.block, pointer.index)
    }

    // ---- Compartir

    /// Otro dueño del mismo bloque, que todavía no guarda nadie.
    fn add_owner(&mut self, block: BlockRef) -> Pointer {
        self.blocks.add_owner(block);
        Pointer::inside(block, 0)
    }

    /// Un dueño, un préstamo o una referencia débil de un bloque compartido.
    fn require_shared(&self, pointer: &Pointer, name: &str) -> Checked<()> {
        self.require_block(pointer, name)?;

        let origin = self.origin_of(pointer);

        if origin.is_shared {
            return Ok(());
        }
        Err(format!(
            "«{name}» necesita un bloque compartido, y éste {}. Se reserva con «{RESERVE_SHARED}».",
            if origin.is_owned {
                "tiene un solo dueño"
            } else {
                "es de la memoria manual"
            }
        ))
    }

    /// `Compartir(bloque)`
    pub fn share(&mut self, value: Value) -> Checked<Pointer> {
        let pointer = self.require_pointer(value, SHARE)?;

        self.require_shared(&pointer, SHARE)?;
        Ok(self.add_owner(pointer.block))
    }

    /// `ReferenciaDebil(bloque)`
    pub fn weaken(&self, value: Value) -> Checked<Pointer> {
        let pointer = self.require_pointer(value, WEAKEN)?;

        self.require_shared(&pointer, WEAKEN)?;
        Ok(Pointer {
            is_weak: true,
            ..Pointer::inside(pointer.block, pointer.index)
        })
    }

    /// `ContarReferencias(bloque)`. Una referencia débil puede preguntar por un bloque que ya no existe.
    pub fn count_owners(&self, value: Value) -> Checked<u32> {
        let pointer = self.require_pointer(value, COUNT_OWNERS)?;

        if pointer.is_weak {
            return Ok(if self.ending_of(&pointer).is_none() {
                self.blocks.owners(pointer.block)
            } else {
                0
            });
        }
        self.require_shared(&pointer, COUNT_OWNERS)?;
        Ok(self.blocks.owners(pointer.block))
    }

    /// `EstaVigente(referencia)`
    pub fn is_valid(&self, value: Value) -> Checked<bool> {
        if matches!(value, Value::Null | Value::Unset) {
            return Ok(false);
        }

        let received = match self.view(value) {
            Some(pointer) if pointer.is_weak => return Ok(self.ending_of(&pointer).is_none()),
            Some(pointer) if self.is_borrowed(&pointer) => "un préstamo",
            Some(pointer) if self.is_owner(&pointer) => "un dueño, que siempre tiene su bloque",
            _ => value.kind().describe(),
        };

        Err(format!(
            "«{IS_ALIVE}» necesita una referencia débil, y recibió {received}."
        ))
    }

    // ---- Prestar

    /// Comprueba que se pueda prestar un bloque y empieza el préstamo.
    fn begin_loan(
        &mut self,
        pointer: &Pointer,
        is_mutable: bool,
        line: Option<Line>,
    ) -> Checked<LoanRef> {
        let loan = self.loans.caller(pointer.loan);

        self.guard(pointer, is_mutable, Name::Unknown)?;
        if let Some(inside) = self
            .loans
            .find_part(&self.blocks, pointer.block, loan, is_mutable)
        {
            return Err(self.explain_conflict(inside, Name::Unknown, true));
        }

        let start = Start {
            block: pointer.block,
            loan,
            line,
        };

        self.allocated += LOAN_SIZE;
        Ok(self.loans.begin(&mut self.blocks, &start, is_mutable))
    }

    /// `Prestar(bloque)` o `PrestarMutable(bloque)`; también de otro préstamo o de lo que posee el bloque.
    pub fn lend(
        &mut self,
        pointer: &Pointer,
        is_mutable: bool,
        line: Option<Line>,
    ) -> Checked<Value> {
        let name = if is_mutable { LEND_MUTABLE } else { LEND };

        self.require_block(pointer, name)?;
        if !self.is_owned(pointer) {
            return Err(format!(
                "«{name}» necesita un bloque con propiedad, y éste es de la memoria manual: \
                 su puntero se copia con «=»."
            ));
        }

        let loan = self.begin_loan(pointer, is_mutable, line)?;

        Ok(self.keep_loan(Pointer::inside(pointer.block, 0), loan))
    }

    /// El puntero que guarda un préstamo.
    fn keep_loan(&mut self, pointer: Pointer, loan: LoanRef) -> Value {
        let own = self.track(Pointer {
            own: None,
            ..pointer.with_loan(Some(loan))
        });

        self.loans.get_mut(loan).pointer = Some(own);
        Value::Tracked(own)
    }

    /// Si nada impide un préstamo de escritura.
    pub(super) fn can_lend(&self, pointer: &Pointer) -> bool {
        let caller = self.loans.caller(pointer.loan);

        self.loans
            .find_blocker(&self.blocks, pointer.block, caller)
            .is_none()
            && self
                .loans
                .find_part(&self.blocks, pointer.block, caller, true)
                .is_none()
    }

    /// `este`: lo que recibe un método de quien lo llama. Un bloque con propiedad sigue siendo de su dueño, y hasta que el
    /// método termine nadie se lo puede quitar.
    pub fn receive(&mut self, value: Value, name: Name<'_>, line: Option<Line>) -> Checked<Value> {
        let Some(pointer) = self.view(value).filter(|pointer| self.is_owned(pointer)) else {
            return Ok(value);
        };

        self.guard(&pointer, false, name)?;
        self.allocated += LOAN_SIZE;

        let loan = self.loans.begin_method(
            &mut self.blocks,
            Start {
                block: pointer.block,
                loan: pointer.loan,
                line,
            },
        );

        Ok(self.keep_loan(Pointer::inside(pointer.block, pointer.index), loan))
    }

    /// Si un puntero es el que guarda su préstamo, y no algo que se alcanza con él, como `p.siguiente`.
    pub(super) fn keeps_loan(&self, pointer: &Pointer) -> bool {
        pointer.own.is_some()
            && pointer
                .loan
                .is_some_and(|loan| self.loans.get(loan).pointer == pointer.own)
    }

    /// Termina el préstamo que guarda un puntero, si es suyo y sigue activo.
    pub(super) fn end_loan(&mut self, pointer: &Pointer) {
        if let Some(loan) = pointer.loan
            && self.keeps_loan(pointer)
            && !self.loans.get(loan).is_ended()
        {
            self.loans.end(&mut self.blocks, loan, None);
        }
    }

    /// El mismo préstamo en manos de otro: quien lo tenía ya no lo termina.
    pub(super) fn pass_loan(&mut self, pointer: &Pointer, loan: LoanRef) -> Value {
        self.keep_loan(
            Pointer {
                holder: Holder::Nobody,
                detail: Detail::Inside,
                ..*pointer
            },
            loan,
        )
    }

    /// `FinalizarPrestamo(prestamo)`
    pub fn finish_loan(&mut self, value: Value, line: Option<Line>) -> Checked<()> {
        if matches!(value, Value::Null | Value::Unset) {
            return Ok(());
        }

        let Some(pointer) = self.view(value) else {
            return Err(format!(
                "«{END_LOAN}» necesita un préstamo, y recibió {}.",
                value.kind().describe()
            ));
        };
        let Some(loan) = pointer.loan.filter(|_| self.keeps_loan(&pointer)) else {
            return Err(Self::explain_not_loan());
        };

        self.require_active(&pointer, Name::Unknown)?;
        if self.loans.get(loan).is_method {
            return Err(format!(
                "«{END_LOAN}» no termina el uso de un bloque por un método: termina con él."
            ));
        }
        self.loans.end(&mut self.blocks, loan, line);
        Ok(())
    }

    // ---- Clonar

    /// `Clonar(bloque)`: otro bloque con lo mismo. Lo que posee también se clona; tampoco es recursiva.
    pub fn clone_block(&mut self, value: Value, line: Option<Line>) -> Checked<Pointer> {
        let pointer = self.require_pointer(value, CLONE)?;

        self.require_block(&pointer, CLONE)?;
        if !self.is_owned(&pointer) {
            return Err(format!(
                "«{CLONE}» copia bloques con propiedad, y éste es de la memoria manual. \
                 Reserva otro y usa «{COPY}»."
            ));
        }

        // Copiarlo es leer también todo lo que posee.
        let loan = self.begin_loan(&pointer, false, line)?;

        self.loans.end(&mut self.blocks, loan, line);

        let first = self.duplicate(pointer.block, line)?;

        if let Err(problem) = self.clone_owned(pointer.block, first.block, line) {
            // Lo que se llegó a copiar no es de nadie.
            self.release_all(first.block, Cause::Ended, None);
            return Err(problem);
        }
        Ok(first)
    }

    /// Los bloques que posee un bloque, y los de éstos, en la copia que ya se hizo de él.
    fn clone_owned(&mut self, first: BlockRef, copy: BlockRef, line: Option<Line>) -> Checked<()> {
        // Cada bloque que falta por mirar, con su copia. Se atienden por orden.
        let mut pending = std::collections::VecDeque::from([(first, copy)]);

        while let Some((source, copied)) = pending.pop_front() {
            if !self.blocks.get(source).owns() {
                continue;
            }

            let (from, to) = (
                self.blocks.get(source).address,
                self.blocks.get(copied).address,
            );

            for address in self.pointer_addresses(source, 0) {
                let link = self.bytes.link(address);

                if !self.is_owner_link(link) {
                    continue;
                }

                let inner = self.clone_link(link, line)?;

                self.store_pointer(copied, address - from + to, Some(inner))?;
                if let Link::Plain(plain) = link {
                    pending.push_back((plain.block, inner.block));
                }
            }
        }
        Ok(())
    }

    /// Lo que se guarda en la copia en lugar de un dueño.
    fn clone_link(&mut self, link: Link, line: Option<Line>) -> Checked<Pointer> {
        let (block, ending) = match link {
            Link::Apart(position) => {
                let pointer = self.apart(position);

                (pointer.block, self.ending_of(&pointer))
            }
            _ => {
                let block = link.block().expect("es de un dueño");

                (block, self.blocks.ending(block))
            }
        };
        let is_shared = self.blocks.origin_of(block).is_shared;

        if let Some(ending) = ending {
            let reason = if ending.cause == Cause::Left {
                format!("no es suya: la dejó {}", self.describe_leaving(ending))
            } else {
                format!("se liberó {}", self.describe_release(is_shared, ending))
            };

            return Err(format!(
                "«{CLONE}» copia también lo que posee el bloque, y una parte ya {reason}."
            ));
        }
        if is_shared {
            Ok(self.add_owner(block))
        } else {
            self.duplicate(block, line)
        }
    }

    /// Un bloque nuevo con los mismos bytes. Lo que posee queda en NULO: lo clona quien lo llama.
    fn duplicate(&mut self, block: BlockRef, line: Option<Line>) -> Checked<Pointer> {
        let record = *self.blocks.get(block);
        let origin = *self.blocks.origin(record.origin);
        let next = self
            .reserve(&Request {
                kind: origin.kind,
                count: f64::from(record.count),
                is_zeroed: false,
                alignment: f64::from(origin.alignment),
                is_owned: true,
                is_shared: origin.is_shared,
                name: CLONE,
                line,
            })?
            .expect("con propiedad, no tener memoria es un error");
        let address = self.blocks.get(next.block).address;

        self.work += u64::from(record.count);
        self.bytes.copy(
            address,
            record.address,
            round_up(record.count * origin.size),
            UNIT,
        );
        if record.points() {
            for source in self.pointer_addresses(block, 0) {
                let target = source - record.address + address;

                if !self.bytes.has_value(source) {
                    continue;
                }

                let link = self.bytes.link(source);
                let copied = if self.is_owner_link(link) {
                    Link::Null
                } else {
                    self.copy_link(next.block, link)
                };

                self.bytes.store_link(target, copied);
            }
        }
        Ok(next)
    }
}

impl Heap {
    /// `Transferir(nombre)`: la variable deja de servir, y el bloque espera a que alguien lo guarde.
    pub fn transfer(&mut self, value: Value, name: Name<'_>, line: Option<Line>) -> Checked<Value> {
        if matches!(value, Value::Null | Value::Unset) {
            return Ok(Value::Null);
        }

        let Some(pointer) = self.memory.view(value) else {
            return Err(Memory::explain_nothing_to_transfer(name, value.kind()));
        };

        self.memory.require_owner(&pointer, name)?;

        let moved = self.memory.move_out(&pointer, line);

        Ok(self.memory.pointer_value(moved))
    }

    /// Lo mismo, de un sitio de la memoria, que queda en NULO. `label` es cómo se escribió, que sólo hace falta si falla.
    fn take_from(
        &mut self,
        target: &Pointer,
        kind: Type,
        address: u32,
        label: impl Fn(&Memory) -> String,
    ) -> Checked<Value> {
        let container = Pointer {
            loan: None,
            ..*target
        };
        let pointer = match self.memory.load_item(&container, kind, address) {
            None => {
                let label = label(&self.memory);

                return Err(self.memory.explain_empty(target, &label, ""));
            }
            Some(Item::Null) => return Ok(Value::Null),
            Some(Item::Pointer(pointer)) => pointer,
            Some(other) => {
                let label = label(&self.memory);
                let value = self.item_value(other);

                return Err(Memory::explain_nothing_to_transfer(
                    Name::Text(&label),
                    value.kind(),
                ));
            }
        };

        if self.memory.require_owner(&pointer, Name::Unknown).is_err() {
            let label = label(&self.memory);

            self.memory.require_owner(&pointer, Name::Text(&label))?;
        }
        self.memory.require_ending(pointer.block, Name::Unknown)?;
        // En `x.a.F(Transferir(x.a))`, `x.a` ya se leyó: así se sabe que no terminó, sino que salió.
        self.memory.bytes.store_link(
            address,
            if self.memory.is_shared(&pointer) {
                Link::Taken(pointer.block)
            } else {
                Link::Null
            },
        );
        self.memory.blocks.unlink(pointer.block);

        let taken = Pointer {
            holder: Holder::Nobody,
            detail: Detail::Inside,
            own: None,
            ..pointer
        };

        if !self.memory.is_shared(&taken) {
            self.memory.blocks.set_holder(taken.block, Holder::Nobody);
        }
        Ok(self.memory.pointer_value(taken))
    }

    /// `Transferir(nombre[índice])`, o `Transferir(*nombre)` si se da `label`.
    pub fn transfer_element(
        &mut self,
        target: Value,
        index: Packed,
        name: Name<'_>,
        label: Option<&str>,
    ) -> Checked<Value> {
        let (pointer, address) = self.locate_element(target, index, name, label)?;
        let label = |_: &Memory| element_label(index, name, label);

        if self.memory.is_owned(&pointer) {
            self.memory.guard(&pointer, true, name)?;
        }
        match self.memory.kind_of(&pointer).simple {
            Some(kind) => self.take_from(&pointer, kind, address, label),
            None => Err(self.memory.explain_whole(&pointer, &label(&self.memory))),
        }
    }

    /// `Transferir(nombre.campo)`
    pub fn transfer_field(
        &mut self,
        object: Value,
        field: MemberId,
        name: Name<'_>,
    ) -> Checked<Value> {
        let (pointer, address, _, part) = self.locate_part(object, field, name)?;

        if self.memory.is_owned(&pointer) {
            self.memory.guard(&pointer, true, name)?;
        }

        self.take_from(&pointer, part.kind, address, |memory| {
            format!("{name}.{}", memory.types.member(field))
        })
    }
}
