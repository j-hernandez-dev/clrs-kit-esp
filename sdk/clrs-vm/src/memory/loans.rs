//! Los préstamos de los bloques con propiedad: cuáles siguen activos y qué impiden.
//!
//! Prestar un bloque presta también lo que posee. Puede haber muchos préstamos de lectura o uno solo de escritura. El de
//! escritura se puede prestar a su vez: mientras tanto espera, igual que el dueño.
//!
//! Un método en marcha usa el bloque con el permiso de quien lo llamó, y sin quitárselo a nadie: sólo impide que el bloque
//! termine o cambie de dueño antes que él.

use std::collections::HashSet;

use bytecode::Line;

use super::blocks::{Blocks, UsageRef};
use crate::pool::{Pool, SLOT_SIZE};
use crate::value::{BlockRef, PointerRef};

/// Un préstamo del almacén.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct LoanRef(pub u32);

#[derive(Debug, Clone, Copy)]
pub(crate) struct Loan {
    /// Lo que está prestado.
    pub block: BlockRef,
    usage: UsageRef,
    pub is_mutable: bool,
    /// Si es el uso de un método, que dura lo que él.
    pub is_method: bool,
    /// El préstamo del que salió, si no lo dio el dueño.
    parent: Option<LoanRef>,
    pub line: Option<Line>,
    pub end: End,
    /// El puntero que lo guarda. Lo que se alcanza con él, como `p.siguiente`, tiene el mismo préstamo y otro puntero.
    pub pointer: Option<PointerRef>,
    previous: Option<LoanRef>,
    next: Option<LoanRef>,
}

/// Si un préstamo terminó, y dónde.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum End {
    Active,
    At(Option<Line>),
}

/// Los préstamos por el orden en que empezaron.
#[derive(Debug, Default)]
struct LoanList {
    first: Option<LoanRef>,
    last: Option<LoanRef>,
}

/// Qué se quiere empezar a usar.
pub(super) struct Start {
    pub block: BlockRef,
    pub loan: Option<LoanRef>,
    pub line: Option<Line>,
}

pub(super) struct Loans {
    pool: Pool<Loan>,
    /// Los que no han terminado.
    active: LoanList,
    /// Los usos de los métodos en marcha.
    methods: LoanList,
    /// Cuántos de los activos son de escritura.
    mutables: usize,
}

/// Lo que ocupa uno, para la limpieza del almacén.
pub(super) const LOAN_SIZE: usize = size_of::<Loan>() + SLOT_SIZE;

impl Loan {
    pub fn is_ended(&self) -> bool {
        self.end != End::Active
    }
}

impl Loans {
    pub const fn new() -> Self {
        Self {
            pool: Pool::new(),
            active: LoanList {
                first: None,
                last: None,
            },
            methods: LoanList {
                first: None,
                last: None,
            },
            mutables: 0,
        }
    }

    #[inline]
    pub fn get(&self, loan: LoanRef) -> &Loan {
        self.pool.get(loan.0)
    }

    pub fn get_mut(&mut self, loan: LoanRef) -> &mut Loan {
        self.pool.get_mut(loan.0)
    }

    /// Si no hay nada prestado ni ningún método en marcha.
    #[inline]
    pub const fn are_none(&self) -> bool {
        self.active.first.is_none() && self.methods.first.is_none()
    }

    pub const fn are_none_active(&self) -> bool {
        self.active.first.is_none()
    }

    /// Si con un préstamo se puede usar un bloque, sin nada más que mirar. Falso no quiere decir que no se pueda.
    pub fn allows(&self, blocks: &Blocks, id: LoanRef, block: BlockRef, is_write: bool) -> bool {
        let loan = self.get(id);

        if loan.is_ended() || (is_write && !loan.is_mutable) {
            return false;
        }
        // Es el de un método, y quien lo llamó era el dueño.
        if self.are_none_active() {
            return true;
        }
        if loan.is_method {
            return false;
        }
        match blocks.usage_of(block) {
            None => !is_write,
            Some((_, usage)) if is_write => {
                loan.block == block && usage.readers == 0 && usage.writer == Some(id)
            }
            Some((_, usage)) => usage.writer.is_none_or(|writer| writer == id),
        }
    }

    // ---- Las listas

    fn list(&mut self, is_method: bool) -> &mut LoanList {
        if is_method {
            &mut self.methods
        } else {
            &mut self.active
        }
    }

    fn append(&mut self, loan: LoanRef) {
        let is_method = self.get(loan).is_method;
        let last = self.list(is_method).last.replace(loan);

        self.get_mut(loan).previous = last;
        match last {
            Some(last) => self.get_mut(last).next = Some(loan),
            None => self.list(is_method).first = Some(loan),
        }
    }

    fn unlink(&mut self, loan: LoanRef) {
        let Loan {
            previous,
            next,
            is_method,
            ..
        } = *self.get(loan);

        match previous {
            Some(previous) => self.get_mut(previous).next = next,
            None => self.list(is_method).first = next,
        }
        match next {
            Some(next) => self.get_mut(next).previous = previous,
            None => self.list(is_method).last = previous,
        }

        let loan = self.get_mut(loan);

        loan.previous = None;
        loan.next = None;
    }

