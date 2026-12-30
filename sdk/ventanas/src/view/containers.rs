//! `ContenedorDesplazable`, `Grupo`, `Expandible`, `Acordeon` y `Pestanas`.

use clrs_vm::gui::{
    BadgePlace, Component, Content, Kind, ScrollArea, ScrollPolicy, Sections, Side, Titled,
};
use egui::accesskit::{Action, Role};
use egui::scroll_area::ScrollBarVisibility;
use egui::{
    Align2, Color32, Context, Id, Key, Rect, Sense, Stroke, Ui, UiBuilder, WidgetInfo, pos2, vec2,
};

use super::Drawing;
use super::measure::{Measure, pixels};
use super::pieces::{Arrows, keep_arrows, mark_selected, zone};
use crate::layout::{Insets, Layout, Size};
use crate::theme::{CONTROL, CONTROL_CORNER, GROUP_CORNER, TEXT, bold, heading, normal};

/// El alto de las pestañas y lo que las separa de su página.
pub const TABS: f32 = 34.0;
pub const TABS_GAP: f32 = 10.0;

/// Lo que se deja alrededor de lo que contiene un `Grupo`, sin contar su título.
pub const GROUP_INSETS: Insets = Insets {
    start: [12.0, 0.0],
    end: [12.0, 12.0],
};
/// Lo que se deja alrededor de lo que contiene una sección que se abre.
pub const SECTION_INSETS: Insets = Insets {
    start: [28.0, 4.0],
    end: [8.0, 10.0],
};
/// Lo que hay entre el borde de un `ContenedorDesplazable` y lo que contiene, si tiene borde.
const SCROLL_PADDING: [f32; 2] = [10.0, 8.0];
/// Lo que sobresale una `Insignia` de lo que acompaña.
pub const BADGE_ROOM: f32 = 9.0;

/// El alto del título de un `Grupo`, con lo que lo separa del borde.
pub const fn group_heading(titled: &Titled) -> f32 {
    if titled.title.is_empty() { 12.0 } else { 38.0 }
}

/// Lo que se deja libre para que una insignia no tape lo que acompaña.
pub fn badge_insets(component: &Component) -> Insets {
    let mut insets = Insets::default();

    insets.start[1] = BADGE_ROOM;
    if matches!(&component.content, Content::Badge(own) if own.place == BadgePlace::Start) {
        insets.start[0] = BADGE_ROOM;
    } else {
        insets.end[0] = BADGE_ROOM;
    }
    insets
}

pub fn tab_width(context: &Context, title: &str) -> f32 {
    let width = context.fonts_mut(|fonts| {
        fonts
            .layout_no_wrap(title.to_owned(), bold(TEXT), Color32::PLACEHOLDER)
            .size()
            .x
    });

    width.ceil() + 28.0
}

/// Lo que mide un `ContenedorDesplazable` en una dirección: lo que contiene, con un límite.
pub fn scroll_size(
    measure: &Measure<'_>,
    index: usize,
    area: &ScrollArea,
    axis: usize,
    largest: [f32; 2],
) -> Size {
    const SMALLEST: f32 = 48.0;

    let layout = Layout::new(measure);
    let child = measure.scrolled_child(index);
    let border = |axis: usize| {
        if area.has_frame {
            2.0 * SCROLL_PADDING[axis]
        } else {
            0.0
        }
    };
    let inside = child.map_or(0.0, |child| {
        let width = layout.width(child).natural;

        if axis == 0 {
            width
        } else {
            layout
                .height(child, width.min(largest[0] - border(0)))
                .natural
        }
    });
    let minimum = if area.minimum[axis] >= 0 {
        pixels(area.minimum[axis])
    } else {
        SMALLEST
    };
    let maximum = if area.maximum[axis] >= 0 {
        pixels(area.maximum[axis])
    } else {
        largest[axis]
    };

    Size::new(
        minimum + border(axis),
        inside.min(maximum).max(minimum) + border(axis),
    )
}

/// Qué sección se elige con las flechas, si alguna.
fn section_by_keys(ui: &Ui, id: Id, current: usize, count: usize) -> Option<usize> {
    keep_arrows(ui, id, Arrows::Horizontal);
    ui.input(|input| {
        if input.key_pressed(Key::ArrowRight) {
            Some((current + 1) % count)
        } else if input.key_pressed(Key::ArrowLeft) {
            Some((current + count - 1) % count)
        } else if input.key_pressed(Key::Home) {
            Some(0)
        } else if input.key_pressed(Key::End) {
            Some(count - 1)
        } else {
            None
        }
    })
}

