//! Leer y escribir en la memoria. Lo corriente se hace antes en `quick`; aquí está la operación entera, y sus errores.

use bytecode::MemberId;
use catalogo::memory::{Given, Type};
use catalogo::number_text;
use catalogo::values::explain_index_kind;

use super::bytes::Loaded;
use super::errors::{MANUAL_HOLDER, count_elements, explain_stored_loan};
use super::pointers::{Detail, Field, Holder, Link, Pointer};
use super::types::Part;
use super::{Checked, Memory, Name};
use crate::heap::Heap;
use crate::text::Units;
use crate::value::{BlockRef, Packed, Plain, Value};

/// Lo que hay en un elemento de la memoria.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Item {
    Number(f64),
    Boolean(bool),
    /// El código de un carácter.
    Character(u32),
    Null,
    Pointer(Pointer),
}

/// Un número entero, si un valor lo es.
fn whole(value: Packed) -> Option<f64> {
    value
        .as_number()
        .filter(|number| number.fract() == 0.0 && number.is_finite())
}

impl Memory {
    // ---- Dónde está cada cosa

    /// La dirección del elemento `index`, contado desde un puntero. Nada, si no está.
    fn locate(&self, pointer: &Pointer, index: Option<f64>) -> Option<u32> {
        let index = index?;

        if self.ending_of(pointer).is_some() {
            return None;
        }

        #[allow(clippy::cast_precision_loss, reason = "un bloque no es tan grande")]
        let (position, length) = (pointer.index as f64 + index, self.length_of(pointer) as f64);

        if position < 0.0 || position >= length {
            return None;
        }

        #[allow(clippy::cast_possible_truncation, reason = "está dentro del bloque")]
        let position = position as i64;
        let address = self.address_of(&Pointer {
            index: position,
            ..*pointer
        });

        Some(u32::try_from(address).expect("está dentro de la memoria"))
    }

    /// Un campo de la estructura a la que apunta un puntero.
    fn locate_field(&self, pointer: &Pointer, field: MemberId) -> Option<(u32, usize, Part)> {
        // Lo que está fuera de su bloque, o ya es un campo, no apunta a una estructura.
        if !matches!(pointer.detail, Detail::Inside | Detail::Stored(_))
            || self.ending_of(pointer).is_some()
        {
            return None;
        }

        let kind = self.kind_of(pointer);
        let part = *kind.field(field)?;
        let position = kind
            .parts
            .iter()
            .position(|other| other.name == field)
            .expect("ya se encontró");
        let start = u32::try_from(self.address_of(pointer)).expect("está dentro de la memoria");

        Some((start + part.offset, position, part))
    }

    // ---- Punteros guardados en la memoria

    /// Lo que hay en una dirección. Nada, si no tiene valor. `target` es el puntero con el que se llega a ella.
    pub(super) fn load_item(&self, target: &Pointer, kind: Type, address: u32) -> Option<Item> {
        Some(match self.bytes.load(kind, address)? {
            Loaded::Number(number) => Item::Number(number),
            Loaded::Boolean(value) => Item::Boolean(value),
            Loaded::Character(code) => Item::Character(code),
            Loaded::Pointer(link) => self
                .load_link(link, target.block, address, target.loan)
                .map_or(Item::Null, Item::Pointer),
        })
    }

    /// El puntero al que corresponde un enlace. Nada, si es NULO.
    ///
    /// Lo que se alcanza con un préstamo llega prestado: ni se puede guardar ni permite más que él. Uno compartido lleva
    /// sus propios préstamos, y no depende del bloque que lo contiene.
    pub(super) fn load_link(
        &self,
        link: Link,
        container: BlockRef,
        address: u32,
        loan: Option<super::loans::LoanRef>,
    ) -> Option<Pointer> {
        Some(match link {
            Link::Null | Link::Taken(_) => return None,
            Link::Plain(plain) => {
                let is_owned = self.blocks.origin_of(plain.block).is_owned;

                Pointer::from(plain).with_loan(loan.filter(|_| is_owned))
            }
            Link::Shared(plain) => Pointer {
                holder: Holder::Block(container),
                detail: Detail::Stored(address),
                ..Pointer::from(plain)
            },
            Link::Weak(plain) => Pointer {
                is_weak: true,
                ..Pointer::from(plain)
            },
            Link::Apart(position) => {
                let pointer = self.apart(position);

                if self.is_owner(&pointer) && !self.is_shared(&pointer) {
                    pointer.with_loan(loan)
                } else {
                    pointer
                }
            }
        })
    }

