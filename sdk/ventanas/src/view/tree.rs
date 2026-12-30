//! `ListaJerarquica`.

use clrs_vm::gui::Tree;
use egui::accesskit::{Action, Role};
use egui::{Align2, Color32, Context, Id, Key, Rect, Sense, Ui, WidgetInfo, pos2, vec2};

use super::Drawing;
use super::pieces::{Arrows, keep_arrows, mark_selected, zone};
use crate::layout::Size;
use crate::theme::{GROUP_CORNER, INDENT, ROW, TEXT, normal};

/// Lo que hay entre el borde y las filas.
const BORDER: f32 = 5.0;
/// Lo que ocupa la flecha de una rama, con lo que la separa del texto.
const ARROW: f32 = 23.0;

#[allow(clippy::cast_precision_loss, reason = "no hay tantos niveles")]
fn indent(depth: usize) -> f32 {
    INDENT.mul_add(depth as f32, 8.0)
}

pub fn width(context: &Context, tree: &Tree) -> Size {
    let widest = tree
        .nodes()
        .iter()
        .map(|node| {
            let text = context.fonts_mut(|fonts| {
                fonts
                    .layout_no_wrap(node.text.clone(), normal(TEXT), Color32::PLACEHOLDER)
                    .size()
                    .x
            });

            indent(node.depth) + ARROW + text + 10.0
        })
        .fold(0.0, f32::max);

    Size::new(100.0, (widest + 2.0 * BORDER).clamp(170.0, 400.0).ceil())
}

/// Lo que hacen las teclas en una fila.
enum Step {
    /// Va a otra fila y la elige.
    Go(usize),
    Open(bool),
    Activate,
}

fn step_by_keys(ui: &Ui, id: Id, tree: &Tree, shown: &[usize], place: usize) -> Option<Step> {
    const PAGE: usize = 10;

    keep_arrows(ui, id, Arrows::Both);

    let node = shown[place];
    let own = &tree.nodes()[node];
    let is_branch = !own.children.is_empty();
    let last = shown.len() - 1;
    let pressed = |key| ui.input(|input| input.modifiers.is_none() && input.key_pressed(key));

    if pressed(Key::ArrowRight) && is_branch {
        // Una rama abierta lleva a lo primero que contiene.
        Some(if tree.is_open(node) {
            Step::Go(own.children[0])
        } else {
            Step::Open(true)
        })
    } else if pressed(Key::ArrowLeft) {
        if is_branch && tree.is_open(node) {
            Some(Step::Open(false))
        } else {
            own.parent.map(Step::Go)
        }
    } else if pressed(Key::Enter) {
        Some(Step::Activate)
    } else {
        [
            (Key::ArrowDown, (place + 1).min(last)),
            (Key::ArrowUp, place.saturating_sub(1)),
            (Key::PageDown, (place + PAGE).min(last)),
            (Key::PageUp, place.saturating_sub(PAGE)),
            (Key::Home, 0),
            (Key::End, last),
        ]
        .into_iter()
        .find(|(key, _)| pressed(*key))
        .filter(|&(_, next)| next != place)
        .map(|(_, next)| Step::Go(shown[next]))
    }
}

