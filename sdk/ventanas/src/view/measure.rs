//! Lo que mide cada componente y cómo coloca lo que contiene.

use clrs_vm::gui::{Align, Component, Content, Ellipsis, Kind, Model, Orientation, Wrap};
use egui::{Context, FontId};

use super::pieces::ARROW;
use super::{
    colors, containers, dates, lists, menus, meter, pictures, ranges, status, texts, tree,
};
use crate::layout::{Insets, Item, Node, Order, Place, Size, Source};
use crate::theme::{CHECK, CONTROL, ROW, TABLE_ROW, TEXT, WINDOW_MARGIN, bold, heading, normal};

/// Lo que ocupa como mucho, por su cuenta, un texto que puede saltar de línea.
const WIDEST_TEXT: f32 = 480.0;
/// Lo que ocupa como mucho, por su cuenta, lo que se puede desplazar.
const LARGEST_AREA: [f32; 2] = [480.0, 320.0];

pub struct Measure<'m> {
    model: &'m Model,
    context: &'m Context,
}

impl<'m> Measure<'m> {
    pub const fn new(model: &'m Model, context: &'m Context) -> Self {
        Self { model, context }
    }

    pub const fn model(&self) -> &'m Model {
        self.model
    }

    fn text(&self, text: &str, font: FontId) -> [f32; 2] {
        self.wrapped(text, font, f32::INFINITY)
    }

    fn wrapped(&self, text: &str, font: FontId, width: f32) -> [f32; 2] {
        let size = self.context.fonts_mut(|fonts| {
            fonts
                .layout(text.to_owned(), font, egui::Color32::PLACEHOLDER, width)
                .size()
        });

        [size.x.ceil(), size.y.ceil()]
    }

    fn label(&self, text: &str) -> f32 {
        self.text(text, normal(TEXT))[0]
    }

    /// Lo que miden esos caracteres, uno normal con otro.
    fn characters(&self, count: i32) -> f32 {
        let width = self
            .context
            .fonts_mut(|fonts| fonts.glyph_width(&normal(TEXT), '0'));

        #[allow(clippy::cast_precision_loss, reason = "ningún campo es tan ancho")]
        (width * count.max(0) as f32).ceil()
    }

    /// El ancho de un texto que salta de línea: como mínimo, su palabra más larga.
    fn wrapping_width(&self, text: &str, font: &FontId, by_character: bool) -> Size {
        let natural = self.text(text, font.clone())[0].min(WIDEST_TEXT);
        let longest = if by_character {
            self.text("W", font.clone())[0]
        } else {
            text.split_whitespace()
                .map(|word| self.text(word, font.clone())[0])
                .fold(0.0, f32::max)
        };

        Size::new(longest.min(natural), natural)
    }

    fn at(&self, index: usize) -> &'m Component {
        self.model.at(index)
    }

    fn shown_children(&self, index: usize) -> Vec<usize> {
        self.at(index)
            .children
            .iter()
            .copied()
            .filter(|&child| self.at(child).look.is_visible)
            .collect()
    }

    fn order(&self, index: usize) -> Order {
        let component = self.at(index);
        let shown = |child: usize| self.at(child).look.is_visible;
        let child = |child: usize, insets: Insets| Item::Child {
            index: child,
            insets,
            minimum: 0.0,
            grows: true,
        };

        match &component.content {
            Content::Stack(stack) => Order::Stack {
                axis: usize::from(stack.orientation == Orientation::Vertical),
                spacing: pixels(stack.spacing),
                is_homogeneous: stack.is_homogeneous,
            },
            Content::Grid(grid) => Order::Grid {
                spacing: grid.spacing.map(pixels),
                is_homogeneous: grid.is_homogeneous,
            },
            Content::Window(_) => {
                let mut insets = Insets::all(WINDOW_MARGIN);

                // Una barra de menú o de estado va pegada al borde.
                if let Some(&own) = component.children.first() {
                    if menus::starts_with_bar(self.model, own) {
                        insets.start[1] = 0.0;
                    }
                    if menus::ends_with_bar(self.model, own) {
                        insets.end[1] = 0.0;
                    }
                }
                Order::Pile(
                    component
                        .children
                        .iter()
                        .copied()
                        .filter(|&own| shown(own))
                        .map(|own| child(own, insets))
                        .collect(),
                )
            }
            Content::Titled(titled) => {
                let is_group = component.kind() == Kind::Group;
                let mut items = Vec::new();

                if is_group {
                    items.push(Item::Own(containers::group_heading(titled)));
                } else {
                    items.push(Item::Own(CONTROL));
                }
                if titled.is_open {
                    let insets = if is_group {
                        containers::GROUP_INSETS
                    } else {
                        containers::SECTION_INSETS
                    };

                    items.extend(
                        self.shown_children(index)
                            .into_iter()
                            .map(|own| child(own, insets)),
                    );
                }
                if is_group && component.children.is_empty() {
                    items.push(Item::Own(CONTROL));
                }
                Order::Pile(items)
            }
            Content::Sections(sections) if sections.is_tabbed => Order::Pile(vec![
                Item::Own(containers::TABS + containers::TABS_GAP),
                Item::Pages {
                    pages: self.shown_children(index),
                    shown: sections
                        .selected
                        .map(|selected| component.children[selected])
                        .filter(|&page| shown(page)),
                },
            ]),
            Content::Sections(sections) => {
                let mut items = Vec::new();

                for (place, &own) in component.children.iter().enumerate() {
                    items.push(Item::Own(CONTROL + 1.0));
                    if sections.selected == Some(place) {
                        items.push(if shown(own) {
                            child(own, containers::SECTION_INSETS)
                        } else {
                            Item::Own(0.0)
                        });
                    }
                }
                items.push(Item::Own(1.0));
                Order::Pile(items)
            }
            Content::Badge(_) => {
                let children = self.shown_children(index);

                if children.is_empty() {
                    Order::Leaf
                } else {
                    let insets = containers::badge_insets(component);

                    Order::Pile(children.into_iter().map(|own| child(own, insets)).collect())
                }
            }
            Content::List(list) => {
                let mut items = vec![Item::Own(lists::BORDER)];

                for (place, &own) in component.children.iter().enumerate() {
                    if !shown(own) {
                        items.push(Item::Own(0.0));
                        continue;
                    }
                    items.push(Item::Child {
                        index: own,
                        insets: lists::row_insets(list.has_separators && place > 0),
                        minimum: ROW,
                        grows: false,
                    });
                }
                items.push(Item::Own(lists::BORDER));
                Order::Pile(items)
            }
            _ => Order::Leaf,
        }
    }
}