    fn iter(&self, list: &LoanList) -> impl Iterator<Item = (LoanRef, &Loan)> {
        std::iter::successors(list.first, |&loan| self.get(loan).next)
            .map(|loan| (loan, self.get(loan)))
    }

    /// Los préstamos activos y los métodos en marcha.
    pub fn running(&self) -> impl Iterator<Item = LoanRef> {
        self.active().chain(self.methods()).map(|(loan, _)| loan)
    }

    fn active(&self) -> impl Iterator<Item = (LoanRef, &Loan)> {
        self.iter(&self.active)
    }

    fn methods(&self) -> impl Iterator<Item = (LoanRef, &Loan)> {
        self.iter(&self.methods)
    }

    // ---- De dónde sale cada uno

    /// El préstamo del que salió uno, si sigue activo; si no, el anterior que lo esté.
    fn parent(&self, loan: LoanRef) -> Option<LoanRef> {
        let mut parent = self.get(loan).parent;

        while let Some(known) = parent
            && self.get(known).is_ended()
        {
            parent = self.get(known).parent;
        }
        parent
    }

    /// Con qué préstamo llega quien llamó a un método. Nada, si es el dueño.
    pub fn caller(&self, loan: Option<LoanRef>) -> Option<LoanRef> {
        loan.and_then(|loan| {
            if self.get(loan).is_method {
                self.parent(loan)
            } else {
                Some(loan)
            }
        })
    }

    /// Un préstamo y todos de los que salió.
    fn origins(&self, loan: Option<LoanRef>) -> impl Iterator<Item = LoanRef> {
        std::iter::successors(loan, |&loan| self.parent(loan))
    }

    // ---- Qué impide cada uno

    /// Si lo prestado está dentro de un bloque, a cualquier profundidad. Tras un error puede quedar activo el de un bloque
    /// que ya terminó.
    fn is_inside(blocks: &Blocks, loan: &Loan, container: BlockRef) -> bool {
        blocks.is_alive(loan.block)
            && std::iter::successors(blocks.outer(loan.block), |&outer| blocks.outer(outer))
                .any(|outer| outer == container)
    }

    /// Si un bloque es compartido o está dentro de uno. Los compartidos no están dentro de ninguno: cada uno lleva la
    /// cuenta de sus propios préstamos.
    fn is_within_shared(blocks: &Blocks, loan: &Loan) -> bool {
        blocks.is_alive(loan.block)
            && std::iter::successors(Some(loan.block), |&outer| blocks.outer(outer))
                .any(|outer| blocks.origin_of(outer).is_shared)
    }

    /// Un préstamo activo de algo que posee un bloque. `origin` es con el que se llega a él.
    fn find_inside(
        &self,
        blocks: &Blocks,
        block: BlockRef,
        origin: Option<LoanRef>,
        only_mutable: bool,
    ) -> Option<LoanRef> {
        if !blocks.get(block).owns()
            || self.are_none_active()
            || (only_mutable && self.mutables == 0)
        {
            return None;
        }

        // Aquellos de los que salió éste son de bloques que lo contienen: con mucha recursión son casi todos.
        let outside: HashSet<_> = self.origins(origin).collect();

        self.active()
            .find(|(id, loan)| {
                !outside.contains(id)
                    && (loan.is_mutable || !only_mutable)
                    && Self::is_inside(blocks, loan, block)
            })
            .map(|(id, _)| id)
    }

    fn find_reader(&self, usage: UsageRef) -> Option<LoanRef> {
        self.active()
            .find(|(_, loan)| !loan.is_mutable && loan.usage == usage)
            .map(|(id, _)| id)
    }

    /// Un préstamo de ese bloque, o un método suyo en marcha.
    pub fn find_direct(&self, blocks: &Blocks, block: BlockRef) -> Option<LoanRef> {
        let (id, usage) = blocks.usage_of(block)?;

        if usage.writer.is_some() {
            usage.writer
        } else if usage.readers > 0 {
            self.find_reader(id)
        } else {
            self.methods()
                .find(|(_, loan)| loan.usage == id)
                .map(|(id, _)| id)
        }
    }

    /// Un préstamo de un bloque o de algo que posee: mientras dure, no puede terminar ni cambiar de dueño.
    pub fn find(&self, blocks: &Blocks, block: BlockRef) -> Option<LoanRef> {
        if self.are_none() {
            return None;
        }
        self.find_direct(blocks, block)
            .or_else(|| {
                blocks
                    .get(block)
                    .owns()
                    .then(|| {
                        self.methods()
                            .find(|(_, loan)| Self::is_inside(blocks, loan, block))
                    })
                    .flatten()
                    .map(|(id, _)| id)
            })
            .or_else(|| self.find_inside(blocks, block, None, false))
    }

    /// Si hay algo prestado, o en uso por un método, de un bloque compartido o de lo que contiene.
    pub fn has_shared(&self, blocks: &Blocks) -> bool {
        self.active()
            .chain(self.methods())
            .any(|(_, loan)| Self::is_within_shared(blocks, loan))
    }