    pub(super) fn apart(&self, position: u32) -> Pointer {
        self.apart[position as usize].expect("sigue guardado")
    }

    /// El enlace con el que se guarda un puntero en un bloque.
    pub(super) fn link_to(&mut self, container: BlockRef, pointer: &Pointer) -> Link {
        self.blocks.set_points(container);

        if matches!(pointer.detail, Detail::Inside)
            && self.blocks.is_alive(pointer.block)
            && let Ok(index) = u32::try_from(pointer.index)
        {
            let plain = Plain {
                block: pointer.block,
                index,
            };

            self.blocks.link(pointer.block);
            return if pointer.is_weak {
                Link::Weak(plain)
            } else if self.is_shared(pointer) {
                Link::Shared(plain)
            } else {
                Link::Plain(plain)
            };
        }

        let kept = Some(Pointer {
            own: None,
            ..*pointer
        });
        let position = if let Some(position) = self.free_apart.pop() {
            self.apart[position as usize] = kept;
            position
        } else {
            self.apart.push(kept);
            u32::try_from(self.apart.len() - 1).expect("hay menos que bytes")
        };

        Link::Apart(position)
    }

    /// Otro enlace al mismo sitio, para guardarlo en un bloque.
    pub(super) fn copy_link(&mut self, container: BlockRef, link: Link) -> Link {
        if let Link::Apart(position) = link {
            let pointer = self.apart(position);

            return self.link_to(container, &pointer);
        }
        let Some(block) = link.block() else {
            return Link::Null;
        };

        self.blocks.set_points(container);
        self.blocks.link(block);
        link
    }

    /// Un enlace deja de estar guardado. Dice qué bloque se queda sin dueño con él, que hay que liberar.
    pub(super) fn leave_link(&mut self, link: Link) -> Option<BlockRef> {
        if let Link::Apart(position) = link {
            self.apart[position as usize] = None;
            self.free_apart.push(position);
            return None;
        }

        let block = link.block()?;
        let origin = self.blocks.origin_of(block);
        let is_last = origin.is_owned
            && self.blocks.is_alive(block)
            && match link {
                Link::Plain(_) => true,
                Link::Shared(_) => self.blocks.remove_owners(block, 1) == 0,
                _ => false,
            };

        self.blocks.unlink(block);
        is_last.then_some(block)
    }

    /// Lo mismo, y libera su bloque si hace falta.
    pub(super) fn drop_link(&mut self, link: Link) {
        if let Some(block) = self.leave_link(link) {
            self.release_all(block, super::pointers::Cause::Ended, None);
        }
    }

    /// Si un enlace es de un dueño, aunque su bloque ya se haya liberado.
    pub(super) fn is_owner_link(&self, link: Link) -> bool {
        match link {
            Link::Plain(plain) | Link::Shared(plain) => self.blocks.origin_of(plain.block).is_owned,
            Link::Apart(position) => self.is_owner(&self.apart(position)),
            Link::Null | Link::Taken(_) | Link::Weak(_) => false,
        }
    }

    /// El bloque del que es dueño un enlace, si sigue sin liberar.
    pub(super) fn owned_by(&self, link: Link) -> Option<BlockRef> {
        match link {
            Link::Plain(plain) | Link::Shared(plain) => Some(plain.block).filter(|&block| {
                self.blocks.origin_of(block).is_owned && self.blocks.is_alive(block)
            }),
            _ => None,
        }
    }

    /// No se puede escribir sobre un dueño si con él se liberaría algo prestado.
    pub(super) fn require_replacing(&self, link: Link) -> Checked<()> {
        match self.owned_by(link) {
            Some(block) => self.require_ending(block, Name::Unknown),
            None => Ok(()),
        }
    }

