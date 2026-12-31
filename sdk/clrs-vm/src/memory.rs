//! La memoria de `clrs.lib.mem`: sus bloques, los punteros a ellos y lo que contienen.
//!
//! Es un asignador de memoria dinámica que comprueba cada acceso. `space` reparte las direcciones, `bytes` guarda lo que hay
//! en cada una, `blocks` sabe qué bloques hay y `loans`, qué está prestado. Aquí están los punteros y las reglas:
//!
//! - `access` lee y escribe elementos y campos, y `quick` hace lo mismo cuando no hay nada especial que mirar.
//! - `lifetime` reserva, cambia de tamaño y libera.
//! - `ownership` pasa, presta, comparte y copia los bloques con propiedad.
//! - `variables` sabe qué termina con cada variable y qué usos copiarían un bloque sin querer.
//! - `zones` copia, rellena, compara y busca varios elementos.
//! - `report` avisa de lo que quedó sin liberar, `recovery` termina lo que un error dejó a medias `inspection` describe un puntero y
//!   `view`, todos los bloques.
//!
//! Un bloque con propiedad tiene un solo dueño, que es quien guarda su puntero: una variable u otro bloque con propiedad.
//! Los bloques manuales nunca se liberan solos, y por eso no pueden ser dueños de otro. Un bloque compartido tiene varios
//! dueños y se libera con el último.

mod access;
mod blocks;
mod bytes;
mod errors;
mod inspection;
mod lifetime;
mod loans;
mod names;
mod ownership;
mod pointers;
mod quick;
mod recovery;
mod report;
mod space;
mod types;
mod variables;
mod view;
mod zones;

use bytecode::{MemberId, Program};

use crate::pool::{Pool, SLOT_SIZE};
use crate::value::{Plain, PointerRef, Value};
use blocks::{Blocks, Origin};
use bytes::Bytes;
pub(crate) use lifetime::Request;
use loans::Loans;
pub(crate) use names::Name;
pub(crate) use pointers::Pointer;
use pointers::{Cause, Detail, Ending, Field, Link};
pub(crate) use recovery::Loose;
use space::Space;
use types::{ElementType, Types};
pub(crate) use variables::{Destination, Holding};
pub(crate) use view::MemoryView;

/// Lo que da una operación, o por qué se detiene el programa.
pub(crate) type Checked<T> = Result<T, String>;

/// Una operación que no es de punteros, como `p * 2`.
pub(crate) const NOT_A_NUMBER: &str =
    "Un puntero sólo se puede avanzar con «+» y «-», restar a otro o comparar.";

/// Cuántos bloques que terminaron pueden esperar a la siguiente limpieza del almacén.
const MAXIMUM_ENDED: usize = 1 << 20;

pub(crate) struct Memory {
    types: Types,
    /// Los archivos del programa, si son varios.
    files: Vec<String>,
    space: Space,
    bytes: Bytes,
    blocks: Blocks,
    loans: Loans,
    /// Los punteros que recuerdan algo más que su bloque y su elemento.
    pointers: Pool<Pointer>,
    /// Los que están guardados en la memoria y no caben en ella.
    apart: Vec<Option<Pointer>>,
    free_apart: Vec<u32>,
    /// Los bytes pedidos y sin liberar, y el máximo que se llegó a usar.
    in_use: u32,
    peak: u32,
    /// Lo que se ha pedido al almacén desde la última limpieza.
    pub allocated: usize,
    /// Cuánto ha trabajado: un punto por cada elemento que recorre y por cada bloque que termina.
    pub work: u64,
    /// Cuántos bloques que terminaron hacen falta para adelantar la siguiente.
    ended_limit: usize,
}

impl Memory {
    pub fn new() -> Self {
        Self {
            types: Types::default(),
            files: Vec::new(),
            space: Space::new(),
            bytes: Bytes::new(),
            blocks: Blocks::default(),
            loans: Loans::new(),
            pointers: Pool::new(),
            apart: Vec::new(),
            free_apart: Vec::new(),
            in_use: 0,
            peak: 0,
            allocated: 0,
            work: 0,
            ended_limit: MAXIMUM_ENDED,
        }
    }

    /// Prepara los tipos de un programa que usa la memoria.
    pub fn load(&mut self, program: &Program) {
        self.types = Types::load(program);
        self.files.clone_from(&program.files);
    }

    /// El número de un campo, por su nombre.
    pub fn member_named(&mut self, name: &str) -> MemberId {
        self.types.member_named(name)
    }

