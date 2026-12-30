//! `Etiqueta`, `Encabezado`, `CampoEntrada`, `CampoContrasena` y `AreaTexto`.

use std::sync::Arc;

use clrs_vm::gui::{Ellipsis, Entry, Heading, Justification, Label, TextArea, Wrap};
use egui::accesskit::Role;
use egui::text::{LayoutJob, TextWrapping};
use egui::{
    Align, Color32, Context, FocusDirection, FontId, Galley, Key, Modifiers, Rect, Sense, TextEdit,
    Ui, UiBuilder, WidgetInfo, pos2, vec2,
};

use super::Drawing;
use super::pieces::Look;
use crate::theme::{CONTROL_CORNER, TEXT, heading, monospace, normal};

/// Lo que se deja libre a los lados de un campo.
pub const PADDING: f32 = 10.0;

pub fn font_of(area: &TextArea) -> FontId {
    if area.is_monospaced {
        monospace()
    } else {
        normal(TEXT)
    }
}

/// El texto de una etiqueta en ese ancho.
pub fn label_galley(context: &Context, label: &Label, width: f32) -> Arc<Galley> {
    let by_character = label.wrap == Wrap::Character;
    let mut job = LayoutJob::simple(
        shortened(context, label, width),
        normal(TEXT),
        Color32::PLACEHOLDER,
        width,
    );

    job.wrap = if label.wraps {
        TextWrapping {
            max_width: width,
            break_anywhere: by_character,
            ..TextWrapping::default()
        }
    } else if label.ellipsis == Ellipsis::End {
        TextWrapping::truncate_at_width(width)
    } else {
        TextWrapping::no_max_width()
    };
    job.halign = match label.justification {
        Justification::Left | Justification::Fill => Align::Min,
        Justification::Center => Align::Center,
        Justification::Right => Align::Max,
    };
    job.justify = label.justification == Justification::Fill && label.wraps;
    context.fonts_mut(|fonts| fonts.layout_job(job))
}

/// El texto de una etiqueta, sin lo que sobra al principio o en medio si no cabe y se recorta por ahí.
fn shortened(context: &Context, label: &Label, width: f32) -> String {
    let fits = |text: &str| {
        context.fonts_mut(|fonts| {
            fonts
                .layout_no_wrap(text.to_owned(), normal(TEXT), Color32::PLACEHOLDER)
                .size()
                .x
                <= width + 1.0
        })
    };

    if label.wraps
        || !matches!(label.ellipsis, Ellipsis::Start | Ellipsis::Middle)
        || fits(&label.text)
    {
        return label.text.clone();
    }

    let characters: Vec<_> = label.text.chars().collect();
    let written = |kept: usize| -> String {
        let before = if label.ellipsis == Ellipsis::Start {
            0
        } else {
            kept.div_ceil(2)
        };
        let after = characters.len() - (kept - before);

        characters[..before]
            .iter()
            .chain(&['…'])
            .chain(&characters[after..])
            .collect()
    };
    // Cuántos caracteres caben, buscando por mitades.
    let (mut least, mut most) = (0, characters.len());

    while least + 1 < most {
        let middle = usize::midpoint(least, most);

        if fits(&written(middle)) {
            least = middle;
        } else {
            most = middle;
        }
    }
    written(least)
}

