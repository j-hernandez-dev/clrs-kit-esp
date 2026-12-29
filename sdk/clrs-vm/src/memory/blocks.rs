//! La lista de los bloques: dónde está cada uno, cómo se reservó, quién lo tiene y cómo terminó.
//!
//! Un programa puede tener millones de bloques de pocos bytes. Por eso cada uno es una ficha pequeña en una página, y lo que
//! comparten todos los que se reservan en la misma línea está una sola vez, en su [`Origin`].
//!
//! Una ficha se vuelve a usar cuando su bloque terminó y ya no lleva a ella ningún puntero: ni uno guardado en la memoria,
//! que se cuentan, ni uno de las variables, que busca la limpieza del almacén. Así un puntero que caducó sigue sabiendo de
//! qué bloque era y cómo terminó.

use std::collections::HashMap;

use bytecode::Line;
use catalogo::memory::Type;

use super::loans::LoanRef;
use super::pointers::{Ending, Holder};
use crate::value::BlockRef;

const PAGE_BITS: u32 = 12;
const PAGE: u32 = 1 << PAGE_BITS;

/// Cuántas fichas puede haber: las que caben en un puntero.
const MAXIMUM_BLOCKS: u32 = 1 << 26;

/// No hay más fichas libres en una página.
const NONE: u32 = u32::MAX;

/// La ficha de un bloque.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Record {
    /// Dónde empieza. Si la ficha está libre, cuál es la siguiente libre de su página.
    pub address: u32,
    /// Cuántos elementos tiene.
    pub count: u32,
    pub origin: OriginRef,
    /// En qué orden se reservó. Da la vuelta tras cuatro mil millones.
    pub serial: u32,
    /// Cuántos punteros guardados en la memoria llevan a él.
    pub links: u32,
    /// Quién lo tiene: el número de otro bloque, una variable o nadie. Si es compartido, cuántos dueños tiene.
    holder: u32,
    /// Lo que tiene prestado, si algo. Si terminó, cómo.
    state: u32,
    flags: u8,
}

/// Lo que se sabe de cómo se reservó un bloque. Lo comparten los que se reservan igual y en la misma línea.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Origin {
    /// El número de su tipo.
    pub kind: u16,
    /// Los bytes de cada elemento.
    pub size: u32,
    /// El tipo de sus elementos, si no son estructuras.
    pub simple: Option<Type>,
    /// Si sus elementos tienen algún puntero.
    pub has_pointers: bool,
    /// De qué número es múltiplo su dirección.
    pub alignment: u32,
    pub is_owned: bool,
    pub is_shared: bool,
    pub line: Option<Line>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct OriginRef(u32);

/// Lo que tiene prestado un bloque.
#[derive(Debug, Default, Clone, Copy)]
pub(super) struct Usage {
    /// Cuántos préstamos de lectura.
    pub readers: u32,
    /// El de escritura.
    pub writer: Option<LoanRef>,
    /// Cuántos métodos suyos están en marcha.
    pub methods: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct UsageRef(u32);

struct Page {
    records: Vec<Record>,
    /// Su primera ficha libre.
    free: u32,
    /// Cuántas están ocupadas.
    taken: u32,
}

#[derive(Default)]
pub(super) struct Blocks {
    pages: Vec<Page>,
    /// Las páginas donde quedan fichas. Se usa la última.
    available: Vec<u32>,
    origins: Vec<Origin>,
    origin_numbers: HashMap<Origin, OriginRef>,
    last_origin: Option<OriginRef>,
    endings: Vec<Ending>,
    ending_numbers: HashMap<Ending, u32>,
    last_ending: Option<u32>,
    usages: Vec<Usage>,
    free_usages: Vec<u32>,
    serial: u32,
    /// Los bloques que terminaron y cuya ficha todavía no se puede usar.
    ended: Vec<BlockRef>,
}

impl Record {
    const ALIVE: u8 = 1;
    /// Alguno de sus punteros fue dueño de otro bloque.
    const OWNS: u8 = 2;
    /// Guardó algún puntero que no es NULO.
    const POINTS: u8 = 4;
    /// Tiene algo prestado o en uso por un método.
    const LENT: u8 = 8;
    /// Terminó, y alguna variable todavía apunta a él.
    const SEEN: u8 = 16;

    const NOBODY: u32 = 0;
    const VARIABLE: u32 = u32::MAX;

    #[inline]
    pub const fn is_alive(&self) -> bool {
        self.flags & Self::ALIVE != 0
    }