    // ---- Dónde está un puntero

    /// Un puntero con todo lo que recuerda. Nada, si el valor es otra cosa.
    #[inline]
    pub fn view(&self, value: Value) -> Option<Pointer> {
        match value {
            Value::Pointer(plain) => Some(plain.into()),
            Value::Tracked(pointer) => Some(*self.pointers.get(pointer.0)),
            _ => None,
        }
    }

    /// Cómo se reservó el bloque de un puntero.
    fn origin_of(&self, pointer: &Pointer) -> &Origin {
        self.blocks.origin_of(pointer.block)
    }

    /// El tipo de aquello a lo que apunta: el de los elementos de su bloque o, si apunta a un campo, el del campo.
    fn kind_of(&self, pointer: &Pointer) -> &ElementType {
        let whole = self.types.get(self.origin_of(pointer).kind);

        match pointer.field() {
            Some(field) => {
                let kind = whole.parts[usize::from(field.part)].kind;

                // Los tipos de la biblioteca van en el orden del catálogo.
                #[allow(clippy::cast_possible_truncation, reason = "son once")]
                self.types.get(kind as u16)
            }
            None => whole,
        }
    }

    fn part_name(&self, pointer: &Pointer, field: Field) -> &str {
        let whole = self.types.get(self.origin_of(pointer).kind);

        self.types.member(whole.parts[usize::from(field.part)].name)
    }

    /// En qué dirección está. Uno que salió de su bloque hacia atrás puede quedar antes de la primera.
    pub fn address_of(&self, pointer: &Pointer) -> i64 {
        let start = pointer.field().map_or_else(
            || self.blocks.get(pointer.block).address,
            |field| field.address,
        );

        pointer
            .index
            .saturating_mul(i64::from(self.kind_of(pointer).size))
            .saturating_add(i64::from(start))
    }

    /// Cuántos elementos tiene aquello en lo que se mueve.
    fn length_of(&self, pointer: &Pointer) -> i64 {
        if Self::is_field(pointer) {
            1
        } else {
            i64::from(self.blocks.get(pointer.block).count)
        }
    }

    /// Si su bloque tiene dueño.
    fn is_owned(&self, pointer: &Pointer) -> bool {
        self.origin_of(pointer).is_owned
    }

    // ---- Si sirve

    /// Si un dueño compartido, que se leyó de la memoria, sigue guardado ahí o salió con `Transferir`.
    fn is_stored(&self, pointer: &Pointer, address: u32) -> bool {
        let pointers::Holder::Block(holder) = pointer.holder else {
            return false;
        };
        let record = self.blocks.get(holder);
        let is_inside = record.is_alive()
            && address >= record.address
            && address - record.address < self.blocks.size_of(holder);

        is_inside
            && match self.bytes.link(address) {
                Link::Shared(plain) => plain.block == pointer.block,
                Link::Taken(block) => block == pointer.block && self.blocks.is_alive(pointer.block),
                _ => false,
            }
    }

    /// Cómo dejó de ser dueño, aunque su bloque siga.
    fn left_ending(&self, pointer: &Pointer) -> Option<Ending> {
        match pointer.detail {
            Detail::Left(ending) => Some(ending),
            // Ocupa ya su sitio otro valor.
            Detail::Stored(address) if !self.is_stored(pointer, address) => Some(Ending {
                cause: Cause::Left,
                line: None,
            }),
            _ => None,
        }
    }

    /// Por qué ya no sirve un puntero. Nada, si sirve. Que terminara su préstamo es otra cosa.
    pub fn ending_of(&self, pointer: &Pointer) -> Option<Ending> {
        self.left_ending(pointer)
            .or_else(|| self.blocks.ending(pointer.block))
    }

    /// Un puntero que tiene la propiedad de su bloque.
    pub fn is_owner(&self, pointer: &Pointer) -> bool {
        pointer.loan.is_none()
            && !pointer.is_weak
            && !Self::is_field(pointer)
            && self.is_owned(pointer)
    }

    /// Un préstamo, o lo que se alcanza con él.
    #[allow(clippy::unused_self, reason = "se pregunta como lo demás")]
    pub const fn is_borrowed(&self, pointer: &Pointer) -> bool {
        pointer.loan.is_some()
    }

    fn is_shared(&self, pointer: &Pointer) -> bool {
        self.origin_of(pointer).is_shared
    }

    // ---- Punteros como valores