    /// Guarda un puntero, o NULO. Si ahí había un dueño, lo que poseía se libera.
    pub(super) fn store_pointer(
        &mut self,
        container: BlockRef,
        address: u32,
        pointer: Option<Pointer>,
    ) -> Checked<()> {
        let replaced = self.bytes.link(address);

        if pointer.is_some_and(|pointer| self.is_borrowed(&pointer)) {
            return Err(explain_stored_loan());
        }
        self.require_replacing(replaced)?;

        let link = match pointer {
            None => Link::Null,
            Some(pointer) => {
                if self.is_owner(&pointer) {
                    self.hold(&pointer, Holder::Block(container))?;
                    self.blocks.set_owns(container);
                }
                self.link_to(container, &pointer)
            }
        };

        self.bytes.store_link(address, link);
        self.drop_link(replaced);
        Ok(())
    }

    /// Quién puede ser dueño de otro bloque.
    pub(super) fn require_owning_holder(&self, holder: Holder) -> Checked<()> {
        match holder {
            Holder::Block(block) if !self.blocks.origin_of(block).is_owned => {
                Err(MANUAL_HOLDER.to_owned())
            }
            _ => Ok(()),
        }
    }

    // ---- Avanzar

    /// El puntero que resulta de avanzar o retroceder. Puede quedar justo después del último elemento, aunque ahí no se
    /// lea nada. `is_loop` si lo avanza un `para`, que siempre da un paso más allá de su límite: ese puntero no llega a
    /// usarse, y si se usa es un error.
    pub fn advance(
        &mut self,
        target: &Pointer,
        count: Result<f64, String>,
        name: Name<'_>,
        is_loop: bool,
    ) -> Checked<Pointer> {
        self.require_target(target, name)?;

        let count = match count {
            Ok(count) if count.fract() == 0.0 && count.is_finite() => count,
            Ok(count) => {
                return Err(format!(
                    "Un puntero avanza un número entero de elementos, y recibió {}.",
                    number_text(count)
                ));
            }
            Err(received) => {
                return Err(format!(
                    "Un puntero avanza un número entero de elementos, y recibió {received}."
                ));
            }
        };
        #[allow(clippy::cast_precision_loss, reason = "un bloque no es tan grande")]
        let (index, length) = (target.index as f64 + count, self.length_of(target) as f64);

        if self.is_owned(target) {
            let instead = name
                .is_known()
                .then(|| format!("Usa sus índices, como en «{name}[{}]»", number_text(index)));

            return Err(self.explain_loose(target, name, instead));
        }
        if !is_loop && !(0.0..=length).contains(&index) {
            return Err(match target.field() {
                Some(field) => format!(
                    "El puntero apunta sólo al campo «{}»: no llega a los demás.",
                    self.part_name(target, field)
                ),
                None => format!(
                    "El puntero quedaría en el elemento {} de un bloque que tiene {}. \
                     Sólo puede llegar hasta justo después del último.",
                    number_text(index),
                    count_elements(self.length_of(target))
                ),
            });
        }

        let is_inside = index >= 0.0 && index < length;

        Ok(Pointer {
            #[allow(
                clippy::cast_possible_truncation,
                reason = "uno enorme no se puede usar"
            )]
            index: index as i64,
            detail: match target.detail {
                field @ Detail::Field(_) => field,
                _ if is_inside => Detail::Inside,
                _ => Detail::Outside,
            },
            own: None,
            ..*target
        })
    }

    /// Un elemento de un puntero, que ya se sabe que existe.
    fn element(&self, pointer: &Pointer, address: u32) -> Pointer {
        let start = self.blocks.get(pointer.block).address;
        let size = self.origin_of(pointer).size;

        Pointer::inside(pointer.block, i64::from((address - start) / size)).with_loan(pointer.loan)
    }
}

impl Heap {
    /// Lo que se leyó de la memoria, como valor.
    pub(super) fn item_value(&mut self, item: Item) -> Value {
        match item {
            Item::Number(number) => Value::Number(number),
            Item::Boolean(value) => Value::Boolean(value),
            Item::Null => Value::Null,
            Item::Pointer(pointer) => self.memory.pointer_value(pointer),
            Item::Character(code) => Value::Text(match u8::try_from(code) {
                Ok(byte) => self.letter(u16::from(byte)),
                Err(_) => self.add_text(Units::from_code(code)),
            }),
        }
    }

