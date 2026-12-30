//! Lo que comparten varios componentes: el foco, los fondos, los botones, las listas que flotan y los campos de un número.

use egui::accesskit::{Action, Role};
use egui::{
    Align, Align2, Color32, EventFilter, FontId, Id, Key, Layout, PointerButton, Popup, Pos2, Rect,
    Response, Sense, SetOpenCommand, Stroke, StrokeKind, TextEdit, Ui, UiBuilder, WidgetInfo, pos2,
    vec2,
};

use super::Drawing;
use crate::icons;
use crate::theme::{CONTROL, CONTROL_CORNER, ROW, TEXT, normal};

/// Cómo es un botón.
pub struct Look<'a> {
    pub text: &'a str,
    pub icon: Option<&'a str>,
    /// Lo que oye quien usa un lector de pantalla.
    pub name: &'a str,
    pub role: Role,
    pub has_frame: bool,
    /// Si abre un menú: entonces lleva una flecha.
    pub has_arrow: bool,
    /// Si es el que se pulsa con `Entrar`.
    pub is_primary: bool,
    /// Si está activado, en un botón alternable.
    pub is_active: Option<bool>,
}

impl<'a> Look<'a> {
    pub const fn new(text: &'a str) -> Self {
        Self {
            text,
            icon: None,
            name: text,
            role: Role::Button,
            has_frame: true,
            has_arrow: false,
            is_primary: false,
            is_active: None,
        }
    }

    pub const fn icon(icon: &'a str, name: &'a str) -> Self {
        Self {
            icon: Some(icon),
            name,
            has_frame: false,
            ..Self::new("")
        }
    }
}

/// Lo que ocupa la flecha de un botón que abre un menú, con lo que la separa del texto.
pub const ARROW: f32 = icons::SIZE + 6.0;

/// Lo que cambia un campo de un número.
pub enum Change {
    /// Avanza o retrocede unos pasos.
    Steps(f64),
    /// Se escribió otro. Si fue con `Entrar`, además se da por bueno.
    Typed {
        value: Option<f64>,
        is_confirmed: bool,
    },
}

/// Cómo es un campo de un número.
pub struct Number<'a> {
    pub name: &'a str,
    /// Cómo se escribe ahora.
    pub text: String,
    pub value: f64,
    pub range: [f64; 2],
    /// Si sólo admite escribir números.
    pub is_numeric: bool,
}

pub fn text_width(ui: &Ui, text: &str, font: FontId) -> f32 {
    ui.ctx().fonts_mut(|fonts| {
        fonts
            .layout_no_wrap(text.to_owned(), font, Color32::PLACEHOLDER)
            .size()
            .x
            .ceil()
    })
}

/// Si una respuesta es de pulsarlo con el teclado o con un lector de pantalla.
pub fn is_by_key(response: &Response) -> bool {
    response.clicked() && !response.clicked_by(PointerButton::Primary)
}

/// Dice al lector de pantalla si algo está elegido.
pub fn mark_selected(ui: &Ui, id: Id, is_selected: bool) {
    ui.ctx().accesskit_node_builder(id, |node| {
        node.clear_toggled();
        node.set_selected(is_selected);
    });
}

/// Las flechas que un control usa para lo suyo, y que por eso no pasan el teclado a otro.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Arrows {
    Horizontal,
    Vertical,
    Both,
}

/// Se queda con las flechas mientras tiene el teclado.
pub fn keep_arrows(ui: &Ui, id: Id, arrows: Arrows) {
    let is_new = ui.memory_mut(|memory| {
        memory.set_focus_lock_filter(
            id,
            EventFilter {
                horizontal_arrows: arrows != Arrows::Vertical,
                vertical_arrows: arrows != Arrows::Horizontal,
                ..EventFilter::default()
            },
        );
        !memory.had_focus_last_frame(id)
    });

    // egui no las reserva hasta el cuadro siguiente.
    if is_new {
        ui.ctx().request_repaint();
    }
}

