//! El lugar de cada componente, sin saber cómo se dibuja.
//!
//! Son las reglas de siempre: una caja pone unos detrás de otros, una cuadrícula alinea columnas y filas, y lo que sobra es de
//! quien pide crecer. Primero se reparten los anchos y después los altos, que pueden depender del ancho: un texto que salta de
//! línea necesita más alto cuanto más estrecho es.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

/// Lo que necesita algo en una dirección.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Size {
    /// Con menos no se puede usar.
    pub minimum: f32,
    /// Con esto se ve entero.
    pub natural: f32,
}

/// Un rectángulo.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Area {
    /// Dónde empieza.
    pub start: [f32; 2],
    /// Lo que mide.
    pub size: [f32; 2],
}

/// Dónde se coloca algo si le sobra espacio.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Place {
    #[default]
    Fill,
    Start,
    Center,
    End,
}

/// Lo que se deja libre a cada lado: al principio y al final de cada dirección.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Insets {
    pub start: [f32; 2],
    pub end: [f32; 2],
}

/// Cómo coloca un componente a sus hijos.
#[derive(Debug, Clone, PartialEq)]
pub enum Order {
    /// No tiene, o los coloca al dibujarse.
    Leaf,
    /// Uno detrás de otro.
    Stack {
        /// 0, a lo ancho; 1, a lo alto.
        axis: usize,
        spacing: f32,
        is_homogeneous: bool,
    },
    /// En columnas y filas.
    Grid {
        spacing: [f32; 2],
        is_homogeneous: [bool; 2],
    },
    /// Uno debajo de otro, con sitio para lo que dibuja el mismo componente.
    Pile(Vec<Item>),
}

/// Una parte de una pila.
#[derive(Debug, Clone, PartialEq)]
pub enum Item {
    /// Algo que dibuja el componente, con ese alto.
    Own(f32),
    /// Un hijo.
    Child {
        index: usize,
        insets: Insets,
        /// Lo que mide como mínimo, con sus márgenes.
        minimum: f32,
        /// Si se queda con lo que sobra.
        grows: bool,
    },
    /// Varios hijos en el mismo lugar, de los que sólo se ve uno.
    Pages {
        pages: Vec<usize>,
        shown: Option<usize>,
    },
}

/// Los datos de un componente que importan para colocarlo.
#[derive(Debug, Clone, PartialEq)]
pub struct Node {
    pub order: Order,
    /// Los hijos que se ven, si los coloca una caja o una cuadrícula.
    pub children: Vec<usize>,
    /// Lo que mide como mínimo.
    pub minimum: [f32; 2],
    /// Si se queda con lo que sobra. Nada, si depende de sus hijos.
    pub expands: [Option<bool>; 2],
    pub place: [Place; 2],
    pub margin: Insets,
    /// Dónde empieza en su cuadrícula, y cuántas columnas y filas ocupa.
    pub cell: [[usize; 2]; 2],
    /// Si va al fondo de su caja cuando es lo último y sobra sitio.
    pub is_footer: bool,
}

/// Lo que hay que colocar.
pub trait Source {
    fn node(&self, index: usize) -> Node;
    /// El ancho de lo que dibuja un componente, sin sus hijos.
    fn width(&self, index: usize) -> Size;
    /// Su alto, con ese ancho.
    fn height(&self, index: usize, width: f32) -> Size;
}

/// Coloca unos componentes. Recuerda lo que ya calculó.
pub struct Layout<'a, S> {
    source: &'a S,
    nodes: RefCell<HashMap<usize, Rc<Node>>>,
    widths: RefCell<HashMap<usize, Size>>,
    heights: RefCell<HashMap<(usize, u32), Size>>,
}

/// Dónde quedó cada componente.
#[derive(Debug, Default)]
pub struct Placed {
    pub areas: HashMap<usize, Area>,
    /// De cada pila, dónde empieza y cuánto mide cada parte.
    pub items: HashMap<usize, Vec<[f32; 2]>>,
}

impl Default for Node {
    fn default() -> Self {
        Self {
            order: Order::Leaf,
            children: Vec::new(),
            minimum: [0.0; 2],
            expands: [None; 2],
            place: [Place::Fill; 2],
            margin: Insets::default(),
            cell: [[0, 0], [1, 1]],
            is_footer: false,
        }
    }
}