    /// Un valor que se quiere guardar, como lo ve un tipo, y el código de su primer carácter si es un texto.
    pub(super) fn given(&mut self, value: Packed) -> (Given, Option<u32>) {
        match value.value() {
            Value::Null | Value::Unset => (Given::Null, None),
            Value::Boolean(value) => (Given::Boolean(value), None),
            Value::Number(number) => (Given::Number(number), None),
            Value::Text(text) => {
                let mut codes = self.units(text).codes();
                let first = codes.next();
                let characters = usize::from(first.is_some()) + codes.count();

                (Given::Text { characters }, first)
            }
            other => (Given::Other(other.kind()), None),
        }
    }

    /// Guarda un valor si su tipo lo admite. `container` es el bloque donde está esa dirección.
    pub(super) fn store_item(
        &mut self,
        container: BlockRef,
        kind: Type,
        address: u32,
        value: Packed,
    ) -> Checked<()> {
        if let Some(number) = value.as_number()
            && self.memory.bytes.store_number(kind, address, number)
        {
            return Ok(());
        }

        let (given, first) = self.given(value);

        if let Some(problem) = kind.explain(given) {
            return Err(problem);
        }
        match (kind, value.value()) {
            (Type::Boolean, Value::Boolean(value)) => {
                self.memory.bytes.store_boolean(address, value);
            }
            (Type::Character, _) => {
                let code = first.expect("es un texto con un carácter");

                self.memory.bytes.store_character(address, code);
            }
            (_, value) => {
                let pointer = self.memory.view(value);

                self.memory.store_pointer(container, address, pointer)?;
            }
        }
        Ok(())
    }

    // ---- Elementos

    /// Por qué no se puede usar el elemento `index` de un puntero.
    fn explain_access(
        &mut self,
        pointer: &Pointer,
        index: Packed,
        name: Name<'_>,
        label: Option<&str>,
    ) -> String {
        if let Err(problem) = self.memory.require_target(pointer, name) {
            return problem;
        }

        let Some(number) = index.as_number() else {
            let text = match index.value() {
                Value::Text(text) => {
                    let mut content = String::new();

                    self.units(text).push_to(&mut content);
                    Some(content)
                }
                _ => None,
            };

            return explain_index_kind(&name.to_string(), index.value().kind(), text.as_deref());
        };

        if whole(index).is_none() {
            return format!(
                "El índice de «{name}» debe ser un número entero, y es {}.",
                number_text(number)
            );
        }
        if pointer.index == 0 {
            return match pointer.field() {
                None => format!(
                    "El índice {} está fuera del bloque «{name}», que tiene {}.",
                    number_text(number),
                    count_elements(self.memory.length_of(pointer))
                ),
                Some(field) => format!(
                    "«{name}» apunta sólo al campo «{}»: no llega a los demás.",
                    self.memory.part_name(pointer, field)
                ),
            };
        }

        let label = label.map_or_else(|| format!("{name}[{}]", number_text(number)), str::to_owned);

        self.memory.explain_outside(pointer, name, &label)
    }

    /// Un puntero y la dirección de uno de sus elementos.
    pub(super) fn locate_element(
        &mut self,
        target: Value,
        index: Packed,
        name: Name<'_>,
        label: Option<&str>,
    ) -> Checked<(Pointer, u32)> {
        let Some(pointer) = self.memory.view(target) else {
            return Err(Memory::explain_null(name));
        };

        match self.memory.locate(&pointer, whole(index)) {
            Some(address) => Ok((pointer, address)),
            None => Err(self.explain_access(&pointer, index, name, label)),
        }
    }

    /// `nombre[índice]`, o `*nombre` si se da `label`: cómo se escribió, para los mensajes.
    pub fn read_element(
        &mut self,
        target: Value,
        index: Packed,
        name: Name<'_>,
        label: Option<&str>,
    ) -> Checked<Value> {
        let (pointer, address) = self.locate_element(target, index, name, label)?;

        if self.memory.is_owned(&pointer) {
            self.memory.guard(&pointer, false, name)?;
        }

        let simple = self.memory.kind_of(&pointer).simple;

        if let Some(item) = simple.and_then(|kind| self.memory.load_item(&pointer, kind, address)) {
            return Ok(self.item_value(item));
        }

        let label = element_label(index, name, label);

        Err(if simple.is_some() {
            self.memory.explain_empty(&pointer, &label, "")
        } else {
            self.memory.explain_whole(&pointer, &label)
        })
    }

