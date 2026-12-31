//! Las funciones que trabajan con varios elementos seguidos: copiar, rellenar, comparar y buscar.

use std::cmp::Ordering;

use catalogo::memory::{COMPARE, COPY, FILL, FIND, MOVE, Type};

use super::access::Item;
use super::errors::{choose_how, count_elements, describe_count};
use super::pointers::Pointer;
use super::types::Part;
use super::{Checked, Memory, Name};
use crate::heap::Heap;
use crate::value::{Packed, Value};

/// Dos punteros del mismo bloque y lo que hay entre ellos.
const DIFFERENT_BLOCKS: &str =
    "Los dos punteros son de bloques distintos: sólo se puede medir u ordenar dentro del mismo.";

impl Memory {
    // ---- Dos punteros

    /// Si apuntan al mismo bloque. El que dejó de ser dueño ya no apunta a ninguno.
    pub(super) fn are_together(&self, left: &Pointer, right: &Pointer) -> bool {
        left.block == right.block
            && self.left_ending(left).is_none()
            && self.left_ending(right).is_none()
    }

    /// El mismo sitio del mismo bloque: una estructura y su primer campo empiezan juntos.
    pub fn is_same(&self, left: Value, right: Value) -> bool {
        if left == right {
            return true;
        }

        let (Some(left), Some(right)) = (self.view(left), self.view(right)) else {
            return false;
        };

        self.are_together(&left, &right) && self.address_of(&left) == self.address_of(&right)
    }

    /// Los bytes que hay entre dos punteros del mismo bloque: su signo los ordena.
    pub fn span(&self, left: &Pointer, right: &Pointer) -> Checked<i64> {
        for pointer in [left, right] {
            self.require_target(pointer, Name::Unknown)?;
        }
        if !self.are_together(left, right) {
            return Err(DIFFERENT_BLOCKS.to_owned());
        }
        Ok(self.address_of(left).saturating_sub(self.address_of(right)))
    }

    /// Los elementos que hay entre dos punteros del mismo bloque.
    pub fn distance(&self, left: &Pointer, right: &Pointer) -> Checked<f64> {
        let difference = self.span(left, right)?;

        // Los dos recorren el bloque, o los dos apuntan al mismo campo.
        if left.field().map(|field| field.address) != right.field().map(|field| field.address) {
            return Err(
                "Los dos punteros no recorren los mismos elementos: al menos uno apunta a un campo."
                    .to_owned(),
            );
        }

        #[allow(clippy::cast_precision_loss, reason = "la memoria no es tan grande")]
        Ok(difference as f64 / f64::from(self.kind_of(left).size))
    }

    // ---- Zonas