/// Si una lista que flota se cierra con `Escape`: entonces el teclado vuelve a donde estaba.
pub fn is_dismissed(ui: &Ui, popup: Id) -> bool {
    Popup::is_id_open(ui.ctx(), popup) && ui.input(|input| input.key_pressed(Key::Escape))
}

/// Selecciona todo el texto de un campo.
pub fn select_all(ui: &Ui, field: Id) {
    if let Some(mut state) = TextEdit::load_state(ui.ctx(), field) {
        let start = egui::text::CCursor::new(0);
        let end = egui::text::CCursor::new(usize::MAX);

        state
            .cursor
            .set_char_range(Some(egui::text::CCursorRange::two(start, end)));
        TextEdit::store_state(ui.ctx(), field, state);
    }
}

/// Un lugar con varias cosas dentro que un lector de pantalla presenta juntas.
pub fn zone(ui: &mut Ui, id: Id, area: Rect, role: Role, name: &str) -> Ui {
    let inside = ui.new_child(
        UiBuilder::new()
            .scope_id(id)
            .max_rect(area)
            .accessibility_role(role)
            .accessibility_label(name),
    );

    ui.ctx().accesskit_node_builder(id, |node| {
        node.set_bounds(egui::accesskit::Rect {
            x0: area.min.x.into(),
            y0: area.min.y.into(),
            x1: area.max.x.into(),
            y1: area.max.y.into(),
        });
    });
    inside
}