impl Size {
    pub const fn fixed(size: f32) -> Self {
        Self {
            minimum: size,
            natural: size,
        }
    }

    pub const fn new(minimum: f32, natural: f32) -> Self {
        Self { minimum, natural }
    }

    fn at_least(self, minimum: f32) -> Self {
        let minimum = self.minimum.max(minimum);

        Self {
            minimum,
            natural: self.natural.max(minimum),
        }
    }

    pub fn plus(self, extra: f32) -> Self {
        Self {
            minimum: self.minimum + extra,
            natural: self.natural + extra,
        }
    }

    pub fn max(self, other: Self) -> Self {
        Self {
            minimum: self.minimum.max(other.minimum),
            natural: self.natural.max(other.natural),
        }
    }
}

impl Insets {
    pub const fn all(size: f32) -> Self {
        Self {
            start: [size; 2],
            end: [size; 2],
        }
    }

    pub const fn both(self, axis: usize) -> f32 {
        self.start[axis] + self.end[axis]
    }
}

impl<'a, S: Source> Layout<'a, S> {
    pub fn new(source: &'a S) -> Self {
        Self {
            source,
            nodes: RefCell::default(),
            widths: RefCell::default(),
            heights: RefCell::default(),
        }
    }

    fn node(&self, index: usize) -> Rc<Node> {
        if let Some(node) = self.nodes.borrow().get(&index) {
            return Rc::clone(node);
        }

        let node = Rc::new(self.source.node(index));

        self.nodes.borrow_mut().insert(index, Rc::clone(&node));
        node
    }

    /// Un componente crece si lo pide él o, si no dice nada, si lo pide algo de lo que contiene.
    fn expands(&self, index: usize, axis: usize) -> bool {
        let node = self.node(index);

        node.expands[axis].unwrap_or_else(|| {
            let inside = match &node.order {
                Order::Pile(items) => items
                    .iter()
                    .filter_map(|item| match item {
                        Item::Child { index, .. } => Some(*index),
                        Item::Pages { shown, .. } => *shown,
                        Item::Own(_) => None,
                    })
                    .collect(),
                _ => node.children.clone(),
            };

            inside.into_iter().any(|child| self.expands(child, axis))
        })
    }

    /// El ancho que necesita un componente, con sus márgenes.
    pub fn width(&self, index: usize) -> Size {
        if let Some(&size) = self.widths.borrow().get(&index) {
            return size;
        }

        let node = self.node(index);
        let own = self.source.width(index);
        let inside = match &node.order {
            Order::Leaf => own,
            Order::Stack {
                axis: 0,
                spacing,
                is_homogeneous,
            } => sum(
                node.children.iter().map(|&child| self.width(child)),
                *spacing,
                *is_homogeneous,
            ),
            Order::Stack { .. } => node
                .children
                .iter()
                .fold(own, |size, &child| size.max(self.width(child))),
            Order::Grid {
                spacing,
                is_homogeneous,
            } => sum(
                self.columns(&node, spacing[0])
                    .into_iter()
                    .map(|line| line.size),
                spacing[0],
                is_homogeneous[0],
            ),
            Order::Pile(items) => items.iter().fold(own, |size, item| match item {
                Item::Own(_) => size,
                Item::Child { index, insets, .. } => {
                    size.max(self.width(*index).plus(insets.both(0)))
                }
                Item::Pages { pages, .. } => pages
                    .iter()
                    .fold(size, |size, &page| size.max(self.width(page))),
            }),
        };
        let size = inside.at_least(node.minimum[0]).plus(node.margin.both(0));

        self.widths.borrow_mut().insert(index, size);
        size
    }