    /// Si puede tener algo prestado que impida usarlo. Para cambiarlo también cuenta lo prestado de los bloques donde está;
    /// uno compartido no está en ninguno, y aquí lleva cuántos dueños tiene.
    pub const fn may_be_lent(&self, is_write: bool) -> bool {
        self.flags & Self::LENT != 0
            || (is_write && !matches!(self.holder, Self::NOBODY | Self::VARIABLE))
    }

    /// Si no lo guarda nadie. No vale con uno compartido, que aquí lleva cuántos dueños tiene.
    pub const fn has_no_holder(&self) -> bool {
        self.holder == Self::NOBODY
    }

    pub const fn owns(&self) -> bool {
        self.flags & Self::OWNS != 0
    }

    pub const fn points(&self) -> bool {
        self.flags & Self::POINTS != 0
    }
}

impl Blocks {
    // ---- Fichas

    #[inline]
    pub fn get(&self, block: BlockRef) -> &Record {
        &self.pages[(block.0 >> PAGE_BITS) as usize].records[(block.0 & (PAGE - 1)) as usize]
    }

    #[inline]
    fn get_mut(&mut self, block: BlockRef) -> &mut Record {
        &mut self.pages[(block.0 >> PAGE_BITS) as usize].records[(block.0 & (PAGE - 1)) as usize]
    }

    #[inline]
    pub fn origin(&self, origin: OriginRef) -> &Origin {
        &self.origins[origin.0 as usize]
    }

    #[inline]
    pub fn origin_of(&self, block: BlockRef) -> &Origin {
        self.origin(self.get(block).origin)
    }

    #[inline]
    pub fn is_alive(&self, block: BlockRef) -> bool {
        self.get(block).is_alive()
    }

    /// Los bytes que se pidieron.
    pub fn size_of(&self, block: BlockRef) -> u32 {
        let record = self.get(block);

        record.count * self.origin(record.origin).size
    }

    /// Si no queda ninguna ficha para otro bloque.
    pub fn is_full(&self) -> bool {
        self.available.is_empty()
            && u32::try_from(self.pages.len()).is_ok_and(|pages| pages >= MAXIMUM_BLOCKS / PAGE)
    }

    pub fn add(&mut self, origin: OriginRef, address: u32, count: u32) -> BlockRef {
        self.serial = self.serial.wrapping_add(1);

        let holder = u32::from(self.origin(origin).is_shared);
        let record = Record {
            address,
            count,
            origin,
            serial: self.serial,
            links: 0,
            holder,
            state: NONE,
            flags: Record::ALIVE,
        };
        let number = self.available.last().copied().unwrap_or_else(|| {
            let number = u32::try_from(self.pages.len()).expect("hay pocas páginas");

            self.pages.push(Page {
                records: Vec::new(),
                free: NONE,
                taken: 0,
            });
            self.available.push(number);
            number
        });
        let page = &mut self.pages[number as usize];
        let mut at = page.free;

        if at == NONE {
            at = u32::try_from(page.records.len()).expect("caben en una página");
            // La primera ficha no se usa: su número es el de nadie.
            if number == 0 && at == 0 {
                page.records.push(record);
                at = 1;
            }
            if page.records.capacity() == page.records.len() {
                page.records
                    .reserve_exact((page.records.len()).clamp(16, PAGE as usize / 2));
            }
            page.records.push(record);
        } else {
            page.free = page.records[at as usize].address;
            page.records[at as usize] = record;
        }
        page.taken += 1;
        if page.free == NONE && page.records.len() == PAGE as usize {
            self.available.pop();
        }
        BlockRef(number << PAGE_BITS | at)
    }

    /// Un bloque termina. Su ficha recuerda cómo.
    pub fn end(&mut self, block: BlockRef, ending: Ending) {
        let number = self.ending_number(ending);

        // Tras un error puede terminar aunque tuviera algo prestado.
        self.get_mut(block).flags &= !(Record::ALIVE | Record::LENT);
        self.get_mut(block).state = number;
        self.ended.push(block);
    }

    /// Cómo terminó un bloque. Nada, si sigue.
    pub fn ending(&self, block: BlockRef) -> Option<Ending> {
        let record = self.get(block);

        (!record.is_alive()).then(|| self.endings[record.state as usize])
    }