    /// Una parte de un bloque: `count` elementos desde donde apunta.
    fn require_zone(
        &self,
        value: Value,
        count: Packed,
        name: &str,
        is_written: bool,
    ) -> Checked<(Pointer, u32)> {
        let pointer = self.require_pointer(value, name)?;
        let number = count.as_number();
        let Some(whole) =
            number.filter(|number| number.fract() == 0.0 && number.is_finite() && *number >= 0.0)
        else {
            return Err(format!(
                "«{name}» necesita una cantidad entera, desde cero, y recibió {}.",
                describe_count(number, count.value().kind())
            ));
        };

        self.require_target(&pointer, Name::Unknown)?;
        if self.is_owned(&pointer) {
            self.guard(&pointer, is_written, Name::Unknown)?;
        }

        let length = self.length_of(&pointer);

        #[allow(clippy::cast_precision_loss, reason = "un bloque no es tan grande")]
        if pointer.index as f64 + whole > length as f64 {
            return Err(format!(
                "«{name}» llegaría al elemento {} de un bloque que tiene {}.",
                catalogo::number_text(pointer.index as f64 + whole - 1.0),
                count_elements(length)
            ));
        }
        // Un recorrido hacia atrás deja el puntero antes del primero.
        if pointer.index < 0 && whole > 0.0 {
            return Err(format!(
                "«{name}» empezaría en el elemento {} de un bloque que tiene {}.",
                pointer.index,
                count_elements(length)
            ));
        }

        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "cabe en el bloque"
        )]
        Ok((pointer, whole as u32))
    }

    fn require_same_type(&self, left: &Pointer, right: &Pointer, name: &str) -> Checked<()> {
        let (left, right) = (self.kind_of(left), self.kind_of(right));

        // Dos estructuras pueden llamarse igual en archivos que no se ven.
        if std::ptr::eq(left, right) {
            return Ok(());
        }
        Err(format!(
            "«{name}» necesita dos bloques del mismo tipo, y recibió uno de «{}» y otro de «{}».",
            left.name, right.name
        ))
    }

    /// Dónde empieza una zona que ya se comprobó.
    fn start_of(&self, pointer: &Pointer) -> u32 {
        // Una zona vacía puede empezar fuera de su bloque.
        u32::try_from(self.address_of(pointer)).unwrap_or(0)
    }

    /// Con una copia, lo que posee la zona tendría dos dueños.
    fn reject_owners(&self, pointer: &Pointer, count: u32, name: &str) -> Checked<()> {
        if !self.blocks.get(pointer.block).owns() {
            return Ok(());
        }

        let kind = self.kind_of(pointer);
        let start = self.start_of(pointer);

        for element in 0..count {
            for part in kind.parts.iter().filter(|part| part.kind == Type::Pointer) {
                let address = start + element * kind.size + part.offset;

                if self.is_owner_link(self.bytes.link(address)) {
                    let what = if kind.simple.is_some() {
                        "el elemento".to_owned()
                    } else {
                        format!("el campo «{}» del elemento", self.types.member(part.name))
                    };

                    return Err(format!(
                        "«{name}» no copia {what} {}, que es dueño de su bloque: tendría dos dueños. {}",
                        pointer.index + i64::from(element),
                        choose_how()
                    ));
                }
            }
        }
        Ok(())
    }

    /// `CopiarMemoria` y `MoverMemoria`. También copia los elementos que no tienen valor: siguen sin tenerlo.
    pub fn copy_zone(
        &mut self,
        target: Value,
        source: Value,
        count: Packed,
        allows_overlap: bool,
    ) -> Checked<()> {
        let name = if allows_overlap { MOVE } else { COPY };
        let (target, _) = self.require_zone(target, count, name, true)?;
        let (source, count) = self.require_zone(source, count, name, false)?;

        self.require_same_type(&target, &source, name)?;

        let kind = self.kind_of(&target);
        let (size, unit, has_pointers) = (kind.size, kind.unit(), kind.has_pointers());
        let bytes = i64::from(count) * i64::from(size);
        let distance = self.address_of(&target) - self.address_of(&source);

        if !allows_overlap && self.are_together(&target, &source) && distance.abs() < bytes {
            return Err(format!(
                "«{COPY}» no puede copiar entre dos zonas que se pisan. «{MOVE}» sí puede."
            ));
        }
        self.reject_owners(&source, count, name)?;
        self.work += u64::from(count);

        let (to, from) = (self.start_of(&target), self.start_of(&source));

        if has_pointers {
            self.copy_elements(&target, to, from, count)
        } else {
            self.bytes.copy(to, from, count * size, unit);
            Ok(())
        }
    }

    /// Lo mismo, si cada elemento tiene algún puntero.
    fn copy_elements(&mut self, target: &Pointer, to: u32, from: u32, count: u32) -> Checked<()> {
        let kind = self.kind_of(target);
        let (size, parts) = (kind.size, kind.parts.clone());
        // Dentro del mismo bloque, el orden evita leer lo que ya se escribió.
        let elements = || {
            let is_forward = to <= from;

            (0..count).map(move |done| size * if is_forward { done } else { count - 1 - done })
        };
        let mut replaced = Vec::new();

        for element in elements() {
            for part in parts.iter().filter(|part| part.kind != Type::Pointer) {
                let offset = element + part.offset;

                self.bytes
                    .copy_bytes(to + offset, from + offset, part.kind.size());
            }
        }
        for element in elements() {
            for part in &parts {
                let offset = element + part.offset;
                let has_value = self.bytes.has_value(from + offset);

                if part.kind == Type::Pointer {
                    let previous = self.bytes.link(to + offset);

                    self.require_replacing(previous)?;

                    let link = self.bytes.link(from + offset);
                    let link = self.copy_link(target.block, link);

                    self.bytes.store_link(to + offset, link);
                    if !previous.is_null() {
                        replaced.push(previous);
                    }
                }
                self.bytes.set_value(to + offset, has_value);
            }
        }
        for link in replaced {
            self.drop_link(link);
        }
        Ok(())
    }

    /// Una parte de un elemento de una zona ya comprobada.
    fn load_part(
        &self,
        pointer: &Pointer,
        start: u32,
        step: u32,
        part: &Part,
        name: &str,
    ) -> Checked<Item> {
        let kind = self.kind_of(pointer);
        let address = start + step * kind.size + part.offset;

        self.load_item(pointer, part.kind, address).ok_or_else(|| {
            let position = format!("{} de su bloque", pointer.index + i64::from(step));
            let what = if kind.simple.is_some() {
                format!("un elemento sin valor: el {position}")
            } else {
                format!(
                    "un campo sin valor: «{}», del elemento {position}",
                    self.types.member(part.name)
                )
            };

            format!("«{name}» llegó a {what}. {}", self.advise_value(pointer))
        })
    }

    /// Un orden entre dos valores del mismo tipo. Dos punteros distintos se ordenan por su dirección.
    fn order(&self, left: &Item, right: &Item) -> Ordering {
        match (left, right) {
            (Item::Pointer(left), Item::Pointer(right)) => {
                let (first, second) = (self.address_of(left), self.address_of(right));

                if self.are_together(left, right) && first == second {
                    Ordering::Equal
                } else if first < second {
                    Ordering::Less
                } else {
                    Ordering::Greater
                }
            }
            (Item::Null, Item::Null) => Ordering::Equal,
            (Item::Null, _) => Ordering::Less,
            (_, Item::Null) => Ordering::Greater,
            // Un carácter se ordena por su código.
            (Item::Character(left), Item::Character(right)) => left.cmp(right),
            (Item::Boolean(left), Item::Boolean(right)) => left.cmp(right),
            (Item::Number(left), Item::Number(right)) => {
                left.partial_cmp(right).unwrap_or(Ordering::Equal)
            }
            _ => Ordering::Equal,
        }
    }

    /// `CompararMemoria`. Las estructuras se comparan campo a campo, sin mirar los bytes que no se usan.
    pub fn compare_zones(&mut self, left: Value, right: Value, count: Packed) -> Checked<Ordering> {
        let (left, _) = self.require_zone(left, count, COMPARE, false)?;
        let (right, count) = self.require_zone(right, count, COMPARE, false)?;

        self.require_same_type(&left, &right, COMPARE)?;

        let (first, second) = (self.start_of(&left), self.start_of(&right));

        for step in 0..count {
            self.work += 1;
            for part in &self.kind_of(&left).parts {
                let result = self.order(
                    &self.load_part(&left, first, step, part, COMPARE)?,
                    &self.load_part(&right, second, step, part, COMPARE)?,
                );

                if result.is_ne() {
                    return Ok(result);
                }
            }
        }
        Ok(Ordering::Equal)
    }
}

