//! La memoria como la enseña el depurador: qué bloques hay y qué contiene cada uno. Sólo mira: no comprueba préstamos ni cambia
//! nada.

use std::collections::HashMap;

use bytecode::Program;
use catalogo::grouped_text;

use super::access::Item;
use super::pointers::Pointer;
use crate::following::{ShownContent, ShownMemory, ShownVariable, unnamed};
use crate::heap::Heap;
use crate::show::value_text;
use crate::value::BlockRef;

/// Los elementos de un bloque, y los bloques de la lista, que se enseñan.
const MAXIMUM_CHILDREN: usize = 100;

/// Todo lo que se enseña en una parada.
const MAXIMUM_ITEMS: usize = 2000;

/// Los sitios a los que lleva algo de lo que se enseña en una parada.
#[derive(Default)]
pub(crate) struct MemoryView {
    targets: Vec<Pointer>,
    known: HashMap<(BlockRef, u32, i64), usize>,
}

/// «1 byte», «1 024 bytes»
fn count_bytes(bytes: u32) -> String {
    if bytes == 1 {
        "1 byte".to_owned()
    } else {
        format!("{} bytes", grouped_text(f64::from(bytes)))
    }
}

/// Lo que no cabe.
fn more(text: String) -> ShownVariable {
    unnamed("información", text).named("…")
}

impl MemoryView {
    /// Un puntero de una variable, o de lo que ya se enseña.
    pub fn describe(&mut self, heap: &Heap, pointer: &Pointer) -> ShownVariable {
        let memory = &heap.memory;
        let is_inside = memory.describe_end(pointer).is_none()
            && (0..memory.length_of(pointer)).contains(&pointer.index);

        ShownVariable {
            target: is_inside.then(|| self.target_of(pointer)),
            ..unnamed("puntero", memory.describe_pointer(pointer))
        }
    }

    /// Cuál es, entre los sitios que se enseñan, aquél al que apunta un puntero.
    fn target_of(&mut self, pointer: &Pointer) -> usize {
        // Un campo y la estructura que empieza con él son sitios distintos.
        let field = pointer.field().map_or(0, |field| field.address * 2 + 1);

        *self
            .known
            .entry((pointer.block, field, pointer.index))
            .or_insert_with(|| {
                self.targets.push(*pointer);
                self.targets.len() - 1
            })
    }

    /// Todo lo que hay en la memoria, cuando ya se conocen los punteros de las variables.
    pub fn finish(mut self, heap: &mut Heap, program: &Program) -> ShownMemory {
        let mut variables = vec![
            unnamed("información", count_bytes(heap.memory.in_use())).named("En uso"),
            unnamed("información", count_bytes(heap.memory.peak())).named("Máximo"),
        ];
        let mut contents = Vec::new();
        let mut available = MAXIMUM_ITEMS;

        variables.extend(self.list_blocks(heap));
        // La lista crece mientras se recorre: lo que contiene un bloque también se puede abrir.
        while let Some(&target) = self.targets.get(contents.len())
            && available > 0
        {
            let content = self.list_content(heap, program, &target);
            let count: usize = content
                .items
                .iter()
                .map(|item| 1 + item.children.len())
                .sum();

            available = available.saturating_sub(count);
            contents.push(content);
        }

        ShownMemory {
            variables,
            contents,
        }
    }

    /// Los bloques, en el orden en que se reservaron. Si son muchos, los últimos.
    fn list_blocks(&mut self, heap: &Heap) -> Vec<ShownVariable> {
        let memory = &heap.memory;
        let mut blocks: Vec<_> = memory
            .blocks
            .iter()
            .map(|(block, record)| (record.serial, block))
            .collect();
        let hidden = blocks.len().saturating_sub(MAXIMUM_CHILDREN);

        blocks.sort_unstable_by_key(|&(serial, _)| serial);

        let shown: Vec<_> = blocks[hidden..]
            .iter()
            .map(|&(_, block)| {
                let pointer = Pointer::inside(block, 0);

                ShownVariable {
                    target: Some(self.target_of(&pointer)),
                    ..unnamed("bloque", memory.describe_block(&pointer))
                }
                .named(memory.address_text(&pointer))
            })
            .collect();

        (hidden > 0)
            .then(|| more(format!("{hidden} bloques anteriores")))
            .into_iter()
            .chain(shown)
            .collect()
    }

    /// Lo que se escribiría como `p[0]`, `p[1]`…, o `p.campo` si es una sola estructura.
    fn list_content(
        &mut self,
        heap: &mut Heap,
        program: &Program,
        target: &Pointer,
    ) -> ShownContent {
        let kind = heap.memory.kind_of(target);
        let is_structure = kind.simple.is_none();
        let name = kind.name.clone();
        let count = heap.memory.length_of(target);
        let rest = usize::try_from(count - target.index).unwrap_or(0);

        if is_structure && count == 1 {
            return ShownContent {
                is_indexed: false,
                items: self.list_parts(heap, program, target),
            };
        }

        let mut items = Vec::new();

        for step in 0..rest.min(MAXIMUM_CHILDREN) {
            #[allow(clippy::cast_possible_wrap, reason = "son menos de cien")]
            let element = Pointer {
                index: target.index + step as i64,
                ..*target
            };
            let mut parts = self.list_parts(heap, program, &element);
            let item = if is_structure {
                ShownVariable {
                    children: parts,
                    ..unnamed("estructura", name.clone())
                }
            } else {
                parts.pop().unwrap_or_default()
            };

            items.push(item.named(step.to_string()));
        }
        if rest > MAXIMUM_CHILDREN {
            items.push(more(format!("{} elementos más", rest - MAXIMUM_CHILDREN)));
        }
        ShownContent {
            is_indexed: true,
            items,
        }
    }

    /// Los campos de un elemento o, si es de un tipo simple, él mismo.
    fn list_parts(
        &mut self,
        heap: &mut Heap,
        program: &Program,
        element: &Pointer,
    ) -> Vec<ShownVariable> {
        let start = u32::try_from(heap.memory.address_of(element)).expect("está en la memoria");
        let kind = heap.memory.kind_of(element);
        let is_structure = kind.simple.is_none();
        let parts = kind.parts.clone();
        // Los préstamos no cambian lo que se ve.
        let element = element.with_loan(None);

        parts
            .into_iter()
            .map(|part| {
                let item = heap
                    .memory
                    .load_item(&element, part.kind, start + part.offset);
                let shown = match item {
                    Some(Item::Pointer(pointer)) => self.describe(heap, &pointer),
                    Some(item) => {
                        let value = heap.item_value(item);

                        unnamed(part.kind.name(), value_text(heap, program, value))
                    }
                    None => unnamed(part.kind.name(), "sin valor"),
                };

                if is_structure {
                    shown.named(heap.memory.types.member(part.name))
                } else {
                    shown
                }
            })
            .collect()
    }
}