impl Drawing<'_> {
    /// La línea alrededor de lo que tiene el teclado, si la persona lo usa.
    pub fn focus_ring(&self, ui: &Ui, area: Rect, response: &Response, corner: f32) {
        if self.memory.uses_keys && response.has_focus() {
            self.ring(ui, area, corner);
        }
    }

    /// La de un lugar donde se escribe, que siempre se ve.
    pub fn field_ring(&self, ui: &Ui, area: Rect, response: &Response, corner: f32) {
        if response.has_focus() {
            self.ring(ui, area, corner);
        }
    }

    pub fn ring(&self, ui: &Ui, area: Rect, corner: f32) {
        ui.painter().rect_stroke(
            area.expand(1.0),
            corner + 1.0,
            Stroke::new(2.0, self.colors.accent_text),
            StrokeKind::Outside,
        );
    }

    /// El fondo de un control, según lo que hace el puntero.
    pub fn fill_of(&self, response: &Response, base: Color32) -> Color32 {
        if response.is_pointer_button_down_on() {
            self.colors.pressed
        } else if response.hovered() {
            self.colors.hovered
        } else {
            base
        }
    }

    pub fn frame(&self, ui: &Ui, area: Rect, fill: Color32, border: Color32, corner: f32) {
        ui.painter().rect(
            area,
            corner,
            fill,
            Stroke::new(1.0, border),
            StrokeKind::Inside,
        );
    }

    pub fn icon(&self, ui: &Ui, name: &str, center: Pos2, color: Color32) {
        icons::draw(ui.painter(), name, center, icons::SIZE, color);
    }

    /// Un botón.
    pub fn push_button(
        &self,
        ui: &Ui,
        id: Id,
        area: Rect,
        sense: Sense,
        look: &Look<'_>,
    ) -> Response {
        let response = ui.interact(area, id, sense);
        let is_enabled = ui.is_enabled();

        response.widget_info(|| match look.is_active {
            Some(is_active) => WidgetInfo::selected(look.role, is_enabled, is_active, look.name),
            None => WidgetInfo::labeled(look.role, is_enabled, look.name),
        });

        let colors = self.colors;
        let (fill, border, color) = if look.is_primary {
            let fill = if response.hovered() {
                colors.accent_hovered
            } else {
                colors.accent
            };

            (fill, fill, colors.on_accent)
        } else if look.is_active == Some(true) {
            (colors.selected, colors.accent_text, colors.text)
        } else if look.has_frame {
            (
                self.fill_of(&response, colors.surface),
                colors.border,
                colors.text,
            )
        } else {
            let clear = Color32::TRANSPARENT;

            (self.fill_of(&response, clear), clear, colors.text)
        };

        self.frame(ui, area, fill, border, CONTROL_CORNER);

        // Un icono, un texto y una flecha van juntos y centrados.
        let gap = if look.icon.is_some() && !look.text.is_empty() {
            7.0
        } else {
            0.0
        };
        let icon = if look.icon.is_some() {
            icons::SIZE
        } else {
            0.0
        };
        let arrow = if look.has_arrow { ARROW } else { 0.0 };
        let width = icon + gap + text_width(ui, look.text, normal(TEXT)) + arrow;
        let start = area.center().x - width / 2.0;

        if look.has_arrow {
            self.icon(
                ui,
                "pan-down",
                pos2(start + width - icons::SIZE / 2.0, area.center().y),
                color,
            );
        }

        if let Some(name) = look.icon {
            self.icon(
                ui,
                name,
                pos2(start + icons::SIZE / 2.0, area.center().y),
                color,
            );
        }
        self.write(
            ui,
            pos2(start + icon + gap, area.center().y),
            Align2::LEFT_CENTER,
            look.text,
            normal(TEXT),
            color,
        );
        self.focus_ring(ui, area, &response, CONTROL_CORNER);
        response
    }

    /// Una fila de algo que flota o de una lista.
    pub fn option(
        &self,
        ui: &mut Ui,
        id: Id,
        width: f32,
        role: Role,
        text: &str,
        is_selected: bool,
    ) -> Response {
        let (_, area) = ui.allocate_space(vec2(width, ROW));
        let response = ui.interact(area, id, Sense::click());
        let is_enabled = ui.is_enabled();

        response.widget_info(|| WidgetInfo::labeled(role, is_enabled, text));
        if role == Role::ListBoxOption {
            mark_selected(ui, id, is_selected);
        }

        let fill = if is_selected {
            self.colors.selected
        } else {
            self.fill_of(&response, Color32::TRANSPARENT)
        };

        ui.painter().rect_filled(area, 3.0, fill);
        self.write(
            ui,
            area.left_center() + vec2(10.0, 0.0),
            Align2::LEFT_CENTER,
            text,
            normal(TEXT),
            self.colors.text,
        );
        self.focus_ring(ui, area.shrink(3.0), &response, 2.0);
        response
    }

    /// Una lista que flota debajo de un botón. Da la opción que se elige.
    pub fn floating_list(
        &self,
        ui: &Ui,
        response: &Response,
        options: &[String],
        selected: Option<usize>,
        role: Role,
        open: Option<SetOpenCommand>,
    ) -> Option<usize> {
        let mut chosen = None;
        let widest = options
            .iter()
            .map(|option| text_width(ui, option, normal(TEXT)) + 20.0)
            .fold(response.rect.width() - 10.0, f32::max)
            .min(self.window.width() - 24.0);

        // Pulsarlo la abre y la cierra.
        let open = open.or_else(|| response.clicked().then_some(SetOpenCommand::Toggle));

        let is_dismissed = is_dismissed(ui, Popup::default_response_id(response));

        Popup::menu(response).open_memory(open).gap(4.0).show(|ui| {
            ui.spacing_mut().item_spacing.y = 0.0;
            egui::ScrollArea::vertical()
                .max_height((self.window.height() - 24.0).clamp(ROW, 320.0))
                .show(ui, |ui| {
                    let ids: Vec<_> = (0..options.len())
                        .map(|index| response.id.with(("opción", index)))
                        .collect();

                    for (index, option) in options.iter().enumerate() {
                        let own = self.option(
                            ui,
                            ids[index],
                            widest,
                            role,
                            option,
                            selected == Some(index),
                        );

                        if own.gained_focus() {
                            own.scroll_to_me(None);
                        }
                        if own.clicked() {
                            chosen = Some(index);
                            ui.close();
                        }
                    }
                    move_between(ui, &ids, selected);
                });
        });
        if chosen.is_some() || is_dismissed {
            // El teclado vuelve a donde estaba.
            response.request_focus();
        }
        chosen
    }

    /// Un campo de una línea, sin su borde. Da la respuesta y si se pulsó `Entrar`.
    pub fn line_editor(
        &self,
        ui: &mut Ui,
        id: Id,
        area: Rect,
        edit: impl for<'t> FnOnce(TextEdit<'t>) -> TextEdit<'t>,
        text: &mut dyn egui::TextBuffer,
    ) -> (Response, bool) {
        let mut inside = ui.new_child(
            UiBuilder::new()
                .max_rect(area)
                .layout(Layout::left_to_right(Align::Center)),
        );

        inside.set_clip_rect(area.intersect(ui.clip_rect()));

        let has_enter = inside.memory(|memory| memory.has_focus(id))
            && inside.input(|input| input.key_pressed(Key::Enter));
        let response = inside.add(edit(
            TextEdit::singleline(text)
                .id(id)
                .frame(egui::Frame::NONE)
                .margin(egui::Margin::ZERO)
                .desired_width(f32::INFINITY)
                .min_size(vec2(0.0, area.height()))
                .align(Align2::LEFT_CENTER),
        ));

        // Al llegar con el teclado, lo que se escribe sustituye a lo que había.
        if response.gained_focus() && self.memory.uses_keys {
            select_all(ui, id);
        }
        // `Entrar` no saca del campo.
        if has_enter {
            response.request_focus();
        }
        (response, has_enter)
    }

    /// Un campo con un número y dos botones para cambiarlo. Da lo que cambia.
    pub fn number(
        &mut self,
        ui: &mut Ui,
        index: usize,
        id: Id,
        area: Rect,
        own: &Number<'_>,
    ) -> Vec<Change> {
        const BUTTON: f32 = 30.0;

        let mut changes = Vec::new();

        self.own(index, id);
        self.frame(
            ui,
            area,
            self.colors.surface,
            self.colors.border,
            CONTROL_CORNER,
        );

        let text_area = Rect::from_min_max(
            area.min + vec2(10.0, 0.0),
            pos2(area.max.x - 2.0 * BUTTON - 2.0, area.max.y),
        );
        // Mientras se escribe, lo que hay es un borrador.
        let mut draft = self
            .memory
            .drafts
            .get(&id)
            .cloned()
            .unwrap_or_else(|| own.text.clone());
        let (response, has_enter) = self.line_editor(ui, id, text_area, |edit| edit, &mut draft);

        if response.changed() {
            if own.is_numeric {
                draft
                    .retain(|character| character.is_ascii_digit() || "+-.,eE".contains(character));
            }
            self.memory.drafts.insert(id, draft.clone());
        }

        let has_focus = response.has_focus();
        let (up, down, page_up, page_down) = ui.input(|input| {
            let own = |action| input.num_accesskit_action_requests(id, action) > 0;
            let key = |key| has_focus && input.key_pressed(key);

            (
                key(Key::ArrowUp) || own(Action::Increment),
                key(Key::ArrowDown) || own(Action::Decrement),
                key(Key::PageUp),
                key(Key::PageDown),
            )
        });
        let mut steps = 0.0;

        for (is_pressed, step) in [(up, 1.0), (down, -1.0), (page_up, 10.0), (page_down, -10.0)] {
            if is_pressed {
                steps += step;
            }
        }
        for (place, (icon, step, verb)) in [
            ("list-remove", -1.0, "Restar a"),
            ("list-add", 1.0, "Sumar a"),
        ]
        .into_iter()
        .enumerate()
        {
            #[allow(clippy::cast_precision_loss, reason = "son dos")]
            let start = area.max.x - 1.0 - BUTTON * (2 - place) as f32;
            let button =
                Rect::from_min_size(pos2(start, area.min.y + 1.0), vec2(BUTTON, CONTROL - 2.0));
            let pushed = ui.interact(button, id.with(icon), Sense::CLICK);
            let name = format!("{verb} {}", own.name);

            pushed.widget_info(|| WidgetInfo::labeled(Role::Button, ui.is_enabled(), &name));
            if pushed.hovered() {
                ui.painter()
                    .rect_filled(button, 3.0, self.fill_of(&pushed, self.colors.hovered));
            }
            self.icon(
                ui,
                icon,
                button.center(),
                if pushed.hovered() {
                    self.colors.text
                } else {
                    self.colors.soft
                },
            );
            if is_held(ui, &pushed) {
                steps += step;
            }
        }

        let is_typed = self.memory.drafts.contains_key(&id);

        // Lo escrito vale al pulsar `Entrar`, al salir o al usar un paso.
        if has_enter
            || (is_typed && (response.lost_focus() || !response.has_focus() || steps != 0.0))
        {
            let typed = self.memory.drafts.remove(&id);

            changes.push(Change::Typed {
                value: typed.and_then(|text| read_number(&text)),
                is_confirmed: has_enter,
            });
        }
        if steps != 0.0 {
            changes.push(Change::Steps(steps));
        }

        let is_enabled = ui.is_enabled();

        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_role(Role::SpinButton);
            node.set_label(own.name);
            node.set_numeric_value(own.value);
            node.set_min_numeric_value(own.range[0]);
            node.set_max_numeric_value(own.range[1]);
            if is_enabled {
                node.add_action(Action::Increment);
                node.add_action(Action::Decrement);
            }
        });
        self.field_ring(ui, area, &response, CONTROL_CORNER);
        changes
    }
}

