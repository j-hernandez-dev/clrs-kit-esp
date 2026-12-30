//! `Boton`, `BotonAlternable`, `Enlace`, `Casilla`, `BotonRadio`, `Interruptor` e `Insignia`.

use clrs_vm::gui::{Badge, BadgePlace, Button, Check, Image, ImageSource, Kind, Switch};
use egui::accesskit::Role;
use egui::{Align2, Color32, CursorIcon, Rect, Sense, Shape, Stroke, Ui, WidgetInfo, pos2, vec2};

use super::Drawing;
use super::pieces::{Look, is_by_key};
use crate::icons;
use crate::theme::{CHECK, SMALL_TEXT, TEXT, bold, normal};

impl Drawing<'_> {
    pub fn button(&mut self, ui: &mut Ui, index: usize, area: Rect, button: &Button) {
        let id = Self::id(index).with("botón");
        let component = self.model.at(index);
        // Un icono solo se lee con el nombre que le dio el programa.
        let name = if button.text.is_empty() {
            component.id.as_str()
        } else {
            button.text.as_str()
        };
        let sense = self.sense(index, Sense::click());

        self.own(index, id);

        let response = if button.link.is_some() && !button.has_frame && button.icon.is_none() {
            let response = ui
                .interact(area, id, sense)
                .on_hover_cursor(CursorIcon::PointingHand);

            response.widget_info(|| WidgetInfo::labeled(Role::Link, ui.is_enabled(), name));

            let written = self.write(
                ui,
                area.left_center(),
                Align2::LEFT_CENTER,
                &button.text,
                normal(TEXT),
                self.colors.accent_text,
            );

            ui.painter().hline(
                written.x_range(),
                written.max.y,
                Stroke::new(1.0, self.colors.accent_text),
            );
            self.focus_ring(ui, written.expand2(vec2(3.0, 1.0)), &response, 2.0);
            response
        } else {
            let look = Look {
                icon: button.icon.as_deref(),
                name,
                role: if button.link.is_some() {
                    Role::Link
                } else {
                    Role::Button
                },
                has_frame: button.has_frame,
                is_active: (component.kind() == Kind::ToggleButton).then_some(button.is_active),
                ..Look::new(&button.text)
            };

            self.push_button(ui, id, area, sense, &look)
        };

        if response.clicked() {
            let by_key = is_by_key(&response);

            self.act(move |model| model.press(index, by_key));
        }
    }

    pub fn check(&mut self, ui: &mut Ui, index: usize, area: Rect, check: &Check) {
        let id = Self::id(index).with("casilla");
        let sense = self.sense(index, Sense::click());
        let is_radio = check.group.is_some();
        let response = ui.interact(area, id, sense);
        let colors = self.colors;

        self.own(index, id);
        response.widget_info(|| {
            WidgetInfo::selected(
                if is_radio {
                    Role::RadioButton
                } else {
                    Role::CheckBox
                },
                ui.is_enabled(),
                check.is_active,
                if check.text.is_empty() {
                    &self.model.at(index).id
                } else {
                    &check.text
                },
            )
        });
        if check.is_undecided {
            ui.ctx().accesskit_node_builder(id, |node| {
                node.set_toggled(egui::accesskit::Toggled::Mixed);
            });
        }

        let mark = Rect::from_min_size(
            pos2(area.min.x, (area.center().y - CHECK / 2.0).round()),
            vec2(CHECK, CHECK),
        );
        let is_filled = check.is_active || check.is_undecided;
        let (fill, border) = if is_filled {
            (colors.accent, colors.accent)
        } else {
            (self.fill_of(&response, colors.surface), colors.border)
        };

        if is_radio {
            self.frame(ui, mark, fill, border, CHECK / 2.0);
        } else {
            self.frame(ui, mark, fill, border, 3.0);
        }
        if check.is_undecided {
            ui.painter().hline(
                mark.min.x + 4.0..=mark.max.x - 4.0,
                mark.center().y,
                Stroke::new(2.0, colors.on_accent),
            );
        } else if check.is_active && is_radio {
            ui.painter()
                .circle_filled(mark.center(), 3.5, colors.on_accent);
        } else if check.is_active {
            ui.painter().add(Shape::line(
                [[4.0, 8.8], [7.2, 12.0], [13.0, 5.4]]
                    .map(|[x, y]| mark.min + vec2(x, y))
                    .to_vec(),
                Stroke::new(2.0, colors.on_accent),
            ));
        }
        self.write(
            ui,
            pos2(mark.max.x + 8.0, area.center().y),
            Align2::LEFT_CENTER,
            &check.text,
            normal(TEXT),
            colors.text,
        );
        self.focus_ring(ui, area, &response, 3.0);
        if response.clicked() {
            let by_key = is_by_key(&response);

            self.act(move |model| model.toggle(index, by_key));
        }
    }

    pub fn switch(&mut self, ui: &mut Ui, index: usize, area: Rect, switch: &Switch) {
        let id = Self::id(index).with("interruptor");
        let sense = self.sense(index, Sense::click());
        let response = ui.interact(area, id, sense);
        let colors = self.colors;

        self.own(index, id);
        response.widget_info(|| {
            WidgetInfo::selected(
                Role::Switch,
                ui.is_enabled(),
                switch.is_active,
                &self.model.at(index).id,
            )
        });

        let body = Rect::from_center_size(area.center(), vec2(38.0, 20.0));
        let how = ui.ctx().animate_bool(id, switch.is_active);
        let (fill, border, knob) = if switch.is_active {
            (colors.accent, colors.accent, colors.on_accent)
        } else {
            (
                self.fill_of(&response, colors.surface),
                colors.border,
                colors.soft,
            )
        };

        self.frame(ui, body, fill, border, 10.0);
        ui.painter().circle_filled(
            pos2(
                egui::lerp(body.min.x + 10.0..=body.max.x - 10.0, how),
                body.center().y,
            ),
            6.0,
            knob,
        );
        self.focus_ring(ui, body, &response, 10.0);
        if response.clicked() {
            let by_key = is_by_key(&response);

            self.act(move |model| model.toggle(index, by_key));
        }
    }

    pub fn badge(&mut self, ui: &mut Ui, index: usize, area: Rect, badge: &Badge) {
        self.children(ui, index);
        if badge.text.is_empty() {
            return;
        }

        let width = super::measure::Measure::new(self.model, ui.ctx()).badge(&badge.text);
        let is_alone = !self
            .model
            .at(index)
            .children
            .iter()
            .any(|&child| self.model.at(child).look.is_visible);
        let center = if is_alone {
            area.center()
        } else {
            let y = area.min.y + 10.0;

            match badge.place {
                BadgePlace::End => pos2(area.max.x - width / 2.0, y),
                BadgePlace::Start => pos2(area.min.x + width / 2.0, y),
            }
        };
        let body = Rect::from_center_size(center, vec2(width, 20.0));

        // Un borde del color del fondo lo separa de lo que acompaña.
        if !is_alone {
            ui.painter()
                .rect_filled(body.expand(2.0), 12.0, self.colors.background);
        }
        ui.painter().rect_filled(body, 10.0, self.colors.accent);
        self.write(
            ui,
            body.center(),
            Align2::CENTER_CENTER,
            &badge.text,
            bold(SMALL_TEXT),
            self.colors.on_accent,
        );
        // Sin responder al puntero: los clics son de lo que hay debajo.
        ui.ctx()
            .accesskit_node_builder(ui.scope_id().with("distintivo"), |node| {
                node.set_role(Role::Label);
                node.set_label(badge.text.as_str());
            });
    }

    /// El dibujo o la foto de una `Imagen`.
    pub fn image(&mut self, ui: &Ui, index: usize, area: Rect, image: &Image) {
        match &image.source {
            ImageSource::Empty => {}
            ImageSource::Icon(name) => {
                let size = if image.size > 0 {
                    super::measure::pixels(image.size)
                } else {
                    icons::SIZE
                };

                icons::draw(ui.painter(), name, area.center(), size, self.colors.text);
            }
            ImageSource::File(path) => {
                let [width, height] = super::pictures::size(ui.ctx(), image);
                let body = Rect::from_center_size(area.center(), vec2(width, height));

                if let Some(texture) = self.memory.pictures.get(ui.ctx(), path, body.size()) {
                    ui.painter().image(
                        texture,
                        body,
                        Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                        Color32::WHITE,
                    );
                }
            }
        }

        let id = ui.scope_id().with("imagen");
        let name = &self.model.at(index).id;

        ui.interact(area, id, Sense::hover())
            .widget_info(|| WidgetInfo::labeled(Role::Image, true, name));
    }
}
