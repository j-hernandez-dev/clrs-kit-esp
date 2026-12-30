//! Los tipos de los elementos de un bloque: los de la biblioteca y las estructuras del programa.

use std::rc::Rc;

use bytecode::{MemberId, Program};
use catalogo::memory::{Layout, Type};

use super::names::list_names;

/// Un tipo, con todo lo que hace falta para usar sus elementos.
#[derive(Debug)]
pub(crate) struct ElementType {
    pub name: String,
    pub size: u32,
    pub alignment: u32,
    /// Cuál es, si no es una estructura.
    pub simple: Option<Type>,
    /// Lo que guarda un elemento: sus campos o, en un tipo simple, él mismo.
    pub parts: Vec<Part>,
    /// En qué bytes de un elemento hay un puntero.
    pointers: Rc<[u32]>,
    /// Qué parte es cada campo, por el número de su nombre. Cero, si no lo tiene; si no, su posición más uno.
    positions: Vec<u16>,
    /// Sus métodos, en el orden en que se declaran: el nombre y la función.
    methods: Vec<(MemberId, u32)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Part {
    /// El nombre del campo. No sirve si el tipo es simple.
    pub name: MemberId,
    pub kind: Type,
    pub offset: u32,
}

#[derive(Debug, Default)]
pub(crate) struct Types {
    kinds: Vec<ElementType>,
    /// Los nombres de los campos y de los métodos.
    members: Vec<String>,
}

impl ElementType {
    /// Un campo, por su nombre.
    #[inline]
    pub fn field(&self, name: MemberId) -> Option<&Part> {
        let position = *self.positions.get(usize::from(name.0))?;

        self.parts.get(usize::from(position).checked_sub(1)?)
    }

    /// Qué función es un método.
    #[inline]
    pub fn method(&self, name: MemberId) -> Option<u32> {
        self.methods
            .iter()
            .find(|(known, _)| *known == name)
            .map(|(_, function)| *function)
    }

    pub fn has_pointers(&self) -> bool {
        !self.pointers.is_empty()
    }

    pub fn pointer_offsets(&self) -> Rc<[u32]> {
        Rc::clone(&self.pointers)
    }

    /// Lo que mide su parte más pequeña.
    pub fn unit(&self) -> u32 {
        self.parts
            .iter()
            .map(|part| part.kind.size())
            .min()
            .unwrap_or(1)
    }
}

/// Cuáles de unas partes son punteros.
fn pointers_in(parts: &[Part]) -> Rc<[u32]> {
    parts
        .iter()
        .filter(|part| part.kind == Type::Pointer)
        .map(|part| part.offset)
        .collect()
}

impl Types {
    pub fn load(program: &Program) -> Self {
        let text = |id: bytecode::TextId| program.texts[id.0 as usize].clone();
        let simple = Type::ALL.into_iter().map(|kind| {
            let parts = vec![Part {
                name: MemberId(0),
                kind,
                offset: 0,
            }];

            ElementType {
                name: kind.name().to_owned(),
                size: kind.size(),
                alignment: kind.size(),
                simple: Some(kind),
                pointers: pointers_in(&parts),
                parts,
                positions: Vec::new(),
                methods: Vec::new(),
            }
        });
        let structures = program.structures.iter().map(|structure| {
            let kinds = || {
                structure
                    .fields
                    .iter()
                    .map(|(_, kind)| Type::ALL[usize::from(kind.0)])
            };
            let layout = Layout::of(kinds());
            let mut positions = vec![0; program.members.len()];

            for (position, (name, _)) in (1..).zip(&structure.fields) {
                positions[usize::from(name.0)] = position;
            }

            let parts: Vec<_> = structure
                .fields
                .iter()
                .zip(kinds())
                .zip(&layout.offsets)
                .map(|((&(name, _), kind), &offset)| Part { name, kind, offset })
                .collect();

            ElementType {
                name: text(structure.name),
                size: layout.size,
                alignment: layout.alignment,
                simple: None,
                pointers: pointers_in(&parts),
                parts,
                positions,
                methods: structure
                    .methods
                    .iter()
                    .map(|&(name, function)| (name, function.0))
                    .collect(),
            }
        });

        Self {
            kinds: simple.chain(structures).collect(),
            members: program.members.iter().map(|&name| text(name)).collect(),
        }
    }

    #[inline]
    pub fn get(&self, kind: u16) -> &ElementType {
        &self.kinds[usize::from(kind)]
    }

    /// El nombre de un campo o de un método.
    pub fn member(&self, name: MemberId) -> &str {
        &self.members[usize::from(name.0)]
    }

    /// El número de un nombre. Si el programa no lo usa, uno nuevo que no tiene ninguna estructura.
    pub fn member_named(&mut self, name: &str) -> MemberId {
        let known = self.members.iter().position(|member| member == name);
        let index = known.unwrap_or_else(|| {
            self.members.push(name.to_owned());
            self.members.len() - 1
        });

        MemberId(u16::try_from(index).unwrap_or(u16::MAX))
    }

    pub fn list_fields(&self, kind: &ElementType) -> String {
        list_names(kind.parts.iter().map(|part| self.member(part.name)))
    }

    pub fn list_methods(&self, kind: &ElementType) -> String {
        list_names(kind.methods.iter().map(|(name, _)| self.member(*name)))
    }
}