impl Heap {
    /// Que un tipo admita un valor.
    fn require_fitting(&mut self, kind: Type, value: Packed) -> Checked<Item> {
        let (given, code) = self.given(value);

        match kind.explain(given) {
            Some(problem) => Err(problem),
            None => Ok(match value.value() {
                Value::Number(number) => Item::Number(number),
                Value::Boolean(value) => Item::Boolean(value),
                Value::Text(_) => Item::Character(code.expect("es un texto con un carácter")),
                other => self.memory.view(other).map_or(Item::Null, Item::Pointer),
            }),
        }
    }

    /// `RellenarMemoria`
    pub fn fill_zone(&mut self, target: Value, value: Packed, count: Packed) -> Checked<()> {
        let (pointer, count) = self.memory.require_zone(target, count, FILL, true)?;

        self.memory.require_simple(&pointer, FILL)?;

        let kind = self.memory.kind_of(&pointer);
        let (size, simple) = (kind.size, kind.simple.expect("ya se comprobó"));
        let item = self.require_fitting(simple, value)?;

        if let Item::Pointer(value) = item
            && self.memory.is_owner(&value)
        {
            return Err(format!(
                "«{FILL}» guarda lo mismo en varios elementos, y un bloque sólo tiene un dueño."
            ));
        }

        let start = self.memory.start_of(&pointer);

        for step in 0..count {
            self.store_item(pointer.block, simple, start + step * size, value)?;
        }
        self.memory.work += u64::from(count);
        Ok(())
    }

    /// `BuscarEnMemoria`: el primer elemento con ese valor.
    pub fn find_in_zone(
        &mut self,
        source: Value,
        value: Packed,
        count: Packed,
    ) -> Checked<Option<Pointer>> {
        let (pointer, count) = self.memory.require_zone(source, count, FIND, false)?;

        self.memory.require_simple(&pointer, FIND)?;

        let kind = self.memory.kind_of(&pointer);
        let (part, simple) = (kind.parts[0], kind.simple.expect("ya se comprobó"));
        let wanted = self.require_fitting(simple, value)?;

        if self.memory.is_owned(&pointer) {
            return Err(self.memory.explain_loose(&pointer, Name::Unknown, None));
        }

        let start = self.memory.start_of(&pointer);

        for step in 0..count {
            self.memory.work += 1;

            let item = self.memory.load_part(&pointer, start, step, &part, FIND)?;

            if self.memory.order(&item, &wanted).is_eq() {
                return self
                    .memory
                    .advance(&pointer, Ok(f64::from(step)), Name::Unknown, false)
                    .map(Some);
            }
        }
        Ok(None)
    }
}