impl Drawing<'_> {
    pub fn scroll_area(&mut self, ui: &mut Ui, index: usize, area: Rect, own: &ScrollArea) {
        let id = Self::id(index).with("zona");
        let colors = self.colors;
        let inner = if own.has_frame {
            self.frame(ui, area, colors.surface, colors.line, GROUP_CORNER);
            area.shrink(1.0)
        } else {
            area
        };
        // El margen se desplaza con lo que contiene: así nada se corta antes del borde.
        let margin = if own.has_frame {
            egui::Vec2::from(SCROLL_PADDING) - vec2(1.0, 1.0)
        } else {
            egui::Vec2::ZERO
        };
        let mut inside = ui.new_child(UiBuilder::new().scope_id(id).max_rect(inner));

        inside.set_clip_rect(inner.intersect(ui.clip_rect()));
        if !own.overlays_bars {
            inside.spacing_mut().scroll = egui::style::ScrollStyle::solid();
        }

        let Some(&child) = self
            .model
            .at(index)
            .children
            .iter()
            .find(|&&child| self.model.at(child).look.is_visible)
        else {
            return;
        };
        let can_scroll = own.policies.map(|policy| policy != ScrollPolicy::Never);
        let is_always = own.policies.contains(&ScrollPolicy::Always);
        let bar = if own.overlays_bars {
            0.0
        } else {
            inside.spacing().scroll.allocated_width()
        };
        let needed = {
            let measure = Measure::new(self.model, ui.ctx());
            let layout = Layout::new(&measure);
            let shown = inner.size() - 2.0 * margin;
            // Si no se desplaza a lo ancho, lo que contiene se acomoda.
            let width = |shown: f32| {
                if can_scroll[0] {
                    layout.width(child).minimum.max(shown)
                } else {
                    shown
                }
            };
            let height = |width: f32| layout.height(child, width).natural;
            let mut size = vec2(width(shown.x), shown.y);

            if can_scroll[1] {
                // Una barra que no flota le quita sitio.
                if height(size.x) > shown.y {
                    size.x = width(shown.x - bar);
                }
                size.y = height(size.x).max(shown.y);
            }
            size + 2.0 * margin
        };
        let output = egui::ScrollArea::new(can_scroll)
            .id_salt("desplazar")
            .auto_shrink(false)
            .scroll_bar_visibility(if is_always {
                ScrollBarVisibility::AlwaysVisible
            } else {
                ScrollBarVisibility::VisibleWhenNeeded
            })
            .scroll_source(egui::scroll_area::ScrollSource {
                drag: if own.is_kinetic {
                    egui::scroll_area::DragScroll::OnTouch
                } else {
                    egui::scroll_area::DragScroll::Never
                },
                ..egui::scroll_area::ScrollSource::ALL
            })
            .show(&mut inside, |ui| {
                let (_, content) = ui.allocate_space(needed);

                self.inside(ui, child, content.shrink2(margin));
            });

        // La rueda, si el puntero está encima.
        let wheel = if ui.rect_contains_pointer(inner) {
            ui.input(|input| {
                input
                    .events
                    .iter()
                    .filter_map(|event| match event {
                        egui::Event::MouseWheel { delta, .. } => Some(*delta),
                        _ => None,
                    })
                    .fold(egui::Vec2::ZERO, |sum, delta| sum + delta)
            })
        } else {
            egui::Vec2::ZERO
        };

        self.watch_edges(index, output.state, needed, output.inner_rect.size(), wheel);
        ui.interact(area, id.with("nombre"), Sense::hover())
            .widget_info(|| WidgetInfo::labeled(Role::ScrollView, true, &self.model.at(index).id));
    }

    /// Avisa de que un desplazamiento llegó a un borde, o intentó pasarlo.
    fn watch_edges(
        &mut self,
        index: usize,
        state: egui::scroll_area::State,
        content: egui::Vec2,
        shown: egui::Vec2,
        wheel: egui::Vec2,
    ) {
        let offset = state.clamped_offset();
        let beyond = state.overscroll();
        let last = (content - shown).max(egui::Vec2::ZERO);
        let sides = [Side::Left, Side::Right, Side::Top, Side::Bottom];
        // Sin nada que desplazar, no hay bordes que alcanzar.
        let touches = [
            last.x > 0.5 && offset.x <= 0.0,
            last.x > 0.5 && offset.x >= last.x - 0.5,
            last.y > 0.5 && offset.y <= 0.0,
            last.y > 0.5 && offset.y >= last.y - 0.5,
        ];
        let before = self.memory.edges.insert(index, touches).unwrap_or(touches);
        // Se pasa al estirar con el dedo, o al seguir girando la rueda en el borde.
        let passes = [
            beyond.x < 0.0 || (before[0] && wheel.x > 0.0),
            beyond.x > 0.0 || (before[1] && wheel.x < 0.0),
            beyond.y < 0.0 || (before[2] && wheel.y > 0.0),
            beyond.y > 0.0 || (before[3] && wheel.y < 0.0),
        ];

        for ((side, (is_there, was_there)), is_beyond) in sides
            .into_iter()
            .zip(touches.into_iter().zip(before))
            .zip(passes)
        {
            if is_there && !was_there && self.model.at(index).listens("borde_alcanzado") {
                self.act(move |model| model.reach_edge(index, side, false));
            }
            if is_beyond && self.model.at(index).listens("borde_excedido") {
                self.act(move |model| model.reach_edge(index, side, true));
            }
        }
    }

    pub fn titled(&mut self, ui: &mut Ui, index: usize, area: Rect, titled: &Titled) {
        if self.model.at(index).kind() == Kind::Group {
            let id = ui.scope_id().with("grupo");

            self.frame(
                ui,
                area,
                Color32::TRANSPARENT,
                self.colors.line,
                GROUP_CORNER,
            );
            self.write(
                ui,
                area.min + vec2(12.0, 12.0),
                Align2::LEFT_TOP,
                &titled.title,
                heading(3),
                self.colors.text,
            );
            ui.interact(area, id, Sense::hover())
                .widget_info(|| WidgetInfo::labeled(Role::Group, ui.is_enabled(), &titled.title));
            self.children(ui, index);
            return;
        }

        let bar = Rect::from_min_size(area.min, vec2(area.width(), CONTROL));
        let id = Self::id(index).with("título");

        self.own(index, id);
        if self.section_heading(ui, index, id, bar, &titled.title, titled.is_open) {
            self.act(move |model| model.toggle_title(index));
        }
        if titled.is_open {
            self.children(ui, index);
        }
    }

    /// El título de algo que se abre y se cierra. Dice si se pulsó.
    fn section_heading(
        &self,
        ui: &Ui,
        index: usize,
        id: Id,
        area: Rect,
        title: &str,
        is_open: bool,
    ) -> bool {
        let response = ui.interact(area, id, self.sense(index, Sense::click()));

        response.widget_info(|| WidgetInfo::labeled(Role::Button, ui.is_enabled(), title));
        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_expanded(is_open);
            node.add_action(if is_open {
                Action::Collapse
            } else {
                Action::Expand
            });
        });
        if response.hovered() {
            ui.painter().rect_filled(
                area,
                CONTROL_CORNER,
                self.fill_of(&response, self.colors.hovered),
            );
        }
        self.icon(
            ui,
            if is_open { "pan-down" } else { "pan-end" },
            pos2(area.min.x + 14.0, area.center().y),
            self.colors.text,
        );
        self.write(
            ui,
            pos2(area.min.x + 28.0, area.center().y),
            Align2::LEFT_CENTER,
            title,
            bold(TEXT),
            self.colors.text,
        );
        self.focus_ring(ui, area.shrink(2.0), &response, CONTROL_CORNER);
        response.clicked()
            || ui.input(|input| {
                input.num_accesskit_action_requests(id, Action::Expand) > 0
                    || input.num_accesskit_action_requests(id, Action::Collapse) > 0
            })
    }

    pub fn sections(&mut self, ui: &mut Ui, index: usize, area: Rect, sections: &Sections) {
        if sections.is_tabbed {
            self.tabs(ui, index, area, sections);
        } else {
            self.accordion(ui, index, area, sections);
        }
    }

    fn accordion(&mut self, ui: &mut Ui, index: usize, area: Rect, sections: &Sections) {
        let Some(slots) = self.placed.items.get(&index).cloned() else {
            return;
        };
        let mut slot = 0;

        self.frame(
            ui,
            area,
            Color32::TRANSPARENT,
            self.colors.line,
            GROUP_CORNER,
        );
        for (place, title) in sections.titles.iter().enumerate() {
            let [top, height] = slots[slot];
            let is_open = sections.selected == Some(place);
            let bar = Rect::from_min_size(
                pos2(area.min.x + 1.0, top + 1.0),
                vec2(area.width() - 2.0, height - 1.0),
            );
            let id = Self::id(index).with(("sección", place));

            if place > 0 {
                ui.painter().hline(
                    area.x_range(),
                    top + 0.5,
                    Stroke::new(1.0, self.colors.line),
                );
            }
            self.own(index, id);
            if self.section_heading(ui, index, id, bar, title, is_open) {
                let next = (!is_open).then_some(place);

                // Al cerrarse, el teclado no se queda dentro.
                ui.memory_mut(|memory| memory.request_focus(id));
                self.act(move |model| model.open_section(index, next));
            }
            slot += 1;
            if is_open {
                let child = self.model.at(index).children[place];

                self.component(ui, child);
                slot += 1;
            }
        }
    }

    fn tabs(&mut self, ui: &mut Ui, index: usize, area: Rect, sections: &Sections) {
        let id = Self::id(index).with("pestañas");
        let colors = self.colors;
        let bar = Rect::from_min_size(area.min, vec2(area.width(), TABS));
        let widths: Vec<_> = sections
            .titles
            .iter()
            .map(|title| tab_width(ui.ctx(), title))
            .collect();
        let count = widths.len();
        let mut chosen = None;
        let mut strip = zone(ui, id, bar, Role::TabList, &self.model.at(index).id);

        ui.painter().hline(
            bar.x_range(),
            bar.max.y - 0.5,
            Stroke::new(1.0, colors.line),
        );
        // Si no caben, se desplazan.
        egui::ScrollArea::horizontal()
            .id_salt("títulos")
            .auto_shrink(false)
            .scroll_bar_visibility(ScrollBarVisibility::AlwaysHidden)
            .show(&mut strip, |ui| {
                ui.spacing_mut().item_spacing.x = 2.0;
                ui.horizontal(|ui| {
                    for (place, (title, width)) in sections.titles.iter().zip(widths).enumerate() {
                        let is_chosen = sections.selected == Some(place);
                        let own = id.with(place);
                        let (_, tab) = ui.allocate_space(vec2(width, TABS));
                        // Sólo la elegida es una parada del tabulador.
                        let sense = if is_chosen {
                            self.sense(index, Sense::click())
                        } else {
                            Sense::CLICK
                        };
                        let response = ui.interact(tab, own, sense);

                        response
                            .widget_info(|| WidgetInfo::labeled(Role::Tab, ui.is_enabled(), title));
                        mark_selected(ui, own, is_chosen);
                        self.write(
                            ui,
                            tab.center(),
                            Align2::CENTER_CENTER,
                            title,
                            if is_chosen { bold(TEXT) } else { normal(TEXT) },
                            if is_chosen || response.hovered() {
                                colors.text
                            } else {
                                colors.soft
                            },
                        );
                        if is_chosen {
                            self.own(index, own);
                            ui.painter().hline(
                                tab.x_range(),
                                tab.max.y - 1.0,
                                Stroke::new(2.0, colors.accent_text),
                            );
                        }
                        self.focus_ring(ui, tab.shrink(4.0), &response, 3.0);
                        if response.clicked() {
                            chosen = Some(place);
                        }
                        if response.has_focus()
                            && let Some(next) = section_by_keys(ui, own, place, count)
                        {
                            chosen = Some(next);
                        }
                    }
                    if let Some(chosen) = chosen {
                        ui.memory_mut(|memory| memory.request_focus(id.with(chosen)));
                    }
                });
            });
        if let Some(chosen) = chosen.filter(|&chosen| sections.selected != Some(chosen)) {
            self.act(move |model| model.open_section(index, Some(chosen)));
        }
        if let Some(selected) = sections.selected {
            let page = self.model.at(index).children[selected];
            let title = &sections.titles[selected];
            let mut inside = zone(ui, id.with("página"), area, Role::TabPanel, title);

            self.component(&mut inside, page);
        }
    }
}