impl Drawing<'_> {
    pub fn label(&mut self, ui: &mut Ui, index: usize, area: Rect, label: &Label) {
        let galley = label_galley(ui.ctx(), label, area.width());
        // Si una línea va centrada o a la derecha, su texto empieza a contar desde ahí.
        let x = match label.justification {
            Justification::Left | Justification::Fill => area.min.x,
            Justification::Center => area.center().x,
            Justification::Right => area.max.x,
        };
        let place = pos2(x, area.center().y - galley.size().y / 2.0);
        let id = Self::id(index).with("texto");

        if label.is_selectable && self.model.at(index).look.is_focusable {
            // Un campo que no se puede cambiar: se selecciona y se copia, también con el teclado.
            let mut inside = ui.new_child(UiBuilder::new().max_rect(area));
            let mut text = label.text.as_str();
            let response = inside.add(
                TextEdit::multiline(&mut text)
                    .id(id)
                    .frame(egui::Frame::NONE)
                    .margin(egui::Margin::ZERO)
                    .desired_rows(1)
                    .desired_width(if label.wraps {
                        area.width()
                    } else {
                        f32::INFINITY
                    }),
            );

            self.own(index, id);
            self.focus_ring(ui, area, &response, 2.0);
            return;
        }

        let response = ui.interact(area, id, Sense::hover());

        response.widget_info(|| WidgetInfo::labeled(Role::Label, ui.is_enabled(), &label.text));
        ui.painter().galley(place, galley, self.colors.text);
    }

    pub fn heading(&self, ui: &Ui, area: Rect, own: &Heading) {
        let galley = ui.ctx().fonts_mut(|fonts| {
            fonts.layout(
                own.text.clone(),
                heading(own.level),
                self.colors.text,
                area.width(),
            )
        });
        let id = ui.scope_id().with("texto");
        let response = ui.interact(area, id, Sense::hover());

        response.widget_info(|| WidgetInfo::labeled(Role::Heading, ui.is_enabled(), &own.text));
        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_level(usize::try_from(own.level).unwrap_or(1));
        });
        ui.painter().galley(
            pos2(area.min.x, area.center().y - galley.size().y / 2.0),
            galley,
            self.colors.text,
        );
    }

    pub fn entry(&mut self, ui: &mut Ui, index: usize, area: Rect, entry: &Entry) {
        const EYE: f32 = 30.0;

        let id = Self::id(index).with("campo");
        let shown_id = id.with("se ve");
        let is_revealed = entry.is_password
            && entry.can_reveal
            && ui.data(|data| data.get_temp(shown_id).unwrap_or(false));
        let mut text_area = area.shrink2(vec2(PADDING, 0.0));

        self.own(index, id);
        if entry.has_frame {
            self.frame(
                ui,
                area,
                self.colors.surface,
                self.colors.border,
                CONTROL_CORNER,
            );
        }
        if entry.can_reveal {
            let eye = Rect::from_min_max(pos2(area.max.x - EYE, area.min.y), area.max).shrink(1.0);
            let look = Look::icon(
                if is_revealed {
                    "view-conceal"
                } else {
                    "view-reveal"
                },
                if is_revealed {
                    "Ocultar lo escrito"
                } else {
                    "Mostrar lo escrito"
                },
            );

            text_area.max.x -= EYE - 6.0;
            if self
                .push_button(ui, id.with("ver"), eye, Sense::CLICK, &look)
                .clicked()
            {
                ui.data_mut(|data| data.insert_temp(shown_id, !is_revealed));
            }
        }

        let mut text = entry.text().to_owned();
        let mut fixed = entry.text();
        let hint = egui::RichText::new(entry.placeholder.as_deref().unwrap_or_default())
            .color(self.colors.soft);
        let align = if entry.alignment < 0.34 {
            Align::Min
        } else if entry.alignment < 0.67 {
            Align::Center
        } else {
            Align::Max
        };
        let hides = entry.is_password && !is_revealed;
        let capacity = entry.capacity();
        // Lo que no se puede cambiar se puede seleccionar y copiar.
        let buffer: &mut dyn egui::TextBuffer = if entry.is_editable {
            &mut text
        } else {
            &mut fixed
        };
        let (response, has_enter) = self.line_editor(
            ui,
            id,
            text_area,
            |edit| {
                edit.password(hides)
                    .char_limit(capacity)
                    .align(egui::Align2([align, Align::Center]))
                    .hint_text(hint)
            },
            buffer,
        );

        if text != entry.text() {
            let text = text.clone();

            self.act(move |model| model.type_text(index, &text));
        }
        if has_enter {
            self.act(move |model| model.confirm(index));
        }
        self.name_field(ui, index, id, entry.placeholder.as_deref());
        self.field_ring(ui, area, &response, CONTROL_CORNER);
    }

    /// Cómo se llama un campo para un lector de pantalla: su marcador o, si no tiene, su identificador.
    pub fn name_field(&self, ui: &Ui, index: usize, id: egui::Id, placeholder: Option<&str>) {
        let name = placeholder
            .filter(|text| !text.is_empty())
            .unwrap_or(&self.model.at(index).id)
            .to_owned();

        ui.ctx()
            .accesskit_node_builder(id, |node| node.set_label(name));
    }

    pub fn text_area(&mut self, ui: &mut Ui, index: usize, area: Rect, own: &TextArea) {
        let id = Self::id(index).with("área");
        let mut text = own.text.clone();
        let mut fixed = own.text.as_str();
        let font = font_of(own);
        let wraps = own.wrap != Wrap::None;
        let by_character = own.wrap == Wrap::Character;

        self.own(index, id);
        // Aunque el tabulador escriba, con `Ctrl` o con `Mayús` sale del área.
        if ui.memory(|memory| memory.has_focus(id)) {
            let direction = ui.input_mut(|input| {
                if input.consume_key(Modifiers::CTRL | Modifiers::SHIFT, Key::Tab)
                    || input.consume_key(Modifiers::SHIFT, Key::Tab)
                {
                    Some(FocusDirection::Previous)
                } else if input.consume_key(Modifiers::CTRL, Key::Tab) {
                    Some(FocusDirection::Next)
                } else {
                    None
                }
            });

            if let Some(direction) = direction {
                ui.memory_mut(|memory| memory.move_focus(direction));
                ui.ctx().request_repaint();
            }
        }
        self.frame(
            ui,
            area,
            self.colors.surface,
            self.colors.border,
            CONTROL_CORNER,
        );

        let inner = area.shrink(1.0);
        let mut inside = ui.new_child(UiBuilder::new().max_rect(inner));

        inside.set_clip_rect(inner.intersect(ui.clip_rect()));
        if !own.shows_cursor {
            inside.visuals_mut().text_cursor.stroke.color = Color32::TRANSPARENT;
        }
        if own.overwrites && own.is_editable {
            select_next(&inside, id, &own.text);
        }

        let mut layouter = |ui: &Ui, text: &dyn egui::TextBuffer, width: f32| {
            let mut job = LayoutJob::simple(
                text.as_str().to_owned(),
                font.clone(),
                self.colors.text,
                if wraps { width } else { f32::INFINITY },
            );

            job.wrap.break_anywhere = by_character;
            ui.fonts_mut(|fonts| fonts.layout_job(job))
        };
        let output = egui::ScrollArea::new([!wraps, true])
            .id_salt(id)
            .auto_shrink(false)
            .show(&mut inside, |ui| {
                let buffer: &mut dyn egui::TextBuffer = if own.is_editable {
                    &mut text
                } else {
                    &mut fixed
                };

                ui.add(
                    TextEdit::multiline(buffer)
                        .id(id)
                        .font(font_of(own))
                        .layouter(&mut layouter)
                        .frame(egui::Frame::NONE.inner_margin(egui::Margin::symmetric(9, 7)))
                        .lock_focus(own.accepts_tab && own.is_editable)
                        .desired_width(if wraps {
                            ui.available_width()
                        } else {
                            f32::INFINITY
                        })
                        .min_size(ui.available_size()),
                )
            });
        let response = output.inner;

        if text != own.text {
            self.act(move |model| model.type_text(index, &text));
        }
        self.name_field(ui, index, id, None);
        self.field_ring(ui, area, &response, CONTROL_CORNER);
    }
}

/// Antes de escribir una letra, selecciona la que hay delante del cursor: así la reemplaza.
fn select_next(ui: &Ui, id: egui::Id, text: &str) {
    let writes = ui.memory(|memory| memory.has_focus(id))
        && ui.input(|input| {
            input
                .events
                .iter()
                .any(|event| matches!(event, egui::Event::Text(_)))
                && !input.key_down(Key::Enter)
        });
    let Some(mut state) = writes.then(|| TextEdit::load_state(ui.ctx(), id)).flatten() else {
        return;
    };
    let Some(range) = state.cursor.char_range() else {
        return;
    };
    let at = range.primary;

    if range.is_empty()
        && text
            .chars()
            .nth(at.index.into())
            .is_some_and(|next| next != '\n')
    {
        let mut end = at;

        end.index += 1;
        state
            .cursor
            .set_char_range(Some(egui::text::CCursorRange::two(at, end)));
        TextEdit::store_state(ui.ctx(), id, state);
    }
}