    /// El número de un final. En un ciclo suele ser siempre el mismo.
    fn ending_number(&mut self, ending: Ending) -> u32 {
        if let Some(last) = self.last_ending
            && self.endings[last as usize] == ending
        {
            return last;
        }

        let number = *self.ending_numbers.entry(ending).or_insert_with(|| {
            self.endings.push(ending);
            u32::try_from(self.endings.len() - 1).expect("hay pocos finales")
        });

        self.last_ending = Some(number);
        number
    }

    /// Un puntero más, guardado en la memoria.
    pub fn link(&mut self, block: BlockRef) {
        self.get_mut(block).links += 1;
    }

    /// Uno menos.
    pub fn unlink(&mut self, block: BlockRef) {
        self.get_mut(block).links -= 1;
    }

    /// Los que no han terminado.
    pub fn iter(&self) -> impl Iterator<Item = (BlockRef, &Record)> {
        (0..).zip(&self.pages).flat_map(|(number, page)| {
            (0..)
                .zip(&page.records)
                .map(move |(at, record)| (BlockRef(number << PAGE_BITS | at), record))
                .filter(|(block, record)| block.0 != 0 && record.is_alive())
        })
    }

    // ---- Fichas que se vuelven a usar

    /// Cuántas esperan a que se compruebe que ya no se usan.
    pub fn ended_count(&self) -> usize {
        self.ended.len()
    }

    /// Alguna variable apunta a un bloque. Sólo importa si terminó.
    #[inline]
    pub fn see(&mut self, block: BlockRef) {
        let record = self.get_mut(block);

        if !record.is_alive() {
            record.flags |= Record::SEEN;
        }
    }

    /// Deja libres las fichas de los bloques que terminaron y a los que ya no apunta nada.
    pub fn reclaim(&mut self) {
        for block in std::mem::take(&mut self.ended) {
            let record = self.get_mut(block);

            if record.links > 0 || record.flags & Record::SEEN != 0 {
                record.flags &= !Record::SEEN;
                self.ended.push(block);
            } else {
                self.free(block);
            }
        }
    }

    fn free(&mut self, block: BlockRef) {
        let number = block.0 >> PAGE_BITS;
        let at = block.0 & (PAGE - 1);
        let page = &mut self.pages[number as usize];
        let was_full = page.free == NONE && page.records.len() == PAGE as usize;

        page.records[at as usize].address = page.free;
        page.free = at;
        page.taken -= 1;
        // Una página vacía se le devuelve al sistema.
        if page.taken == 0 {
            page.records = Vec::new();
            page.free = NONE;
        }
        if was_full {
            self.available.push(number);
        }
    }

    // ---- Cómo se reservaron

    /// El número de un origen. En un ciclo suele ser siempre el mismo.
    pub fn origin_number(&mut self, origin: Origin) -> OriginRef {
        if let Some(last) = self.last_origin
            && *self.origin(last) == origin
        {
            return last;
        }

        let next = OriginRef(u32::try_from(self.origins.len()).expect("hay pocos orígenes"));
        let number = *self.origin_numbers.entry(origin).or_insert_with(|| {
            self.origins.push(origin);
            next
        });

        self.last_origin = Some(number);
        number
    }

    // ---- Quién los tiene

    pub fn holder(&self, block: BlockRef) -> Holder {
        match self.get(block).holder {
            Record::NOBODY => Holder::Nobody,
            Record::VARIABLE => Holder::Variable,
            other => Holder::Block(BlockRef(other)),
        }
    }

    pub fn set_holder(&mut self, block: BlockRef, holder: Holder) {
        self.get_mut(block).holder = match holder {
            Holder::Nobody => Record::NOBODY,
            Holder::Variable => Record::VARIABLE,
            Holder::Block(block) => block.0,
        };
    }

    /// El bloque que contiene a otro. Uno compartido no está dentro de ninguno.
    pub fn outer(&self, block: BlockRef) -> Option<BlockRef> {
        match self.holder(block) {
            Holder::Block(outer) if !self.origin_of(block).is_shared => Some(outer),
            _ => None,
        }
    }

    /// Cuántos dueños tiene uno compartido.
    pub fn owners(&self, block: BlockRef) -> u32 {
        self.get(block).holder
    }

    pub fn add_owner(&mut self, block: BlockRef) {
        self.get_mut(block).holder += 1;
    }

    /// Quita dueños y dice cuántos quedan.
    pub fn remove_owners(&mut self, block: BlockRef, amount: u32) -> u32 {
        let record = self.get_mut(block);

        record.holder -= amount;
        record.holder
    }

