//! `ListaDesplegable` y `CuadroCombinado`.

use clrs_vm::gui::{ComboBox, DropDown};
use egui::accesskit::{Action, HasPopup, Role};
use egui::{
    Align2, Id, Key, Order, Popup, PopupCloseBehavior, Rect, Sense, SetOpenCommand, Ui, WidgetInfo,
    pos2, vec2,
};

use super::Drawing;
use super::pieces::{Arrows, is_by_key, is_dismissed, keep_arrows};
use super::texts::PADDING;
use crate::theme::{CONTROL_CORNER, ROW, TEXT, normal};

/// Cuántas opciones se ven a la vez.
const SHOWN: f32 = 8.0;

/// La lista abierta de un cuadro combinado.
#[derive(Debug, Default, Clone)]
pub struct OpenList {
    /// Lo que tienen que contener las opciones. Vacío, si se ven todas.
    filter: String,
    /// La señalada con las flechas.
    marked: Option<usize>,
    /// Si hay que ponerla a la vista.
    reveals: bool,
}

/// Las opciones que contienen un texto, sin distinguir mayúsculas.
fn matching(options: &[String], filter: &str) -> Vec<usize> {
    let wanted = filter.to_lowercase();

    (0..options.len())
        .filter(|&index| options[index].to_lowercase().contains(&wanted))
        .collect()
}

