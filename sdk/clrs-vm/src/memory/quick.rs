//! Los caminos cortos: lo que casi siempre pasa, sin nada que explicar.
//!
//! Cada uno comprueba lo mismo que la operación entera. Si algo no es lo corriente, no hace nada, y quien lo llama usa la
//! operación entera, que sabe qué hacer y cómo explicarlo.

use bytecode::{Line, MemberId};
use catalogo::memory::Type;
use catalogo::values::is_index;

use super::Memory;
use super::blocks::{Origin, Record};
use super::bytes::Loaded;
use super::loans::LoanRef;
use super::pointers::{Cause, Detail, Ending, Holder, Link};
use crate::value::{BlockRef, Packed, Plain, Value};

/// Un bloque que se puede usar con un puntero, y el elemento al que apunta.
struct Open<'a> {
    plain: Plain,
    /// El préstamo con el que se llega a él.
    loan: Option<LoanRef>,
    record: &'a Record,
    origin: &'a Origin,
}

impl Open<'_> {
    /// La dirección de un elemento y su número en el bloque.
    #[inline]
    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "se comprueba que esté dentro del bloque"
    )]
    fn element(&self, index: f64) -> Option<(u32, u32)> {
        let position = f64::from(self.plain.index) + index;

        if !is_index(position) || position >= f64::from(self.record.count) {
            return None;
        }

        let position = position as u32;

        Some((self.record.address + position * self.origin.size, position))
    }
}

impl Memory {
    /// Lo que se puede usar con un puntero ya mismo. `is_write`: si también cambiarlo.
    #[inline]
    fn open(&self, value: Packed, is_write: bool) -> Option<Open<'_>> {
        let (plain, loan) = match value.as_pointer() {
            Some(plain) => (plain, None),
            None => self.tracked(value)?,
        };
        let record = self.blocks.get(plain.block);
        let origin = self.blocks.origin(record.origin);
        let is_allowed = record.is_alive()
            && (!origin.is_owned
                || match loan {
                    None => self.loans.are_none_active() || !record.may_be_lent(is_write),
                    Some(loan) => self.loans.allows(&self.blocks, loan, plain.block, is_write),
                });