    /// El alto que necesita con ese ancho, con sus márgenes.
    pub fn height(&self, index: usize, width: f32) -> Size {
        let key = (index, width.to_bits());

        if let Some(&size) = self.heights.borrow().get(&key) {
            return size;
        }

        let node = self.node(index);
        let width = (width - node.margin.both(0)).max(0.0);
        let own = || self.source.height(index, width);
        let inside = match &node.order {
            Order::Leaf => own(),
            Order::Stack { axis: 0, .. } => node
                .children
                .iter()
                .zip(self.stack_widths(&node, width))
                .fold(own(), |size, (&child, width)| {
                    size.max(self.height(child, self.width_in(child, width)))
                }),
            Order::Stack {
                spacing,
                is_homogeneous,
                ..
            } => sum(
                node.children
                    .iter()
                    .map(|&child| self.height(child, self.width_in(child, width))),
                *spacing,
                *is_homogeneous,
            ),
            Order::Grid {
                spacing,
                is_homogeneous,
            } => {
                let columns = self.column_widths(&node, width);

                sum(
                    self.rows(&node, &columns, *spacing)
                        .into_iter()
                        .map(|line| line.size),
                    spacing[1],
                    is_homogeneous[1],
                )
            }
            Order::Pile(items) => items.iter().map(|item| self.item_height(item, width)).fold(
                Size::default(),
                |total, size| Size {
                    minimum: total.minimum + size.minimum,
                    natural: total.natural + size.natural,
                },
            ),
        };
        let size = inside.at_least(node.minimum[1]).plus(node.margin.both(1));

        self.heights.borrow_mut().insert(key, size);
        size
    }

    fn item_height(&self, item: &Item, width: f32) -> Size {
        match item {
            Item::Own(height) => Size::fixed(*height),
            Item::Child {
                index,
                insets,
                minimum,
                ..
            } => self
                .height(*index, self.width_in(*index, width - insets.both(0)))
                .plus(insets.both(1))
                .at_least(*minimum),
            Item::Pages { pages, .. } => pages.iter().fold(Size::default(), |size, &page| {
                size.max(self.height(page, self.width_in(page, width)))
            }),
        }
    }

    /// El ancho que usa un componente dentro del que le tocó.
    fn width_in(&self, index: usize, available: f32) -> f32 {
        if self.node(index).place[0] == Place::Fill {
            available
        } else {
            self.width(index).natural.min(available)
        }
    }

    fn stack_widths(&self, node: &Node, width: f32) -> Vec<f32> {
        let Order::Stack {
            spacing,
            is_homogeneous,
            ..
        } = node.order
        else {
            return Vec::new();
        };
        let parts: Vec<_> = node
            .children
            .iter()
            .map(|&child| Line {
                size: self.width(child),
                expands: self.expands(child, 0),
            })
            .collect();

        share(&parts, width, spacing, is_homogeneous)
    }

    /// Coloca un componente, y lo que contiene, en un lugar.
    pub fn place(&self, index: usize, area: Area) -> Placed {
        let mut placed = Placed::default();

        self.place_in(index, area, &mut placed);
        placed
    }

    fn place_in(&self, index: usize, given: Area, placed: &mut Placed) {
        let node = self.node(index);
        let width = self.width_in(index, given.size[0]);
        let height = if node.place[1] == Place::Fill {
            given.size[1]
        } else {
            self.height(index, width).natural.min(given.size[1])
        };
        let area = given
            .aligned([width, height], node.place)
            .inside(node.margin);

        placed.areas.insert(index, area);
        match &node.order {
            Order::Leaf => {}
            Order::Stack {
                axis,
                spacing,
                is_homogeneous,
            } => {
                let sizes = if *axis == 0 {
                    self.stack_widths(&node, area.size[0])
                } else {
                    let parts: Vec<_> = node
                        .children
                        .iter()
                        .map(|&child| Line {
                            size: self.height(child, self.width_in(child, area.size[0])),
                            expands: self.expands(child, 1),
                        })
                        .collect();

                    share(&parts, area.size[1], *spacing, *is_homogeneous)
                };
                let used = spacing.mul_add(
                    float(sizes.len().saturating_sub(1)),
                    sizes.iter().sum::<f32>(),
                );
                let spare = (area.size[1] - used).max(0.0);
                let last = node.children.last().copied();
                let mut at = area.start[*axis];

                for (&child, size) in node.children.iter().zip(sizes) {
                    let mut own = area;

                    if *axis == 1 && Some(child) == last && self.node(child).is_footer {
                        at += spare;
                    }

                    own.start[*axis] = at;
                    own.size[*axis] = size;
                    self.place_in(child, own, placed);
                    at += size + spacing;
                }
            }
            Order::Grid {
                spacing,
                is_homogeneous,
            } => {
                let columns = self.column_widths(&node, area.size[0]);
                let rows = share(
                    &self.rows(&node, &columns, *spacing),
                    area.size[1],
                    spacing[1],
                    is_homogeneous[1],
                );

                for &child in &node.children {
                    let [start, size] = self.node(child).cell;
                    let lines = [&columns, &rows];
                    let own = [0, 1].map(|axis| {
                        let before = until(lines[axis], start[axis], spacing[axis]);
                        let length = span(lines[axis], start[axis], size[axis], spacing[axis]);

                        (area.start[axis] + before, length)
                    });

                    self.place_in(
                        child,
                        Area {
                            start: own.map(|(start, _)| start),
                            size: own.map(|(_, size)| size),
                        },
                        placed,
                    );
                }
            }
            Order::Pile(items) => self.place_pile(index, items, area, placed),
        }
    }