    /// Lo que impide cambiar un bloque. También cuentan los préstamos de los bloques que lo contienen.
    pub fn find_blocker(
        &self,
        blocks: &Blocks,
        block: BlockRef,
        loan: Option<LoanRef>,
    ) -> Option<LoanRef> {
        if self.are_none_active() {
            return None;
        }

        let last = loan.map(|loan| self.get(loan).block);
        let mut next = Some(block);

        while let Some(outer) = next {
            if let Some((id, usage)) = blocks.usage_of(outer) {
                if usage.readers > 0 {
                    return self.find_reader(id);
                }
                if usage.writer.is_some() && usage.writer != loan {
                    return usage.writer;
                }
            }
            next = blocks.outer(outer).filter(|_| Some(outer) != last);
        }
        None
    }

    /// El préstamo de escritura que impide leer un bloque.
    pub fn find_writer(
        &self,
        blocks: &Blocks,
        block: BlockRef,
        loan: Option<LoanRef>,
    ) -> Option<LoanRef> {
        let writer = blocks.usage_of(block)?.1.writer?;

        self.origins(loan)
            .all(|item| item != writer)
            .then_some(writer)
    }

    /// Lo que impide prestar un bloque por algo que posee.
    pub fn find_part(
        &self,
        blocks: &Blocks,
        block: BlockRef,
        loan: Option<LoanRef>,
        is_mutable: bool,
    ) -> Option<LoanRef> {
        self.find_inside(blocks, block, loan, !is_mutable)
    }

    // ---- Empezar y terminar

    fn add(
        &mut self,
        blocks: &mut Blocks,
        start: &Start,
        is_mutable: bool,
        is_method: bool,
    ) -> LoanRef {
        // Los que ya terminaron no hacen falta, y recorrer una lista prestando cada nodo los iría encadenando todos.
        if let Some(loan) = start.loan {
            self.get_mut(loan).parent = self.parent(loan);
        }

        let loan = LoanRef(self.pool.add(Loan {
            block: start.block,
            usage: blocks.use_block(start.block),
            is_mutable,
            is_method,
            parent: start.loan,
            line: start.line,
            end: End::Active,
            pointer: None,
            previous: None,
            next: None,
        }));

        self.append(loan);
        loan
    }

    /// Empieza un préstamo, que ya se comprobó. Todavía no sabe qué puntero lo guarda.
    pub fn begin(&mut self, blocks: &mut Blocks, start: &Start, is_mutable: bool) -> LoanRef {
        let loan = self.add(blocks, start, is_mutable, false);
        let usage = blocks.usage_mut(self.get(loan).usage);

        if is_mutable {
            usage.writer = Some(loan);
            self.mutables += 1;
        } else {
            usage.readers += 1;
        }
        loan
    }

    /// Empieza un método del bloque, con el permiso de quien lo llama. Su `parent` nunca es otro método: así una recursión
    /// larga no alarga cada acceso.
    pub fn begin_method(&mut self, blocks: &mut Blocks, start: Start) -> LoanRef {
        let is_mutable = start.loan.is_none_or(|loan| self.get(loan).is_mutable);
        let start = Start {
            loan: self.caller(start.loan),
            ..start
        };
        let loan = self.add(blocks, &start, is_mutable, true);

        blocks.usage_mut(self.get(loan).usage).methods += 1;
        loan
    }

    pub fn end(&mut self, blocks: &mut Blocks, id: LoanRef, line: Option<Line>) {
        self.get_mut(id).end = End::At(line);
        self.unlink(id);

        let loan = *self.get(id);

        if loan.is_method {
            blocks.usage_mut(loan.usage).methods -= 1;
        } else if loan.is_mutable {
            self.mutables -= 1;
            // Vuelve a escribir quien lo había prestado, si sigue activo.
            if blocks.usage_mut(loan.usage).writer == Some(id) {
                blocks.usage_mut(loan.usage).writer = self
                    .parent(id)
                    .filter(|&parent| self.get(parent).usage == loan.usage);
            }
        } else {
            blocks.usage_mut(loan.usage).readers -= 1;
        }
        blocks.check_usage(loan.block, loan.usage);
    }

    // ---- Limpieza del almacén

    pub fn clear_marks(&mut self) {
        self.pool.clear_marks();
    }

    /// Los que hay que conservar aunque no los guarde ninguna variable.
    pub fn roots(&self) -> Vec<LoanRef> {
        self.active()
            .chain(self.methods())
            .map(|(id, _)| id)
            .collect()
    }

    /// Marca un préstamo y todos de los que salió. Devuelve los que no estaban marcados.
    pub fn mark(&mut self, loan: LoanRef) -> Vec<Loan> {
        let mut marked = Vec::new();
        let mut next = Some(loan);

        while let Some(loan) = next
            && self.pool.mark(loan.0)
        {
            let known = *self.get(loan);

            marked.push(known);
            next = known.parent;
        }
        marked
    }

    pub fn sweep(&mut self) -> usize {
        self.pool.sweep(|_| size_of::<Loan>())
    }
}