        is_allowed.then_some(Open {
            plain,
            loan,
            record,
            origin,
        })
    }

    /// Un puntero del almacén que está en un elemento de su bloque, y su préstamo.
    fn tracked(&self, value: Packed) -> Option<(Plain, Option<LoanRef>)> {
        let pointer = self.pointers.get(value.as_tracked()?.0);

        if pointer.is_weak || !matches!(pointer.detail, Detail::Inside) {
            return None;
        }

        let plain = Plain {
            block: pointer.block,
            index: u32::try_from(pointer.index).ok()?,
        };

        Some((plain, pointer.loan))
    }

    // ---- Leer

    /// `nombre[índice]`.
    #[inline]
    pub fn quick_element(&self, target: Packed, index: f64) -> Option<Packed> {
        let open = self.open(target, false)?;
        let (address, _) = open.element(index)?;

        self.quick_load(open.origin.simple?, address, open.loan)
    }

    /// `nodo.campo`.
    #[inline]
    pub fn quick_field(&self, object: Packed, field: MemberId) -> Option<Packed> {
        self.quick_element_field(object, 0.0, field)
    }

    /// `nombre[índice].campo`.
    #[inline]
    pub fn quick_element_field(
        &self,
        target: Packed,
        index: f64,
        field: MemberId,
    ) -> Option<Packed> {
        let open = self.open(target, false)?;
        let part = self.types.get(open.origin.kind).field(field)?;
        let (address, _) = open.element(index)?;

        self.quick_load(part.kind, address + part.offset, open.loan)
    }

    #[inline]
    fn quick_load(&self, kind: Type, address: u32, loan: Option<LoanRef>) -> Option<Packed> {
        match self.bytes.load(kind, address)? {
            Loaded::Number(number) => Some(Packed::number(number)),
            Loaded::Boolean(value) => Some(Packed::boolean(value)),
            Loaded::Pointer(Link::Null | Link::Taken(_)) => Some(Packed::NULL),
            // Lo que se alcanza con un préstamo también queda prestado.
            Loaded::Pointer(Link::Plain(plain))
                if loan.is_none() || !self.blocks.origin_of(plain.block).is_owned =>
            {
                Plain::new(plain.block, plain.index).map(|plain| Value::Pointer(plain).into())
            }
            Loaded::Pointer(_) | Loaded::Character(_) => None,
        }
    }

    // ---- Guardar. Falso, si no se hizo

    /// `nombre[índice] = valor`.
    #[inline]
    pub fn quick_element_store(&mut self, target: Packed, index: f64, value: Packed) -> bool {
        let Some(open) = self.open(target, true) else {
            return false;
        };
        let (Some((address, _)), Some(kind)) = (open.element(index), open.origin.simple) else {
            return false;
        };
        let block = open.plain.block;

        self.quick_store(block, kind, address, value)
    }

    /// `nodo.campo = valor`.
    #[inline]
    pub fn quick_field_store(&mut self, object: Packed, field: MemberId, value: Packed) -> bool {
        let Some(open) = self.open(object, true) else {
            return false;
        };
        let (Some(part), Some((address, _))) = (
            self.types.get(open.origin.kind).field(field),
            open.element(0.0),
        ) else {
            return false;
        };
        let (block, kind, address) = (open.plain.block, part.kind, address + part.offset);

        self.quick_store(block, kind, address, value)
    }

    #[inline]
    fn quick_store(
        &mut self,
        container: BlockRef,
        kind: Type,
        address: u32,
        value: Packed,
    ) -> bool {
        if let Some(number) = value.as_number() {
            return self.bytes.store_number(kind, address, number);
        }
        match (kind, value) {
            (Type::Boolean, Packed::TRUE | Packed::FALSE) => {
                self.bytes.store_boolean(address, value == Packed::TRUE);
                true
            }
            (Type::Pointer, _) => self.quick_link(container, address, value),
            _ => false,
        }
    }

    /// Guarda NULO, un puntero de la memoria manual o el único dueño de un bloque, si ahí no había otro dueño.
    fn quick_link(&mut self, container: BlockRef, address: u32, value: Packed) -> bool {
        let replaced = match self.bytes.link(address) {
            Link::Null | Link::Taken(_) => None,
            Link::Plain(plain) if !self.blocks.origin_of(plain.block).is_owned => Some(plain.block),
            _ => return false,
        };
        let link = match value.as_pointer() {
            Some(plain) => {
                let record = self.blocks.get(plain.block);
                let origin = self.blocks.origin(record.origin);

                if !record.is_alive() || origin.is_shared {
                    return false;
                }
                if origin.is_owned {
                    let can_hold = record.has_no_holder()
                        && self.blocks.origin_of(container).is_owned
                        && !self.would_hold_itself(plain.block, container);

                    if !can_hold {
                        return false;
                    }
                    self.blocks
                        .set_holder(plain.block, Holder::Block(container));
                    self.blocks.set_owns(container);
                }
                self.blocks.set_points(container);
                self.blocks.link(plain.block);
                Link::Plain(plain)
            }
            None if value == Packed::NULL => Link::Null,
            None => return false,
        };

        if let Some(block) = replaced {
            self.blocks.unlink(block);
        }
        self.bytes.store_link(address, link);
        true
    }

    // ---- Pasar la propiedad

    /// Si un bloque tiene un solo dueño y no hay nada prestado de él ni de lo que posee.
    fn can_move(&self, block: BlockRef) -> bool {
        let record = self.blocks.get(block);
        let origin = self.blocks.origin(record.origin);

        record.is_alive()
            && origin.is_owned
            && !origin.is_shared
            && (self.loans.are_none() || !(record.may_be_lent(false) || record.owns()))
    }

    /// `Transferir(variable)` o `retornar variable`: el bloque sale de ella, que deja de servir.
    pub fn quick_move(&mut self, value: Packed, line: Line) -> Option<Packed> {
        if value == Packed::NULL {
            return Some(value);
        }

        let (plain, None) = self.tracked(value)? else {
            return None;
        };

        if !self.can_move(plain.block) {
            return None;
        }

        let moved = Plain::new(plain.block, plain.index)?;

        self.blocks.set_holder(plain.block, Holder::Nobody);
        self.pointers.get_mut(value.as_tracked()?.0).detail = Detail::Left(Ending {
            cause: Cause::Moved,
            line: Some(line),
        });
        Some(Value::Pointer(moved).into())
    }

    /// `Transferir(nodo.campo)`: el bloque sale del campo, que queda en NULO.
    pub fn quick_take(&mut self, object: Packed, field: MemberId) -> Option<Packed> {
        let open = self.open(object, true)?;
        let part = self.types.get(open.origin.kind).field(field)?;
        let address = open.element(0.0)?.0 + part.offset;

        match self.bytes.load(part.kind, address)? {
            Loaded::Pointer(Link::Null) => Some(Packed::NULL),
            Loaded::Pointer(Link::Plain(plain)) if self.can_move(plain.block) => {
                let taken = Plain::new(plain.block, plain.index)?;

                self.blocks.set_holder(plain.block, Holder::Nobody);
                self.blocks.unlink(plain.block);
                self.bytes.store_link(address, Link::Null);
                Some(Value::Pointer(taken).into())
            }
            _ => None,
        }
    }

    /// Una variable que no tiene nada que terminar guarda el único dueño de un bloque.
    pub fn quick_hold(&mut self, previous: Packed, value: Packed) -> Option<Packed> {
        let is_done = match previous.as_tracked() {
            Some(own) => matches!(self.pointers.get(own.0).detail, Detail::Left(_)),
            None => !previous.is_pointer(),
        };

        if !is_done {
            return None;
        }
        if !value.is_pointer() {
            return Some(value);
        }

        let plain = value.as_pointer()?;
        let record = self.blocks.get(plain.block);
        let origin = self.blocks.origin(record.origin);

        if !record.is_alive() || !origin.is_owned || origin.is_shared || !record.has_no_holder() {
            return None;
        }
        self.blocks.set_holder(plain.block, Holder::Variable);
        Some(Value::Tracked(self.track(plain.into())).into())
    }

    // ---- Moverse

    /// Un puntero a otro elemento de un bloque de la memoria manual: `p + 1` o `Direccion(nombre[índice])`.
    #[inline]
    pub fn quick_advance(&self, target: Packed, count: f64) -> Option<Packed> {
        let plain = target.as_pointer()?;
        let record = self.blocks.get(plain.block);
        let origin = self.blocks.origin(record.origin);

        if !record.is_alive() || origin.is_owned {
            return None;
        }

        let (_, position) = Open {
            plain,
            loan: None,
            record,
            origin,
        }
        .element(count)?;

        Plain::new(plain.block, position).map(|plain| Value::Pointer(plain).into())
    }

    /// Lo que va antes del punto en `nombre[índice].campo`, si es una estructura de un bloque.
    #[inline]
    pub fn quick_point(&self, target: Packed, index: f64) -> Option<Packed> {
        let open = self.open(target, false)?;

        if open.loan.is_some() || open.origin.simple.is_some() {
            return None;
        }

        let (_, position) = open.element(index)?;

        Plain::new(open.plain.block, position).map(|plain| Value::Pointer(plain).into())
    }

    /// Los elementos que hay entre dos punteros de un bloque de la memoria manual.
    #[inline]
    pub fn quick_distance(&self, left: Packed, right: Packed) -> Option<f64> {
        let (left, right) = (left.as_pointer()?, right.as_pointer()?);

        (left.block == right.block && self.blocks.is_alive(left.block))
            .then(|| f64::from(left.index) - f64::from(right.index))
    }

    /// La función de un método, si el bloque es de la memoria manual: no hay nada más que comprobar.
    #[inline]
    pub fn quick_method(&self, object: Packed, method: MemberId) -> Option<u32> {
        let plain = object.as_pointer()?;
        let record = self.blocks.get(plain.block);
        let origin = self.blocks.origin(record.origin);

        if !record.is_alive() || origin.is_owned {
            return None;
        }
        self.types.get(origin.kind).method(method)
    }
}