    /// `nombre[índice] = valor`, o `*nombre = valor`.
    pub fn write_element(
        &mut self,
        target: Value,
        index: Packed,
        value: Packed,
        name: Name<'_>,
        label: Option<&str>,
    ) -> Checked<()> {
        let (pointer, address) = self.locate_element(target, index, name, label)?;

        if self.memory.is_owned(&pointer) {
            self.memory.guard(&pointer, true, name)?;
        }
        match self.memory.kind_of(&pointer).simple {
            Some(kind) => self.store_item(pointer.block, kind, address, value),
            None => {
                let label = element_label(index, name, label);

                Err(self.memory.explain_whole(&pointer, &label))
            }
        }
    }

    /// Un puntero a un elemento, que debe existir: el de `nombre[índice]` en `nombre[índice].campo`.
    pub fn point_to(
        &mut self,
        target: Value,
        index: Packed,
        name: Name<'_>,
        label: Option<&str>,
    ) -> Checked<Value> {
        let (pointer, address) = self.locate_element(target, index, name, label)?;

        self.memory.require_active(&pointer, name)?;

        let element = self.memory.element(&pointer, address);

        Ok(self.memory.pointer_value(element))
    }

    /// Si apunta a un bloque de estructuras: sus elementos no son valores, sino sitios con campos.
    pub fn points_to_structure(&self, value: Value) -> bool {
        self.memory
            .view(value)
            .is_some_and(|pointer| self.memory.kind_of(&pointer).simple.is_none())
    }

    // ---- Campos

    /// Una estructura y dónde está uno de sus campos.
    pub(super) fn locate_part(
        &mut self,
        object: Value,
        field: MemberId,
        name: Name<'_>,
    ) -> Checked<(Pointer, u32, usize, Part)> {
        if let Some(pointer) = self.memory.view(object)
            && let Some((address, position, part)) = self.memory.locate_field(&pointer, field)
        {
            return Ok((pointer, address, position, part));
        }
        Err(self.explain_field(object, field, name))
    }

    /// Por qué no se puede usar un campo. `owner` es lo que va antes del punto, como se escribió; puede ser `(*p)`.
    fn explain_field(&self, object: Value, field: MemberId, owner: Name<'_>) -> String {
        let name = owner.plain();
        let field_name = self.memory.types.member(field);

        if matches!(object, Value::Null | Value::Unset) {
            return format!(
                "«{name}» vale NULO: no apunta a ninguna estructura, y no tiene el campo «{field_name}»."
            );
        }

        let Some(pointer) = self.memory.view(object) else {
            return format!(
                "«{name}» es {} y no tiene campos: sólo los tiene un puntero a una estructura.",
                object.kind().describe()
            );
        };

        if let Err(problem) = self.memory.require_target(&pointer, Name::Text(&name)) {
            return problem;
        }

        let kind = self.memory.kind_of(&pointer);

        match kind.simple {
            Some(Type::Pointer) => format!(
                "«{name}» apunta a un puntero, no a una estructura. \
                 El campo de aquello a lo que lleva es «(*{owner}).{field_name}»."
            ),
            Some(_) => format!(
                "«{name}» apunta a un elemento de «{}», que no tiene campos.",
                kind.name
            ),
            None if kind.field(field).is_none() => format!(
                "«{name}» apunta a una estructura «{}», que no tiene el campo «{field_name}». Tiene {}.",
                kind.name,
                self.memory.types.list_fields(kind)
            ),
            None => self.memory.explain_outside(
                &pointer,
                Name::Text(&name),
                &format!("{owner}.{field_name}"),
            ),
        }
    }