/// Lee un número escrito por una persona. La coma también separa los decimales.
fn read_number(text: &str) -> Option<f64> {
    text.trim()
        .replace(',', ".")
        .parse()
        .ok()
        .filter(|number: &f64| number.is_finite())
}

/// Si un botón cuenta en este momento: al pulsarlo y, si se mantiene, varias veces por segundo.
pub fn is_held(ui: &Ui, response: &Response) -> bool {
    const WAIT: f64 = 0.4;
    const REPEAT: f64 = 0.08;

    if response.clicked() && !response.clicked_by(PointerButton::Primary) {
        return true;
    }
    if !response.is_pointer_button_down_on() {
        return false;
    }

    let key = response.id.with("mantener");
    let time = ui.input(|input| input.time);
    let is_first = ui.input(|input| input.pointer.primary_pressed());
    let next = ui.data(|data| data.get_temp::<f64>(key));
    let counts = is_first || next.is_some_and(|next| time >= next);

    if counts {
        let wait = if is_first { WAIT } else { REPEAT };

        ui.data_mut(|data| data.insert_temp(key, time + wait));
    }
    ui.ctx().request_repaint_after_secs(0.04);
    counts
}

/// Las flechas mueven el teclado entre unas opciones, y al abrirse lo recibe la elegida o la primera.
pub fn move_between(ui: &Ui, ids: &[Id], selected: Option<usize>) {
    if ids.is_empty() {
        return;
    }

    let current = ui
        .memory(egui::Memory::focused)
        .and_then(|focused| ids.iter().position(|&id| id == focused));
    let Some(current) = current else {
        let first = selected.unwrap_or(0).min(ids.len() - 1);

        ui.memory_mut(|memory| memory.request_focus(ids[first]));
        return;
    };

    keep_arrows(ui, ids[current], Arrows::Vertical);

    let next = ui.input(|input| {
        let last = ids.len() - 1;

        if input.key_pressed(Key::ArrowDown) {
            Some(if current == last { 0 } else { current + 1 })
        } else if input.key_pressed(Key::ArrowUp) {
            Some(if current == 0 { last } else { current - 1 })
        } else if input.key_pressed(Key::Home) {
            Some(0)
        } else if input.key_pressed(Key::End) {
            Some(last)
        } else {
            None
        }
    });

    if let Some(next) = next {
        ui.memory_mut(|memory| memory.request_focus(ids[next]));
    }
}