impl Drawing<'_> {
    pub fn drop_down(&mut self, ui: &mut Ui, index: usize, area: Rect, list: &DropDown) {
        let id = Self::id(index).with("lista");
        // Recibe el teclado diga lo que diga `enfocable`, como en la 3.0.0.
        let response = ui.interact(area, id, Sense::click());
        let colors = self.colors;
        let chosen = list.selected.map_or("", |own| list.options[own].as_str());

        self.own(index, id);
        response.widget_info(|| {
            WidgetInfo::labeled(Role::ComboBox, ui.is_enabled(), &self.model.at(index).id)
        });
        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_value(chosen);
            node.set_has_popup(HasPopup::Listbox);
        });
        self.frame(
            ui,
            area,
            self.fill_of(&response, colors.surface),
            colors.border,
            CONTROL_CORNER,
        );

        let room = if list.shows_arrow { 34.0 } else { 14.0 };
        let text_area = Rect::from_min_max(
            area.min + vec2(14.0, 0.0),
            pos2(area.max.x - room, area.max.y),
        );
        let mut inside = ui.new_child(egui::UiBuilder::new().max_rect(text_area));

        inside.set_clip_rect(text_area.intersect(ui.clip_rect()));
        self.write(
            &inside,
            text_area.left_center(),
            Align2::LEFT_CENTER,
            chosen,
            normal(TEXT),
            colors.text,
        );
        if list.shows_arrow {
            self.icon(
                ui,
                "pan-down",
                area.right_center() - vec2(20.0, 0.0),
                colors.text,
            );
        }
        self.focus_ring(ui, area, &response, CONTROL_CORNER);

        // La flecha abajo también la abre.
        let opens_down = response.has_focus()
            && !Popup::is_id_open(ui.ctx(), Popup::default_response_id(&response))
            && ui.input(|input| input.key_pressed(Key::ArrowDown));

        if is_by_key(&response) || opens_down {
            self.act(move |model| model.activate_list(index));
        }

        let open = opens_down.then_some(SetOpenCommand::Bool(true));
        let option = if list.has_search {
            self.searched_list(ui, &response, list, open)
        } else {
            self.floating_list(
                ui,
                &response,
                &list.options,
                list.selected,
                Role::ListBoxOption,
                open,
            )
        };

        if let Some(option) = option {
            self.act(move |model| model.choose(index, option));
        }
    }

    /// La lista de una desplegable que deja buscar.
    fn searched_list(
        &self,
        ui: &Ui,
        response: &egui::Response,
        list: &DropDown,
        open: Option<SetOpenCommand>,
    ) -> Option<usize> {
        let mut chosen = None;
        let key = response.id.with("búsqueda");
        let open = open.or_else(|| response.clicked().then_some(SetOpenCommand::Toggle));
        let is_dismissed = is_dismissed(ui, Popup::default_response_id(response));

        let popup = Popup::menu(response)
            .open_memory(open)
            // Pulsar en el campo no la cierra.
            .close_behavior(PopupCloseBehavior::CloseOnClickOutside)
            .gap(4.0);

        popup.show(|ui| {
            let mut filter: String = ui.data(|data| data.get_temp(key)).unwrap_or_default();
            let width = (response.rect.width() - 10.0).max(120.0);
            let (_, area) = ui.allocate_space(vec2(width, 32.0));

            self.frame(
                ui,
                area,
                self.colors.surface,
                self.colors.border,
                CONTROL_CORNER,
            );

            let field = key.with("campo");
            let (own, has_enter) = self.line_editor(
                ui,
                field,
                area.shrink2(vec2(PADDING, 0.0)),
                |edit| edit.hint_text(egui::RichText::new("Buscar").color(self.colors.soft)),
                &mut filter,
            );

            ui.ctx()
                .accesskit_node_builder(field, |node| node.set_label("Buscar"));
            // Al abrirla, ya se puede escribir.
            if ui
                .memory(egui::Memory::focused)
                .is_none_or(|focused| focused == response.id)
            {
                own.request_focus();
            }
            ui.data_mut(|data| data.insert_temp(key, filter.clone()));
            ui.spacing_mut().item_spacing.y = 0.0;

            let shown = matching(&list.options, &filter);

            egui::ScrollArea::vertical()
                .max_height(ROW * SHOWN)
                .show(ui, |ui| {
                    for &option in &shown {
                        let id = key.with(option);
                        let own = self.option(
                            ui,
                            id,
                            width,
                            Role::ListBoxOption,
                            &list.options[option],
                            list.selected == Some(option),
                        );

                        if own.clicked() || (has_enter && shown.first() == Some(&option)) {
                            chosen = Some(option);
                            ui.close();
                        }
                    }
                });
        });
        if chosen.is_some() || is_dismissed {
            ui.data_mut(|data| data.remove::<String>(key));
            response.request_focus();
        }
        chosen
    }

    pub fn combo_box(&mut self, ui: &mut Ui, index: usize, area: Rect, combo: &ComboBox) {
        const ARROW: f32 = 30.0;

        let id = Self::id(index).with("combinado");
        let colors = self.colors;
        let is_focusable = self.model.at(index).look.is_focusable;
        let mut open = self.memory.combos.remove(&index);
        let mut chosen = None;

        self.own(index, id);
        self.frame(ui, area, colors.surface, colors.border, CONTROL_CORNER);

        let has_focus = ui.memory(|memory| memory.has_focus(id));

        // Las teclas de la lista no llegan al campo.
        if has_focus {
            let shown = open
                .as_ref()
                .map(|own| matching(combo.options(), &own.filter));

            keep_arrows(ui, id, Arrows::Both);

            let take = |key| ui.input_mut(|input| input.consume_key(egui::Modifiers::NONE, key));
            let (down, up) = (take(Key::ArrowDown), take(Key::ArrowUp));

            match (&mut open, shown) {
                (Some(own), Some(shown)) => {
                    let at = own
                        .marked
                        .and_then(|marked| shown.iter().position(|&option| option == marked));

                    if down {
                        let next = at.map_or(0, |at| (at + 1).min(shown.len().saturating_sub(1)));

                        own.marked = shown.get(next).copied();
                    } else if up {
                        // Subir desde la primera vuelve a lo escrito.
                        own.marked = at.filter(|&at| at > 0).map(|at| shown[at - 1]);
                    }
                    own.reveals = down || up;
                    if own.marked.is_some() && take(Key::Enter) {
                        chosen = own.marked;
                    } else if take(Key::Escape) {
                        open = None;
                    }
                }
                _ if down => {
                    open = Some(OpenList {
                        filter: String::new(),
                        marked: combo.selected(),
                        reveals: true,
                    });
                }
                _ => {}
            }
        }

        let text_area = Rect::from_min_max(
            area.min + vec2(PADDING, 0.0),
            pos2(area.max.x - ARROW - 2.0, area.max.y),
        );
        let mut text = combo.text().to_owned();
        let hint = egui::RichText::new(combo.placeholder.as_deref().unwrap_or_default())
            .color(colors.soft);
        let (response, has_enter) = self.line_editor(
            ui,
            id,
            text_area,
            |edit| edit.hint_text(hint).interactive(is_focusable),
            &mut text,
        );
        let arrow = Rect::from_min_max(pos2(area.max.x - ARROW, area.min.y), area.max).shrink(1.0);
        // El teclado abre la lista con la flecha abajo: el botón no es otra parada del tabulador.
        let pushed = ui.interact(arrow, id.with("flecha"), Sense::CLICK);

        pushed
            .widget_info(|| WidgetInfo::labeled(Role::Button, ui.is_enabled(), "Mostrar opciones"));
        if pushed.hovered() {
            ui.painter().rect_filled(arrow, 3.0, colors.hovered);
        }
        self.icon(ui, "pan-down", arrow.center(), colors.soft);

        if text != combo.text() {
            open = (!text.is_empty()).then(|| OpenList {
                filter: text.clone(),
                ..OpenList::default()
            });
            self.act(move |model| model.type_text(index, &text));
        }
        if pushed.clicked() {
            response.request_focus();
            open = if open.is_some() {
                None
            } else {
                Some(OpenList {
                    filter: String::new(),
                    marked: combo.selected(),
                    reveals: true,
                })
            };
        }
        if has_enter && chosen.is_none() {
            open = None;
            self.act(move |model| model.confirm(index));
        }
        if let Some(own) = &mut open
            && let Some(option) = self.suggestions(ui, id, area, combo, own)
        {
            chosen = Some(option);
        }

        // Pulsar fuera, pasar a otro sitio o cambiar de ventana cierra la lista.
        let leaves = !response.has_focus() && !pushed.is_pointer_button_down_on()
            || ui.input(|input| !input.focused);

        if let Some(option) = chosen {
            open = None;
            response.request_focus();
            self.act(move |model| model.choose(index, option));
        } else if leaves && !pushed.clicked() {
            open = None;
        }

        let is_open = open.is_some();

        if let Some(own) = open {
            self.memory.combos.insert(index, own);
        }
        self.name_field(ui, index, id, combo.placeholder.as_deref());
        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_role(Role::EditableComboBox);
            node.set_has_popup(HasPopup::Listbox);
            node.set_expanded(is_open);
            node.add_action(if is_open {
                Action::Collapse
            } else {
                Action::Expand
            });
        });
        self.field_ring(ui, area, &response, CONTROL_CORNER);
    }

    /// La lista de sugerencias, que no quita el teclado al campo. Da la que se pulsa.
    fn suggestions(
        &self,
        ui: &Ui,
        id: Id,
        area: Rect,
        combo: &ComboBox,
        open: &mut OpenList,
    ) -> Option<usize> {
        let shown = matching(combo.options(), &open.filter);

        if shown.is_empty() {
            return None;
        }

        let mut chosen = None;
        #[allow(clippy::cast_precision_loss, reason = "se ven muy pocas")]
        let height = ROW * (shown.len() as f32).min(SHOWN);
        let fits_below = area.max.y + height + 14.0 <= self.window.max.y
            || area.min.y - self.window.min.y < self.window.max.y - area.max.y;
        let room = if fits_below {
            self.window.max.y - area.max.y
        } else {
            area.min.y - self.window.min.y
        } - 18.0;
        let height = height.min(room.max(ROW));
        let corner = if fits_below {
            area.left_bottom() + vec2(0.0, 4.0)
        } else {
            area.left_top() - vec2(0.0, height + 14.0)
        };

        egui::Area::new(id.with("sugerencias"))
            .order(Order::Foreground)
            .fixed_pos(corner)
            .constrain(false)
            .show(ui.ctx(), |ui| {
                egui::Frame::popup(ui.style()).show(ui, |ui| {
                    let width = area.width() - 10.0;

                    ui.spacing_mut().item_spacing.y = 0.0;
                    ui.set_width(width);
                    egui::ScrollArea::vertical()
                        .max_height(height)
                        .auto_shrink([false, true])
                        .show(ui, |ui| {
                            for option in shown {
                                let is_marked = open.marked == Some(option);
                                let (_, row) = ui.allocate_space(vec2(width, ROW));
                                // Al pulsarla, el campo conserva el teclado.
                                let own =
                                    ui.interact(row, id.with(("opción", option)), Sense::CLICK);
                                let text = &combo.options()[option];

                                own.widget_info(|| {
                                    WidgetInfo::labeled(Role::ListBoxOption, true, text)
                                });
                                super::pieces::mark_selected(ui, own.id, is_marked);
                                ui.painter().rect_filled(
                                    row,
                                    3.0,
                                    if is_marked {
                                        self.colors.selected
                                    } else {
                                        self.fill_of(&own, egui::Color32::TRANSPARENT)
                                    },
                                );
                                self.write(
                                    ui,
                                    row.left_center() + vec2(10.0, 0.0),
                                    Align2::LEFT_CENTER,
                                    text,
                                    normal(TEXT),
                                    self.colors.text,
                                );
                                if is_marked && open.reveals {
                                    own.scroll_to_me(None);
                                }
                                if own.is_pointer_button_down_on() || own.clicked() {
                                    chosen = Some(option);
                                }
                            }
                        });
                });
            });
        open.reveals = false;
        chosen
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn options_are_found_without_minding_the_case() {
        let options = ["Cuba", "México", "Cumbre"].map(str::to_owned);

        assert_eq!(matching(&options, "CU"), [0, 2]);
        assert_eq!(matching(&options, "é"), [1]);
        assert_eq!(matching(&options, ""), [0, 1, 2]);
    }
}