    fn place_pile(&self, index: usize, items: &[Item], area: Area, placed: &mut Placed) {
        let parts: Vec<_> = items
            .iter()
            .map(|item| Line {
                size: self.item_height(item, area.size[0]),
                expands: match item {
                    Item::Own(_) => false,
                    Item::Child { grows, .. } => *grows,
                    Item::Pages { .. } => true,
                },
            })
            .collect();
        let mut top = area.start[1];
        let mut slots = Vec::with_capacity(items.len());

        for (item, height) in items.iter().zip(share(&parts, area.size[1], 0.0, false)) {
            let slot = Area {
                start: [area.start[0], top],
                size: [area.size[0], height],
            };

            slots.push([top, height]);
            top += height;
            match item {
                Item::Own(_) => {}
                Item::Child { index, insets, .. } => {
                    self.place_in(*index, slot.inside(*insets), placed);
                }
                Item::Pages { shown, .. } => {
                    if let Some(page) = shown {
                        self.place_in(*page, slot, placed);
                    }
                }
            }
        }
        placed.items.insert(index, slots);
    }

    fn column_widths(&self, node: &Node, width: f32) -> Vec<f32> {
        let Order::Grid {
            spacing,
            is_homogeneous,
        } = node.order
        else {
            return Vec::new();
        };

        share(
            &self.columns(node, spacing[0]),
            width,
            spacing[0],
            is_homogeneous[0],
        )
    }

    fn columns(&self, node: &Node, spacing: f32) -> Vec<Line> {
        lines(
            node.children.iter().map(|&child| {
                let [start, size] = self.node(child).cell;

                Spanning {
                    start: start[0],
                    length: size[0],
                    line: Line {
                        size: self.width(child),
                        expands: self.expands(child, 0),
                    },
                }
            }),
            spacing,
        )
    }

    fn rows(&self, node: &Node, columns: &[f32], spacing: [f32; 2]) -> Vec<Line> {
        lines(
            node.children.iter().map(|&child| {
                let [start, size] = self.node(child).cell;
                let width = span(columns, start[0], size[0], spacing[0]);

                Spanning {
                    start: start[1],
                    length: size[1],
                    line: Line {
                        size: self.height(child, self.width_in(child, width)),
                        expands: self.expands(child, 1),
                    },
                }
            }),
            spacing[1],
        )
    }
}

impl Area {
    /// Lo que queda después de dejar libre algo a cada lado.
    pub fn inside(self, insets: Insets) -> Self {
        Self {
            start: [0, 1].map(|axis| self.start[axis] + insets.start[axis]),
            size: [0, 1].map(|axis| (self.size[axis] - insets.both(axis)).max(0.0)),
        }
    }

    /// Un lugar de ese tamaño dentro de éste.
    fn aligned(self, size: [f32; 2], place: [Place; 2]) -> Self {
        let start = [0, 1].map(|axis| {
            let spare = self.size[axis] - size[axis];

            self.start[axis]
                + match place[axis] {
                    Place::Fill | Place::Start => 0.0,
                    Place::Center => spare / 2.0,
                    Place::End => spare,
                }
        });

        Self { start, size }
    }
}

/// Una columna, una fila o una parte de una caja.
#[derive(Debug, Clone, Copy, Default)]
struct Line {
    size: Size,
    expands: bool,
}