    pub fn set_owns(&mut self, block: BlockRef) {
        self.get_mut(block).flags |= Record::OWNS;
    }

    pub fn set_points(&mut self, block: BlockRef) {
        self.get_mut(block).flags |= Record::POINTS;
    }

    // ---- Lo que tienen prestado

    pub fn usage_of(&self, block: BlockRef) -> Option<(UsageRef, &Usage)> {
        let record = self.get(block);

        (record.flags & Record::LENT != 0)
            .then(|| (UsageRef(record.state), &self.usages[record.state as usize]))
    }

    pub fn usage_mut(&mut self, usage: UsageRef) -> &mut Usage {
        &mut self.usages[usage.0 as usize]
    }

    /// Lo prestado de un bloque, que quizá empieza ahora.
    pub fn use_block(&mut self, block: BlockRef) -> UsageRef {
        if let Some((usage, _)) = self.usage_of(block) {
            return usage;
        }

        let number = if let Some(number) = self.free_usages.pop() {
            self.usages[number as usize] = Usage::default();
            number
        } else {
            self.usages.push(Usage::default());
            u32::try_from(self.usages.len() - 1).expect("hay menos que bloques")
        };
        let record = self.get_mut(block);

        record.flags |= Record::LENT;
        record.state = number;
        UsageRef(number)
    }

    /// Si un bloque ya no tiene nada prestado, deja de contarlo. Uno que terminó tras un error ya no lo contaba.
    pub fn check_usage(&mut self, block: BlockRef, usage: UsageRef) {
        let known = &self.usages[usage.0 as usize];

        if known.readers == 0 && known.writer.is_none() && known.methods == 0 {
            if self.usage_of(block).is_some_and(|(own, _)| own == usage) {
                self.get_mut(block).flags &= !Record::LENT;
            }
            self.free_usages.push(usage.0);
        }
    }
}

/// Lo que ocupa una ficha, para la limpieza del almacén.
pub(super) const RECORD_SIZE: usize = size_of::<Record>();

#[cfg(test)]
mod tests {
    use catalogo::memory::Type;

    use super::{Blocks, Origin, PAGE};
    use crate::memory::pointers::{Cause, Ending};

    const ORIGIN: Origin = Origin {
        kind: 2,
        size: 4,
        simple: Some(Type::Integer32),
        has_pointers: false,
        alignment: 16,
        is_owned: false,
        is_shared: false,
        line: None,
    };
    const ENDING: Ending = Ending {
        cause: Cause::Released,
        line: None,
    };

    #[test]
    fn a_record_is_used_again_only_when_nothing_points_to_it() {
        let mut blocks = Blocks::default();
        let origin = blocks.origin_number(ORIGIN);
        let [seen, linked, free] = [1, 2, 3].map(|count| blocks.add(origin, 4096, count));

        for block in [seen, linked, free] {
            assert_ne!(block.0, 0);
            blocks.end(block, ENDING);
        }
        blocks.link(linked);
        blocks.see(seen);
        blocks.reclaim();
        assert_eq!(blocks.ending(seen), Some(ENDING));
        assert_eq!(blocks.add(origin, 0, 1), free);
        assert_ne!(blocks.add(origin, 0, 1), linked);

        // A la siguiente ya no apunta ninguna variable, y tampoco el que estaba guardado.
        blocks.unlink(linked);
        blocks.reclaim();
        assert_eq!(blocks.ended_count(), 0);

        let mut again = [blocks.add(origin, 0, 1), blocks.add(origin, 0, 1)];

        again.sort_by_key(|block| block.0);
        assert_eq!(again, [seen, linked]);
    }

    #[test]
    fn an_empty_page_is_given_back() {
        let mut blocks = Blocks::default();
        let origin = blocks.origin_number(ORIGIN);
        let all: Vec<_> = (0..PAGE * 3).map(|_| blocks.add(origin, 0, 1)).collect();

        assert_eq!(blocks.iter().count(), all.len());
        for &block in &all[..PAGE as usize * 2] {
            blocks.end(block, ENDING);
        }
        blocks.reclaim();
        assert!(blocks.pages[0].records.is_empty() && blocks.pages[1].records.is_empty());
        for _ in 0..PAGE * 2 {
            blocks.add(origin, 0, 1);
        }
        assert_eq!(blocks.pages.len(), 4);
        assert_eq!(blocks.iter().count(), all.len());
    }
}