#[allow(clippy::cast_precision_loss, reason = "ninguna medida es tan grande")]
pub const fn pixels(size: i32) -> f32 {
    if size > 0 { size as f32 } else { 0.0 }
}

const fn place(align: Align) -> Place {
    match align {
        Align::Start => Place::Start,
        Align::Center => Place::Center,
        Align::End => Place::End,
        Align::Fill => Place::Fill,
    }
}

impl Source for Measure<'_> {
    fn node(&self, index: usize) -> Node {
        let component = self.at(index);
        let look = &component.look;
        let cell = component.cell;
        let is_window = matches!(component.content, Content::Window(_));

        #[allow(clippy::cast_sign_loss, reason = "el modelo sólo admite positivos")]
        Node {
            order: self.order(index),
            children: match &component.content {
                Content::Stack(_) | Content::Grid(_) => self.shown_children(index),
                _ => Vec::new(),
            },
            minimum: look.minimum.map(pixels),
            expands: look.expands,
            // El tamaño y el lugar de una ventana son del sistema.
            place: if is_window {
                [Place::Fill; 2]
            } else {
                look.align.map(place)
            },
            margin: if is_window {
                Insets::default()
            } else {
                Insets {
                    start: [pixels(look.margin.start), pixels(look.margin.top)],
                    end: [pixels(look.margin.end), pixels(look.margin.bottom)],
                }
            },
            cell: [cell.start, cell.size].map(|own| own.map(|at| at as usize)),
            is_footer: matches!(component.content, Content::StatusBar(_)),
        }
    }

    fn width(&self, index: usize) -> Size {
        let component = self.at(index);

        match &component.content {
            Content::Label(label) => {
                let size = if label.wraps {
                    self.wrapping_width(
                        &label.text,
                        &normal(TEXT),
                        matches!(label.wrap, Wrap::Character | Wrap::WordOrCharacter),
                    )
                } else {
                    let natural = self.label(&label.text);

                    Size::new(
                        if label.ellipsis == Ellipsis::None {
                            natural
                        } else {
                            natural.min(self.characters(4))
                        },
                        natural,
                    )
                };

                size.max(Size::fixed(self.characters(label.width)))
            }
            Content::Heading(own) => self.wrapping_width(&own.text, &heading(own.level), false),
            Content::Badge(badge) => Size::fixed(self.badge(&badge.text)),
            Content::Entry(entry) => {
                if entry.width > 0 {
                    Size::fixed(self.characters(entry.width) + texts::PADDING * 2.0)
                } else {
                    Size::new(80.0, 180.0)
                }
            }
            Content::TextArea(area) => {
                let wraps = area.wrap != Wrap::None;
                let natural = self.text(&area.text, texts::font_of(area))[0];

                Size::new(
                    80.0,
                    (natural.min(if wraps { WIDEST_TEXT } else { LARGEST_AREA[0] })
                        + texts::PADDING * 2.0)
                        .max(240.0),
                )
            }
            Content::Button(button) => Size::fixed(match (&button.icon, button.link.is_some()) {
                (Some(_), _) => CONTROL,
                (None, true) if !button.has_frame => self.label(&button.text),
                (None, _) => (self.label(&button.text) + 28.0).max(CONTROL),
            }),
            Content::MenuButton(own) => Size::fixed(
                ARROW
                    + if own.face.icon.is_some() {
                        CONTROL
                    } else {
                        self.label(&own.face.text) + 28.0
                    },
            ),
            Content::ColorPicker(_) => Size::fixed(colors::button_width(|text| self.label(text))),
            Content::StatusBar(own) => status::width(self, index, own),
            Content::Meter(own) => meter::size(own, 0, |text| self.label(text)),
            Content::Check(check) => Size::fixed(if check.text.is_empty() {
                CHECK
            } else {
                CHECK + 8.0 + self.label(&check.text)
            }),
            Content::Switch(_) => Size::fixed(38.0),
            Content::NumberField(field) => {
                let widest = [field.scale.minimum(), field.scale.maximum()]
                    .map(|limit| self.label(&ranges::written(limit, field.scale.decimals)))
                    .into_iter()
                    .fold(0.0, f32::max)
                    .min(200.0);

                Size::new(104.0, (widest + 86.0).max(128.0))
            }
            Content::Slider(slider) => ranges::slider_size(slider, 0, |text| self.label(text)),
            Content::Scrollbar(bar) => ranges::bar_size(bar.orientation, 0),
            Content::Progress(progress) => {
                ranges::progress_size(progress, 0, |text| self.label(text))
            }
            Content::Spinner(_) => Size::fixed(20.0),
            Content::DropDown(list) => {
                let widest = list
                    .options
                    .iter()
                    .map(|option| self.label(option))
                    .fold(60.0, f32::max)
                    .min(320.0);

                Size::new(80.0, widest + if list.shows_arrow { 48.0 } else { 28.0 })
            }
            Content::ComboBox(_) => Size::new(100.0, 180.0),
            Content::Calendar(calendar) => Size::fixed(dates::width(calendar)),
            Content::TimePicker(picker) => Size::fixed(dates::time_width(picker.has_seconds)),
            Content::Image(image) => Size::fixed(pictures::size(self.context, image)[0]),
            Content::Separator(_) => Size::fixed(1.0),
            Content::ScrollArea(area) => {
                containers::scroll_size(self, index, area, 0, LARGEST_AREA)
            }
            // Lo que contienen puede ser más ancho; esto es para lo que dibujan ellos.
            Content::Titled(titled) => Size::fixed(if component.kind() == Kind::Group {
                self.text(&titled.title, bold(TEXT))[0] + 24.0
            } else {
                self.text(&titled.title, bold(TEXT))[0] + 34.0
            }),
            Content::Sections(sections) if sections.is_tabbed => {
                let all: f32 = sections
                    .titles
                    .iter()
                    .map(|title| containers::tab_width(self.context, title))
                    .sum();

                Size::new(all.min(120.0), all)
            }
            Content::Sections(sections) => Size::fixed(
                sections
                    .titles
                    .iter()
                    .map(|title| self.text(title, bold(TEXT))[0] + 36.0)
                    .fold(80.0, f32::max),
            ),
            Content::List(_) => Size::fixed(60.0),
            Content::Table(table) => lists::table_width(self.context, table),
            Content::Tree(own) => tree::width(self.context, own),
            Content::MenuBar(_) => Size::fixed(menus::bar_width(self.context, self.model, index)),
            Content::Breadcrumbs(own) => menus::route_width(self.context, own),
            Content::Stack(_)
            | Content::Grid(_)
            | Content::Window(_)
            | Content::Options(_)
            | Content::Tooltip(_)
            | Content::Alert(_)
            | Content::FileDialog(_) => Size::default(),
        }
    }

    fn height(&self, index: usize, width: f32) -> Size {
        let component = self.at(index);

        match &component.content {
            Content::Label(label) => {
                let line = self.text("X", normal(TEXT))[1];

                Size::fixed(if label.wraps {
                    texts::label_galley(self.context, label, width)
                        .size()
                        .y
                        .ceil()
                } else {
                    self.text(&label.text, normal(TEXT))[1].max(line)
                })
            }
            Content::Heading(own) => {
                Size::fixed(self.wrapped(&own.text, heading(own.level), width)[1])
            }
            Content::Badge(_) | Content::Switch(_) | Content::Spinner(_) => Size::fixed(20.0),
            Content::TextArea(area) => {
                let wrap = if area.wrap == Wrap::None {
                    f32::INFINITY
                } else {
                    texts::PADDING.mul_add(-2.0, width).max(20.0)
                };
                let content = self.wrapped(&area.text, texts::font_of(area), wrap)[1];

                Size::new(48.0, (content + 14.0).max(76.0))
            }
            Content::Button(button) if button.link.is_some() && !button.has_frame => {
                Size::fixed(if button.icon.is_some() { CONTROL } else { 24.0 })
            }
            Content::Check(_) | Content::Breadcrumbs(_) => Size::fixed(24.0),
            Content::Slider(slider) => ranges::slider_size(slider, 1, |text| self.label(text)),
            Content::Scrollbar(bar) => ranges::bar_size(bar.orientation, 1),
            Content::Progress(progress) => {
                ranges::progress_size(progress, 1, |text| self.label(text))
            }
            Content::Calendar(calendar) => Size::fixed(dates::height(calendar)),
            Content::Image(image) => Size::fixed(pictures::size(self.context, image)[1]),
            Content::Separator(_) => Size::fixed(1.0),
            Content::ScrollArea(area) => {
                containers::scroll_size(self, index, area, 1, LARGEST_AREA)
            }
            Content::Table(table) => {
                #[allow(clippy::cast_precision_loss, reason = "se cuentan pocas")]
                let rows = table.rows().len().min(8) as f32;

                Size::new(
                    CONTROL + 2.0 * TABLE_ROW,
                    TABLE_ROW.mul_add(rows.max(2.0), CONTROL + 2.0),
                )
            }
            Content::Tree(own) => {
                #[allow(clippy::cast_precision_loss, reason = "se cuentan pocas")]
                let rows = own.visible().len().min(12) as f32;

                Size::new(ROW * 3.0, ROW.mul_add(rows.max(3.0), 10.0))
            }
            Content::MenuBar(_) => Size::fixed(menus::BAR),
            Content::StatusBar(_) => Size::fixed(status::BAR),
            Content::Meter(own) => meter::size(own, 1, |text| self.label(text)),
            _ => Size::fixed(CONTROL),
        }
    }
}

impl Measure<'_> {
    /// Lo que se ve dentro de un componente que coloca él mismo.
    pub fn placed_children(&self, index: usize) -> Vec<usize> {
        self.shown_children(index)
    }

    /// Lo que mide un texto normal.
    pub fn text_width(&self, text: &str) -> f32 {
        self.label(text)
    }

    /// Lo que se desplaza dentro de un componente.
    pub fn scrolled_child(&self, index: usize) -> Option<usize> {
        self.shown_children(index).first().copied()
    }

    /// Lo que mide un distintivo.
    pub fn badge(&self, text: &str) -> f32 {
        if text.is_empty() {
            0.0
        } else {
            (self.text(text, bold(crate::theme::SMALL_TEXT))[0] + 14.0).max(20.0)
        }
    }
}