/// Un hijo de una cuadrícula en una dirección.
struct Spanning {
    start: usize,
    length: usize,
    line: Line,
}

#[allow(
    clippy::cast_precision_loss,
    reason = "ninguna caja tiene tantos hijos"
)]
const fn float(count: usize) -> f32 {
    count as f32
}

/// Lo que miden varias partes seguidas.
fn sum(parts: impl Iterator<Item = Size>, spacing: f32, is_homogeneous: bool) -> Size {
    let parts: Vec<_> = parts.collect();
    let gaps = spacing * float(parts.len().saturating_sub(1));
    let total = |size: fn(&Size) -> f32| {
        let sizes = parts.iter().map(size);

        gaps + if is_homogeneous {
            sizes.fold(0.0, f32::max) * float(parts.len())
        } else {
            sizes.sum()
        }
    };

    Size {
        minimum: total(|size| size.minimum),
        natural: total(|size| size.natural),
    }
}

/// Las columnas, o las filas, de una cuadrícula. Lo que ocupa varias sólo las agranda si no cabe.
fn lines(children: impl Iterator<Item = Spanning>, spacing: f32) -> Vec<Line> {
    let children: Vec<_> = children.collect();
    let count = children
        .iter()
        .map(|child| child.start + child.length)
        .max()
        .unwrap_or(0);
    let mut lines = vec![Line::default(); count];

    for child in children.iter().filter(|child| child.length == 1) {
        let line = &mut lines[child.start];

        line.size = line.size.max(child.line.size);
        line.expands |= child.line.expands;
    }
    for child in children.iter().filter(|child| child.length > 1) {
        let covered = &mut lines[child.start..child.start + child.length];

        if child.line.expands && !covered.iter().any(|line| line.expands) {
            covered.iter_mut().for_each(|line| line.expands = true);
        }

        let gaps = spacing * float(child.length - 1);
        let growing = covered.iter().filter(|line| line.expands).count();
        let missing = |size: fn(&Size) -> f32| {
            let had: f32 = covered.iter().map(|line| size(&line.size)).sum();

            (size(&child.line.size) - gaps - had).max(0.0)
        };
        let (minimum, natural) = (missing(|size| size.minimum), missing(|size| size.natural));
        let among = float(if growing == 0 { child.length } else { growing });

        for line in covered
            .iter_mut()
            .filter(|line| growing == 0 || line.expands)
        {
            line.size.minimum += minimum / among;
            line.size.natural = (line.size.natural + natural / among).max(line.size.minimum);
        }
    }
    lines
}

/// Reparte un tamaño. Cada parte recibe su mínimo, luego hasta su tamaño natural, y lo que sobra es de las que crecen.
fn share(parts: &[Line], total: f32, spacing: f32, is_homogeneous: bool) -> Vec<f32> {
    if parts.is_empty() {
        return Vec::new();
    }

    let available = spacing.mul_add(-float(parts.len() - 1), total).max(0.0);

    if is_homogeneous {
        return vec![available / float(parts.len()); parts.len()];
    }

    let mut sizes: Vec<_> = parts.iter().map(|part| part.size.minimum).collect();
    let mut spare = available - sizes.iter().sum::<f32>();
    let wanted = |part: &Line| part.size.natural - part.size.minimum;
    // Quien menos necesita para llegar a su tamaño natural lo consigue primero.
    let mut order: Vec<_> = (0..parts.len()).collect();

    order.sort_by(|&one, &other| wanted(&parts[one]).total_cmp(&wanted(&parts[other])));
    for (done, &index) in order.iter().enumerate() {
        if spare <= 0.0 {
            break;
        }

        let extra = (spare / float(order.len() - done)).min(wanted(&parts[index]));

        sizes[index] += extra;
        spare -= extra;
    }

    let growing = parts.iter().filter(|part| part.expands).count();

    if spare > 0.0 && growing > 0 {
        for (size, _) in sizes.iter_mut().zip(parts).filter(|(_, part)| part.expands) {
            *size += spare / float(growing);
        }
    }
    sizes
}

/// Lo que hay antes de una línea.
fn until(lines: &[f32], line: usize, spacing: f32) -> f32 {
    lines[..line].iter().map(|size| size + spacing).sum()
}