    /// Un puntero como valor. Va al almacén si recuerda algo más que su bloque y su elemento, o si es de los que dejan
    /// de ser dueños por su cuenta.
    pub fn pointer_value(&mut self, pointer: Pointer) -> Value {
        let is_plain = matches!(pointer.detail, Detail::Inside)
            && pointer.loan.is_none()
            && !pointer.is_weak
            && !self.is_shared(&pointer);

        if is_plain
            && let Ok(index) = u32::try_from(pointer.index)
            && let Some(plain) = Plain::new(pointer.block, index)
        {
            return Value::Pointer(plain);
        }
        Value::Tracked(self.track(pointer))
    }

    /// Guarda un puntero en el almacén: desde ahora se distingue de cualquier otro igual.
    fn track(&mut self, pointer: Pointer) -> PointerRef {
        let own = PointerRef(self.pointers.add(pointer));

        self.pointers.get_mut(own.0).own = Some(own);
        self.allocated += size_of::<Pointer>() + SLOT_SIZE;
        own
    }

    /// Lo que recuerda un puntero del almacén cambia.
    fn update(&mut self, pointer: &Pointer, change: impl FnOnce(&mut Pointer)) {
        if let Some(own) = pointer.own {
            change(self.pointers.get_mut(own.0));
        }
    }

    // ---- Limpieza del almacén

    /// Si conviene limpiar ya, aunque se haya pedido poca memoria.
    pub fn is_crowded(&self) -> bool {
        self.blocks.ended_count() >= self.ended_limit
    }

    pub fn start_collection(&mut self) -> Vec<Value> {
        self.pointers.clear_marks();
        self.loans.clear_marks();

        for pointer in self.apart.iter().flatten() {
            self.blocks.see(pointer.block);
        }

        // Un préstamo activo se conserva aunque un error dejara a medias a quien lo guardaba.
        self.loans
            .roots()
            .into_iter()
            .flat_map(|loan| self.mark_loan(loan))
            .collect()
    }

    /// Marca un puntero como usado. Dice si hay que mirar lo que recuerda.
    pub fn mark(&mut self, value: Value) -> bool {
        match value {
            Value::Pointer(plain) => {
                self.blocks.see(plain.block);
                false
            }
            Value::Tracked(pointer) => self.pointers.mark(pointer.0),
            _ => false,
        }
    }

    /// Marca lo que recuerda un puntero. Devuelve los otros punteros a los que lleva.
    pub fn mark_contents(&mut self, pointer: PointerRef) -> Vec<Value> {
        let Pointer {
            block,
            loan,
            holder,
            ..
        } = *self.pointers.get(pointer.0);

        self.blocks.see(block);
        if let pointers::Holder::Block(holder) = holder {
            self.blocks.see(holder);
        }
        loan.map_or_else(Vec::new, |loan| self.mark_loan(loan))
    }

    fn mark_loan(&mut self, loan: loans::LoanRef) -> Vec<Value> {
        self.loans
            .mark(loan)
            .into_iter()
            .filter_map(|loan| {
                self.blocks.see(loan.block);
                loan.pointer.map(Value::Tracked)
            })
            .collect()
    }

    /// Quita lo que no se marcó. Devuelve cuánto ocupa lo que queda.
    pub fn finish_collection(&mut self) -> usize {
        self.blocks.reclaim();
        self.allocated = 0;
        self.ended_limit = MAXIMUM_ENDED.max(self.blocks.ended_count() * 2);
        self.pointers.sweep(|_| size_of::<Pointer>()) + self.loans.sweep()
    }

    // ---- Medidas

    pub const fn in_use(&self) -> u32 {
        self.in_use
    }

    pub const fn peak(&self) -> u32 {
        self.peak
    }

    /// Los bytes que se pidieron para un bloque.
    pub fn size_of(&self, pointer: &Pointer, name: &str) -> Checked<u32> {
        self.require_block(pointer, name)?;
        Ok(self.blocks.size_of(pointer.block))
    }

    /// En qué byte de una estructura empieza un campo.
    pub fn field_offset(&self, structure: u16, field: MemberId) -> Option<u32> {
        self.types
            .get(structure)
            .field(field)
            .map(|part| part.offset)
    }

    /// Lo que ocupa un tipo y de qué número es múltiplo su dirección.
    pub fn measure_type(&self, kind: u16) -> (u32, u32) {
        let kind = self.types.get(kind);

        (kind.size, kind.alignment)
    }
}
