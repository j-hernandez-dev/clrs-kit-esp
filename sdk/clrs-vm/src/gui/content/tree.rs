//! `ListaJerarquica`: elementos con ramas que se abren y se pliegan.

use std::collections::{HashMap, HashSet};

use crate::gui::datum::{Admitted, AsDatum, Datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Una `ListaJerarquica`.
#[derive(Debug, Clone, Default)]
pub struct Tree {
    nodes: Vec<Node>,
    by_key: HashMap<String, usize>,
    /// Las ramas abiertas. Una puede estarlo dentro de otra plegada: se verá al abrir la de fuera.
    open: HashSet<usize>,
    selected: Option<usize>,
}

/// Un elemento de una `ListaJerarquica`.
#[derive(Debug, Clone)]
pub struct Node {
    /// Su clave, que no se repite.
    pub key: String,
    /// Lo que dice.
    pub text: String,
    /// La rama donde está. Siempre va antes que él.
    pub parent: Option<usize>,
    /// Lo que tiene dentro.
    pub children: Vec<usize>,
    /// Cuántas ramas lo contienen.
    pub depth: usize,
}

impl Tree {
    /// Todos sus elementos.
    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }

    /// El elegido.
    pub const fn selected(&self) -> Option<usize> {
        self.selected
    }

    /// Si una rama está abierta.
    pub fn is_open(&self, node: usize) -> bool {
        self.open.contains(&node)
    }

    /// Los que se ven, en orden: los que no están dentro de una rama plegada.
    pub fn visible(&self) -> Vec<usize> {
        let mut visible = Vec::new();
        let mut pending: Vec<_> = (0..self.nodes.len())
            .rev()
            .filter(|&node| self.nodes[node].parent.is_none())
            .collect();

        while let Some(node) = pending.pop() {
            visible.push(node);
            if self.is_open(node) {
                pending.extend(self.nodes[node].children.iter().rev());
            }
        }
        visible
    }

    /// Las ramas que contienen a un elemento, de dentro hacia fuera.
    fn ancestors(&self, node: usize) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(self.nodes[node].parent, |&above| self.nodes[above].parent)
    }

    /// El propio elemento o, si no se ve, la rama plegada que lo oculta.
    pub fn shown(&self, node: usize) -> usize {
        self.ancestors(node)
            .filter(|above| !self.is_open(*above))
            .last()
            .unwrap_or(node)
    }

    /// Elige un elemento y abre las ramas que lo contienen.
    pub(in crate::gui) fn select(&mut self, node: Option<usize>) {
        if let Some(node) = node {
            let above: Vec<_> = self.ancestors(node).collect();

            self.open.extend(above);
        }
        self.selected = node;
    }

    /// Abre o pliega una rama. Si oculta lo elegido, pasa a estar elegida ella.
    pub(in crate::gui) fn set_open(&mut self, node: usize, is_open: bool) {
        if self.nodes[node].children.is_empty() {
            return;
        }
        if is_open {
            self.open.insert(node);
        } else {
            self.open.remove(&node);
        }
        self.selected = self.selected.map(|node| self.shown(node));
    }

    fn set_nodes(&mut self, value: &Datum) {
        let open: Vec<_> = self
            .open
            .iter()
            .map(|&node| self.nodes[node].key.clone())
            .collect();
        let selected = self.selected.map(|node| self.nodes[node].key.clone());

        self.nodes.clear();
        self.by_key.clear();
        for (index, node) in value.items().iter().enumerate() {
            let [key, parent, text] = node.items() else {
                continue;
            };
            let key = key.text();
            let parent = parent
                .optional_text()
                .and_then(|parent| self.by_key.get(&parent).copied());

            if let Some(parent) = parent {
                self.nodes[parent].children.push(index);
            }
            self.by_key.insert(key.clone(), index);
            self.nodes.push(Node {
                key,
                text: text.text(),
                parent,
                children: Vec::new(),
                depth: parent.map_or(0, |parent| self.nodes[parent].depth + 1),
            });
        }
        // Sigue abierto y elegido lo que estaba y todavía existe.
        self.open = open
            .iter()
            .filter_map(|key| self.by_key.get(key).copied())
            .filter(|&node| !self.nodes[node].children.is_empty())
            .collect();
        self.select(selected.and_then(|key| self.by_key.get(&key).copied()));
    }

    fn set_all_open(&mut self, value: &Datum) -> Written {
        let mut open = HashSet::new();

        for key in value.items() {
            let node = self.by_key.get(&key.text()).copied();

            match node {
                Some(node) if !self.nodes[node].children.is_empty() && open.insert(node) => {}
                _ => return Err(Problem::InvalidValue),
            }
        }
        self.open = open;
        self.selected = self.selected.map(|node| self.shown(node));
        Ok(())
    }
}

impl Properties for Tree {
    fn read(&self, property: &str) -> Datum {
        let key_of = |node: usize| self.nodes[node].key.datum();

        match property {
            "datos" => Datum::Array(
                self.nodes
                    .iter()
                    .map(|node| {
                        Datum::Array(vec![
                            node.key.datum(),
                            node.parent.map_or(Datum::Null, key_of),
                            node.text.datum(),
                        ])
                    })
                    .collect(),
            ),
            "seleccion" => self.selected.map_or(Datum::Null, key_of),
            _ => Datum::Array(
                (0..self.nodes.len())
                    .filter(|&node| self.is_open(node))
                    .map(key_of)
                    .collect(),
            ),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "datos" => self.set_nodes(value),
            "seleccion" => {
                let node = match value.optional_text() {
                    None => None,
                    Some(key) => Some(
                        self.by_key
                            .get(&key)
                            .copied()
                            .ok_or(Problem::InvalidValue)?,
                    ),
                };

                self.select(node);
            }
            _ => return self.set_all_open(value),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(nodes: &[(&str, Option<&str>)]) -> Tree {
        let mut tree = Tree::default();
        let nodes = nodes
            .iter()
            .map(|(key, parent)| {
                Datum::Array(vec![
                    key.datum(),
                    parent.map_or(Datum::Null, str::datum),
                    key.datum(),
                ])
            })
            .collect();

        tree.write("datos", &Datum::Array(nodes)).unwrap();
        tree
    }

    #[test]
    fn choosing_opens_the_way_and_closing_moves_the_choice() {
        let mut tree = tree(&[
            ("a", None),
            ("a1", Some("a")),
            ("a2", Some("a1")),
            ("b", None),
        ]);

        assert_eq!(tree.visible(), [0, 3]);
        tree.write("seleccion", &"a2".datum()).unwrap();
        assert_eq!(tree.visible(), [0, 1, 2, 3]);
        assert_eq!(
            tree.read("expandidos"),
            vec!["a".to_owned(), "a1".to_owned()].datum()
        );

        // La rama de dentro sigue abierta, aunque no se vea.
        tree.set_open(0, false);
        assert_eq!((tree.selected(), tree.visible()), (Some(0), vec![0, 3]));
        tree.set_open(0, true);
        assert_eq!(tree.visible(), [0, 1, 2, 3]);
    }

    #[test]
    fn only_branches_can_be_open() {
        let mut tree = tree(&[("a", None), ("a1", Some("a"))]);

        for keys in [&["a1"][..], &["z"], &["a", "a"]] {
            let keys: Vec<_> = keys.iter().map(|key| (*key).to_owned()).collect();

            assert_eq!(
                tree.write("expandidos", &keys.datum()),
                Err(Problem::InvalidValue)
            );
        }
    }
}