/// Lo que miden varias líneas seguidas.
fn span(lines: &[f32], start: usize, length: usize, spacing: f32) -> f32 {
    spacing.mul_add(float(length - 1), lines[start..start + length].iter().sum())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Cada hoja mide 50 × 20 y admite encogerse a 10. La 9 es un texto: 300 de ancho o, si no cabe, más alto.
    struct Fixed(Vec<Node>);

    impl Source for Fixed {
        fn node(&self, index: usize) -> Node {
            self.0[index].clone()
        }

        fn width(&self, index: usize) -> Size {
            match (index, &self.0[index].order) {
                (9, _) => Size::new(60.0, 300.0),
                (_, Order::Leaf) => Size::new(10.0, 50.0),
                _ => Size::default(),
            }
        }

        fn height(&self, index: usize, width: f32) -> Size {
            match (index, &self.0[index].order) {
                (9, _) => Size::fixed(20.0 * (300.0 / width).ceil()),
                (_, Order::Leaf) => Size::fixed(20.0),
                _ => Size::default(),
            }
        }
    }

    fn stack(axis: usize, children: &[usize]) -> Node {
        Node {
            order: Order::Stack {
                axis,
                spacing: 10.0,
                is_homogeneous: false,
            },
            children: children.to_vec(),
            ..Node::default()
        }
    }

    fn with_leaves(root: Node, count: usize) -> Vec<Node> {
        std::iter::once(root)
            .chain((0..count).map(|_| Node::default()))
            .collect()
    }

    /// El lugar de cada uno: dónde empieza y cuánto mide.
    fn place(nodes: Vec<Node>, size: [f32; 2]) -> Vec<[f32; 4]> {
        let count = nodes.len();
        let source = Fixed(nodes);
        let placed = Layout::new(&source).place(
            0,
            Area {
                start: [0.0; 2],
                size,
            },
        );

        (0..count)
            .filter_map(|index| placed.areas.get(&index))
            .map(|area| [area.start[0], area.start[1], area.size[0], area.size[1]])
            .collect()
    }

    #[test]
    fn each_child_measures_its_own_and_fills_the_other_direction() {
        let nodes = with_leaves(stack(0, &[1, 2]), 2);

        assert_eq!(
            place(nodes, [400.0, 80.0])[1..],
            [[0.0, 0.0, 50.0, 80.0], [60.0, 0.0, 50.0, 80.0]]
        );
    }

    #[test]
    fn the_spare_space_is_shared_by_the_ones_that_grow() {
        let mut nodes = with_leaves(stack(0, &[1, 2, 3]), 3);

        nodes[1].expands[0] = Some(true);
        nodes[3].expands[0] = Some(true);
        assert_eq!(
            place(nodes, [320.0, 20.0])[1..],
            [
                [0.0, 0.0, 125.0, 20.0],
                [135.0, 0.0, 50.0, 20.0],
                [195.0, 0.0, 125.0, 20.0]
            ]
        );
    }

    #[test]
    fn a_box_grows_if_something_inside_wants_to() {
        let mut nodes = vec![
            stack(0, &[1, 2]),
            stack(1, &[3]),
            Node::default(),
            Node {
                expands: [Some(true), None],
                ..Node::default()
            },
        ];

        assert_eq!(
            place(nodes.clone(), [200.0, 20.0])[1],
            [0.0, 0.0, 140.0, 20.0]
        );
        nodes[1].expands[0] = Some(false);
        assert_eq!(place(nodes, [200.0, 20.0])[1], [0.0, 0.0, 50.0, 20.0]);
    }

    #[test]
    fn a_placed_child_keeps_its_natural_size() {
        for (own, start) in [
            (Place::Start, 0.0),
            (Place::Center, 75.0),
            (Place::End, 150.0),
        ] {
            let mut nodes = with_leaves(stack(1, &[1]), 1);

            nodes[1].place[0] = own;
            assert_eq!(place(nodes, [200.0, 20.0])[1], [start, 0.0, 50.0, 20.0]);
        }
    }

    #[test]
    fn without_space_everything_shrinks_to_its_minimum() {
        let nodes = with_leaves(stack(0, &[1, 2]), 2);

        assert_eq!(
            place(nodes.clone(), [70.0, 20.0])[1..],
            [[0.0, 0.0, 30.0, 20.0], [40.0, 0.0, 30.0, 20.0]]
        );
        assert_eq!(place(nodes, [5.0, 20.0])[1][2], 10.0);
    }

    #[test]
    fn a_footer_goes_to_the_bottom_if_it_is_the_last() {
        let bottom_of = |children: &[usize], grows: bool, height: f32| {
            let mut nodes = with_leaves(stack(1, children), 2);

            nodes[2].is_footer = true;
            nodes[1].expands[1] = Some(grows);
            place(nodes, [100.0, height])
        };

        assert_eq!(bottom_of(&[1, 2], false, 200.0)[2][1], 180.0);
        // Lo demás no se mueve.
        assert_eq!(bottom_of(&[1, 2], false, 200.0)[1], [0.0, 0.0, 100.0, 20.0]);
        // Si algo crece hasta él, no sobra nada.
        assert_eq!(bottom_of(&[1, 2], true, 200.0)[1][3], 170.0);
        assert_eq!(bottom_of(&[1, 2], true, 200.0)[2][1], 180.0);
        assert_eq!(bottom_of(&[1, 2], false, 50.0)[2][1], 30.0);
        assert_eq!(bottom_of(&[2, 1], false, 200.0)[2][1], 0.0);
    }

    #[test]
    fn a_text_that_breaks_pushes_what_is_below() {
        let places = place(with_leaves(stack(1, &[9, 1]), 9), [100.0, 200.0]);

        // El texto necesita tres líneas de 20.
        assert_eq!(places[2], [0.0, 0.0, 100.0, 60.0]);
        assert_eq!(places[1], [0.0, 70.0, 100.0, 20.0]);
    }

    #[test]
    fn a_grid_aligns_columns_and_extends_cells() {
        let grid = Node {
            order: Order::Grid {
                spacing: [10.0, 5.0],
                is_homogeneous: [false; 2],
            },
            children: vec![1, 2, 3],
            ..Node::default()
        };
        let mut nodes = with_leaves(grid, 3);

        nodes[2].cell[0] = [1, 0];
        nodes[2].expands[0] = Some(true);
        nodes[3].cell = [[0, 1], [2, 1]];
        assert_eq!(
            place(nodes, [200.0, 45.0])[1..],
            [
                [0.0, 0.0, 50.0, 20.0],
                [60.0, 0.0, 140.0, 20.0],
                [0.0, 25.0, 200.0, 20.0]
            ]
        );
    }

    #[test]
    fn margins_are_outside_and_minimums_inside() {
        let mut nodes = with_leaves(stack(0, &[1, 2]), 2);

        nodes[1].margin = Insets {
            start: [5.0, 1.0],
            end: [15.0, 2.0],
        };
        nodes[1].minimum = [80.0, 0.0];
        assert_eq!(
            place(nodes, [400.0, 23.0])[1..],
            [[5.0, 1.0, 80.0, 20.0], [110.0, 0.0, 50.0, 23.0]]
        );
    }

    #[test]
    fn a_pile_leaves_room_for_its_own_parts() {
        let child = |index, grows| Item::Child {
            index,
            insets: Insets::all(4.0),
            minimum: 40.0,
            grows,
        };
        let pile = Node {
            order: Order::Pile(vec![Item::Own(30.0), child(1, false), child(2, true)]),
            ..Node::default()
        };

        assert_eq!(
            place(with_leaves(pile, 2), [100.0, 200.0])[1..],
            [[4.0, 34.0, 92.0, 32.0], [4.0, 74.0, 92.0, 122.0]]
        );
    }

    #[test]
    fn the_size_of_some_pages_does_not_depend_on_which_is_shown() {
        let pages = |shown| Node {
            order: Order::Pile(vec![Item::Pages {
                pages: vec![1, 9],
                shown: Some(shown),
            }]),
            ..Node::default()
        };

        for shown in [1, 9] {
            let source = Fixed(with_leaves(pages(shown), 9));

            assert_eq!(Layout::new(&source).width(0), Size::new(60.0, 300.0));
        }
    }
}