impl Drawing<'_> {
    pub fn tree(&mut self, ui: &mut Ui, index: usize, area: Rect, tree: &Tree) {
        let id = Self::id(index).with("árbol");
        let shown = tree.visible();
        let mut inside = zone(
            ui,
            id,
            area.shrink(BORDER),
            Role::Tree,
            &self.model.at(index).id,
        );

        self.frame(
            ui,
            area,
            self.colors.surface,
            self.colors.line,
            GROUP_CORNER,
        );
        inside.spacing_mut().item_spacing.y = 0.0;

        let node_id = |node: usize| id.with(("elemento", tree.nodes()[node].key.as_str()));
        let focused = inside.memory(egui::Memory::focused);
        let at =
            focused.and_then(|focused| shown.iter().position(|&node| node_id(node) == focused));
        // El teclado entra por el elegido o por el primero.
        let entrance = at.or_else(|| {
            tree.selected()
                .and_then(|selected| shown.iter().position(|&node| node == selected))
        });

        if let Some(&node) = shown.get(entrance.unwrap_or(0)) {
            self.own(index, node_id(node));
        }

        // Al elegir desde el programa, se pone a la vista.
        let last_key = id.with("último");
        let last: Option<Option<usize>> = inside.data(|data| data.get_temp(last_key));
        let reveals = last != Some(tree.selected());

        inside.data_mut(|data| data.insert_temp(last_key, tree.selected()));

        let step = at.and_then(|place| {
            let node = shown[place];

            step_by_keys(&inside, node_id(node), tree, &shown, place).map(|step| (node, step))
        });
        let mut target = None;

        match step {
            Some((_, Step::Go(node))) => {
                target = Some(node);
                inside.memory_mut(|memory| memory.request_focus(node_id(node)));
                self.act(move |model| model.select_node(index, Some(node)));
            }
            Some((node, Step::Open(is_open))) => {
                self.act(move |model| model.set_branch(index, node, is_open));
            }
            Some((node, Step::Activate)) => {
                self.act(move |model| model.activate_node(index, node));
            }
            None => {}
        }

        egui::ScrollArea::vertical()
            .id_salt("elementos")
            .auto_shrink(false)
            .show(&mut inside, |ui| {
                let width = ui.available_width();

                #[allow(clippy::cast_precision_loss, reason = "se pierde menos de un píxel")]
                let (_, whole) = ui.allocate_space(vec2(width, ROW * shown.len() as f32));

                for (place, &node) in shown.iter().enumerate() {
                    #[allow(clippy::cast_precision_loss, reason = "se pierde menos de un píxel")]
                    let top = ROW.mul_add(place as f32, whole.min.y);
                    let own = Rect::from_min_size(pos2(whole.min.x, top), vec2(width, ROW));

                    if target == Some(node) || (reveals && tree.selected() == Some(node)) {
                        ui.scroll_to_rect(own, None);
                    }
                    if ui.is_rect_visible(own) {
                        let is_stop = place == entrance.unwrap_or(0);

                        self.tree_row(ui, index, node_id(node), own, tree, node, is_stop);
                    }
                }
            });
    }

    #[allow(clippy::too_many_arguments, reason = "son los datos de una fila")]
    fn tree_row(
        &mut self,
        ui: &Ui,
        index: usize,
        id: Id,
        area: Rect,
        tree: &Tree,
        node: usize,
        is_stop: bool,
    ) {
        let own = &tree.nodes()[node];
        let colors = self.colors;
        let is_branch = !own.children.is_empty();
        let is_open = tree.is_open(node);
        let is_chosen = tree.selected() == Some(node);
        // La que acaba de recibir el teclado también es una parada.
        let sense = if is_stop || ui.memory(|memory| memory.has_focus(id)) {
            self.sense(index, Sense::click())
        } else {
            Sense::CLICK
        };
        let response = ui.interact(area, id, sense);
        let siblings = own.parent.map_or_else(
            || {
                (0..tree.nodes().len())
                    .filter(|&other| tree.nodes()[other].parent.is_none())
                    .collect()
            },
            |parent| tree.nodes()[parent].children.clone(),
        );

        self.memory.owners.insert(id, index);
        response.widget_info(|| WidgetInfo::labeled(Role::TreeItem, ui.is_enabled(), &own.text));
        mark_selected(ui, id, is_chosen);
        ui.ctx().accesskit_node_builder(id, |builder| {
            builder.set_level(own.depth + 1);
            builder.set_position_in_set(
                siblings
                    .iter()
                    .position(|&other| other == node)
                    .map_or(1, |place| place + 1),
            );
            builder.set_size_of_set(siblings.len());
            if is_branch {
                builder.set_expanded(is_open);
                builder.add_action(if is_open {
                    Action::Collapse
                } else {
                    Action::Expand
                });
            }
        });
        ui.painter().rect_filled(
            area,
            3.0,
            if is_chosen {
                colors.selected
            } else {
                self.fill_of(&response, Color32::TRANSPARENT)
            },
        );

        let left = area.min.x + indent(own.depth);

        if is_branch {
            self.icon(
                ui,
                if is_open { "pan-down" } else { "pan-end" },
                pos2(left + 8.0, area.center().y),
                colors.text,
            );
        }
        self.write(
            ui,
            pos2(left + ARROW, area.center().y),
            Align2::LEFT_CENTER,
            &own.text,
            normal(TEXT),
            colors.text,
        );
        self.focus_ring(ui, area.shrink(3.0), &response, 2.0);

        let is_asked = ui.input(|input| {
            input.num_accesskit_action_requests(id, Action::Expand) > 0
                || input.num_accesskit_action_requests(id, Action::Collapse) > 0
        });
        let is_on_arrow = is_branch
            && response
                .interact_pointer_pos()
                .is_some_and(|place| place.x < left + 18.0);

        if response.clicked() || is_asked {
            response.request_focus();
            if (is_on_arrow && response.clicked()) || is_asked {
                self.act(move |model| model.set_branch(index, node, !is_open));
            } else {
                // `Ctrl` sobre el elegido quita la elección.
                let next =
                    (!(is_chosen && ui.input(|input| input.modifiers.command))).then_some(node);

                self.act(move |model| model.select_node(index, next));
            }
        }
        if response.double_clicked() && !is_on_arrow {
            self.act(move |model| model.activate_node(index, node));
        }
    }
}