    /// `nombre.campo`
    pub fn read_field(&mut self, object: Value, field: MemberId, name: Name<'_>) -> Checked<Value> {
        let (pointer, address, _, part) = self.locate_part(object, field, name)?;

        if self.memory.is_owned(&pointer) {
            self.memory.guard(&pointer, false, name)?;
        }
        if let Some(item) = self.memory.load_item(&pointer, part.kind, address) {
            return Ok(self.item_value(item));
        }

        let detail = if self.memory.length_of(&pointer) == 1 {
            String::new()
        } else {
            format!(" Es del elemento {} de su bloque.", pointer.index)
        };
        let label = format!("{name}.{}", self.memory.types.member(field));

        Err(self.memory.explain_empty(&pointer, &label, &detail))
    }

    /// `nombre.campo = valor`
    pub fn write_field(
        &mut self,
        object: Value,
        field: MemberId,
        value: Packed,
        name: Name<'_>,
    ) -> Checked<()> {
        let (pointer, address, _, part) = self.locate_part(object, field, name)?;

        if self.memory.is_owned(&pointer) {
            self.memory.guard(&pointer, true, name)?;
        }
        self.store_item(pointer.block, part.kind, address, value)
    }

    /// `Direccion(nombre.campo)`
    pub fn address_of_field(
        &mut self,
        object: Value,
        field: MemberId,
        name: Name<'_>,
    ) -> Checked<Value> {
        let (pointer, address, position, _) = self.locate_part(object, field, name)?;

        if self.memory.is_owned(&pointer) {
            let instead = format!(
                "Usa «{name}.{}» directamente",
                self.memory.types.member(field)
            );

            return Err(self.memory.explain_loose(&pointer, name, Some(instead)));
        }

        let part = u16::try_from(position).expect("una estructura no tiene tantos campos");

        Ok(self.memory.pointer_value(Pointer {
            index: 0,
            detail: Detail::Field(Field { address, part }),
            own: None,
            ..pointer
        }))
    }

    /// La función de un método, que tiene la estructura a la que apunta un puntero.
    pub fn find_method(&self, object: Value, method: MemberId, owner: Name<'_>) -> Checked<u32> {
        if let Some(pointer) = self.memory.view(object)
            && matches!(pointer.detail, Detail::Inside | Detail::Stored(_))
            && self.memory.ending_of(&pointer).is_none()
            && let Some(function) = self.memory.kind_of(&pointer).method(method)
        {
            return Ok(function);
        }
        Err(self.explain_method(object, method, owner))
    }

    fn explain_method(&self, object: Value, method: MemberId, owner: Name<'_>) -> String {
        let name = owner.plain();
        let method_name = self.memory.types.member(method);

        if matches!(object, Value::Null | Value::Unset) {
            return format!(
                "«{name}» vale NULO: no apunta a ninguna estructura, y no se puede llamar a «{method_name}»."
            );
        }

        let Some(pointer) = self.memory.view(object) else {
            return format!(
                "«{name}» es {} y no tiene métodos: sólo los tiene un puntero a una estructura.",
                object.kind().describe()
            );
        };

        if let Err(problem) = self.memory.require_target(&pointer, Name::Text(&name)) {
            return problem;
        }

        let kind = self.memory.kind_of(&pointer);

        match kind.simple {
            Some(Type::Pointer) => format!(
                "«{name}» apunta a un puntero, no a una estructura. \
                 El método de aquello a lo que lleva es «(*{owner}).{method_name}()»."
            ),
            Some(_) => format!(
                "«{name}» apunta a un elemento de «{}», que no tiene métodos.",
                kind.name
            ),
            None if kind.method(method).is_none() => {
                let known = self.memory.types.list_methods(kind);
                let known = if known.is_empty() {
                    "No tiene ninguno.".to_owned()
                } else {
                    format!("Tiene {known}.")
                };

                format!(
                    "«{name}» apunta a una estructura «{}», que no tiene el método «{method_name}». {known}",
                    kind.name
                )
            }
            None => self.memory.explain_outside(
                &pointer,
                Name::Text(&name),
                &format!("{owner}.{method_name}()"),
            ),
        }
    }
}

/// Cómo se nombra un elemento, si no se sabe cómo se escribió.
pub(super) fn element_label(index: Packed, name: Name<'_>, label: Option<&str>) -> String {
    label.map_or_else(
        || {
            format!(
                "{name}[{}]",
                number_text(index.as_number().unwrap_or_default())
            )
        },
        str::to_owned,
    )
}
