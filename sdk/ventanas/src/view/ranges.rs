//! `CampoNumerico`, `Deslizador`, `BarraDesplazamiento`, `BarraProgreso` e `IndicadorCarga`.

use clrs_vm::gui::{NumberField, Orientation, Progress, Scale, Scrollbar, Side, Slider, Spinner};
use egui::accesskit::{Action, Role};
use egui::{
    Align2, Id, Key, Pos2, Rect, Response, Sense, Shape, Stroke, Ui, Vec2, WidgetInfo, pos2, vec2,
};

use super::Drawing;
use super::pieces::{Arrows, Change, Number, keep_arrows};
use crate::layout::Size;
use crate::theme::{SMALL_TEXT, TEXT, normal};

/// Lo que mide de ancho la zona donde se arrastra.
const TRACK: f32 = 24.0;
/// El botón de un deslizador.
const KNOB: f32 = 16.0;
/// El grosor de una barra de desplazamiento.
const BAR: f32 = 12.0;
/// El de una de progreso, y lo que ocupa su texto.
const PROGRESS: f32 = 6.0;
const PROGRESS_TEXT: f32 = 20.0;

/// Un número con sus decimales.
pub fn written(value: f64, decimals: i32) -> String {
    let decimals = usize::try_from(decimals).unwrap_or(0);
    let text = format!("{value:.decimals$}");

    // Un cero no tiene signo.
    if text.trim_start_matches(['-', '0', '.']).is_empty() {
        text.trim_start_matches('-').to_owned()
    } else {
        text
    }
}

pub const fn axis_of(orientation: Orientation) -> usize {
    match orientation {
        Orientation::Horizontal => 0,
        Orientation::Vertical => 1,
    }
}

/// Lo que ocupa el número de un deslizador a cada lado de una dirección.
fn value_room(slider: &Slider, text: impl Fn(&str) -> f32) -> [f32; 2] {
    if !slider.shows_value {
        return [0.0; 2];
    }

    let widest = [slider.scale.minimum(), slider.scale.maximum()]
        .map(|limit| text(&written(limit, slider.scale.decimals)))
        .into_iter()
        .fold(0.0, f32::max);

    match slider.value_side {
        Side::Left | Side::Right => [widest + 10.0, 0.0],
        Side::Top | Side::Bottom => [0.0, 20.0],
    }
}

pub fn slider_size(slider: &Slider, axis: usize, text: impl Fn(&str) -> f32) -> Size {
    let room = value_room(slider, text)[axis];

    if axis == axis_of(slider.orientation) {
        Size::new(80.0, 180.0).plus(room)
    } else {
        Size::fixed(TRACK + room)
    }
}

pub const fn bar_size(orientation: Orientation, axis: usize) -> Size {
    if axis == axis_of(orientation) {
        Size::new(60.0, 180.0)
    } else {
        Size::fixed(BAR)
    }
}

pub fn progress_size(progress: &Progress, axis: usize, text: impl Fn(&str) -> f32) -> Size {
    let shown = progress.shows_text.then(|| progress_text(progress));

    if axis == axis_of(progress.orientation) {
        let width = shown.as_deref().map_or(0.0, text);

        Size::new(80.0_f32.max(if axis == 0 { width } else { 0.0 }), 200.0)
    } else {
        Size::fixed(match (axis, shown) {
            (_, None) => PROGRESS,
            (1, Some(_)) => PROGRESS + PROGRESS_TEXT,
            (_, Some(shown)) => PROGRESS.max(text(&shown)),
        })
    }
}

fn progress_text(progress: &Progress) -> String {
    progress
        .text
        .clone()
        .unwrap_or_else(|| format!("{} %", (progress.fraction * 100.0).round()))
}

/// Dónde está un número entre otros dos, de 0 a 1.
fn portion(value: f64, minimum: f64, maximum: f64) -> f32 {
    if maximum > minimum {
        #[allow(clippy::cast_possible_truncation, reason = "va de 0 a 1")]
        (((value - minimum) / (maximum - minimum)).clamp(0.0, 1.0) as f32)
    } else {
        0.0
    }
}

/// Lo que se avanza con el teclado, en pasos. Nada, si se va a un extremo.
enum Move {
    Steps(f64),
    Start,
    End,
}

/// Las teclas que mueven algo que se desliza.
fn moved_by_keys(ui: &Ui, response: &Response, page: f64) -> Option<Move> {
    if !response.has_focus() {
        return None;
    }
    keep_arrows(ui, response.id, Arrows::Both);
    ui.input(|input| {
        [
            (Key::ArrowRight, Move::Steps(1.0)),
            (Key::ArrowUp, Move::Steps(1.0)),
            (Key::ArrowLeft, Move::Steps(-1.0)),
            (Key::ArrowDown, Move::Steps(-1.0)),
            (Key::PageUp, Move::Steps(page)),
            (Key::PageDown, Move::Steps(-page)),
            (Key::Home, Move::Start),
            (Key::End, Move::End),
        ]
        .into_iter()
        .find(|(key, _)| input.key_pressed(*key))
        .map(|(_, own)| own)
    })
}

/// Lo que se avanza con la rueda del ratón, si está encima.
fn wheel_steps(ui: &Ui, response: &Response) -> f64 {
    if !response.hovered() || !response.has_focus() {
        return 0.0;
    }

    let amount = ui.input(|input| {
        input
            .events
            .iter()
            .filter_map(|event| match event {
                egui::Event::MouseWheel { delta, .. } => Some(delta.y + delta.x),
                _ => None,
            })
            .sum::<f32>()
    });

    if amount == 0.0 {
        0.0
    } else {
        // Lo que lo contiene no se desplaza a la vez.
        ui.input_mut(|input| input.smooth_scroll_delta = Vec2::ZERO);
        f64::from(amount.signum())
    }
}

/// Lo que dice a un lector de pantalla algo que maneja un número.
fn describe(ui: &Ui, id: Id, role: Role, name: &str, value: f64, range: [f64; 2], step: f64) {
    let is_enabled = ui.is_enabled();

    ui.ctx().accesskit_node_builder(id, |node| {
        node.set_role(role);
        node.set_label(name);
        node.set_numeric_value(value);
        node.set_min_numeric_value(range[0]);
        node.set_max_numeric_value(range[1]);
        node.set_numeric_value_step(step);
        if is_enabled {
            node.add_action(Action::Increment);
            node.add_action(Action::Decrement);
        }
    });
}

/// Lo que pide un lector de pantalla, en pasos.
pub fn asked_steps(ui: &Ui, id: Id) -> f64 {
    ui.input(|input| {
        let count = |action| {
            #[allow(clippy::cast_precision_loss, reason = "son muy pocas")]
            (input.num_accesskit_action_requests(id, action) as f64)
        };

        count(Action::Increment) - count(Action::Decrement)
    })
}

impl Drawing<'_> {
    pub fn number_field(&mut self, ui: &mut Ui, index: usize, area: Rect, field: &NumberField) {
        let scale = field.scale;
        let name = self.model.at(index).id.clone();
        let own = Number {
            name: &name,
            text: written(scale.value(), scale.decimals),
            value: scale.value(),
            range: [scale.minimum(), scale.maximum()],
            is_numeric: field.is_numeric,
        };
        let id = Self::id(index).with("número");

        for change in self.number(ui, index, id, area, &own) {
            self.act(move |model| match change {
                Change::Steps(steps) => model.step(index, steps),
                Change::Typed {
                    value,
                    is_confirmed,
                } => {
                    if let Some(value) = value {
                        model.move_to(index, value);
                    }
                    if is_confirmed {
                        model.confirm(index);
                    }
                }
            });
        }
    }

    pub fn slider(&mut self, ui: &mut Ui, index: usize, area: Rect, slider: &Slider) {
        let id = Self::id(index).with("deslizador");
        let axis = axis_of(slider.orientation);
        let scale = slider.scale;
        let room = value_room(slider, |text| {
            super::pieces::text_width(ui, text, normal(TEXT))
        });
        let mut track = area;

        match slider.value_side {
            Side::Left => track.min.x += room[0],
            Side::Right => track.max.x -= room[0],
            Side::Top => track.min.y += room[1],
            Side::Bottom => track.max.y -= room[1],
        }

        let sense = self.sense(index, Sense::click_and_drag());
        let response = ui.interact(track, id, sense);
        let colors = self.colors;
        // De arriba abajo, el mínimo queda arriba, como siempre.
        let line = [track.min[axis] + KNOB / 2.0, track.max[axis] - KNOB / 2.0];
        let line = if slider.is_inverted {
            [line[1], line[0]]
        } else {
            line
        };
        let at = portion(scale.value(), scale.minimum(), scale.maximum());
        let place = |portion: f32| {
            let mut point = track.center();

            point[axis] = egui::lerp(line[0]..=line[1], portion);
            point
        };
        let knob = place(at);
        let bar = |from: Pos2, to: Pos2| {
            let mut bar = Rect::from_two_pos(from, to);

            bar.min[1 - axis] -= 2.0;
            bar.max[1 - axis] += 2.0;
            bar
        };

        self.own(index, id);
        ui.painter()
            .rect_filled(bar(place(0.0), place(1.0)), 2.0, colors.border);
        if slider.shows_origin {
            ui.painter()
                .rect_filled(bar(place(0.0), knob), 2.0, colors.accent);
        }
        ui.painter().circle(
            knob,
            KNOB / 2.0 - 1.0,
            self.fill_of(&response, colors.surface),
            Stroke::new(2.0, colors.accent_text),
        );
        if response.has_focus() {
            ui.painter().circle_stroke(
                knob,
                KNOB / 2.0 + 2.5,
                Stroke::new(2.0, colors.accent_text),
            );
        }
        if slider.shows_value {
            let text = written(scale.value(), scale.decimals);
            let (place, anchor) = match slider.value_side {
                Side::Left => (area.left_center(), Align2::LEFT_CENTER),
                Side::Right => (area.right_center(), Align2::RIGHT_CENTER),
                Side::Top if axis == 0 => (pos2(knob.x, area.min.y), Align2::CENTER_TOP),
                Side::Bottom if axis == 0 => (pos2(knob.x, area.max.y), Align2::CENTER_BOTTOM),
                Side::Top => (area.center_top(), Align2::CENTER_TOP),
                Side::Bottom => (area.center_bottom(), Align2::CENTER_BOTTOM),
            };

            self.write(ui, place, anchor, &text, normal(TEXT), colors.text);
        }

        let moved = if (response.dragged() || response.is_pointer_button_down_on())
            && let Some(pointer) = response.interact_pointer_pos()
        {
            let along = ((pointer[axis] - line[0]) / (line[1] - line[0])).clamp(0.0, 1.0);

            Some(rounded(
                scale,
                f64::from(along).mul_add(scale.maximum() - scale.minimum(), scale.minimum()),
            ))
        } else {
            let steps = asked_steps(ui, id) + wheel_steps(ui, &response);

            match moved_by_keys(ui, &response, 10.0) {
                Some(Move::Steps(own)) => Some((own + steps).mul_add(scale.step, scale.value())),
                Some(Move::Start) => Some(scale.minimum()),
                Some(Move::End) => Some(scale.maximum()),
                None if steps != 0.0 => Some(steps.mul_add(scale.step, scale.value())),
                None => None,
            }
        };

        if response.clicked() || response.drag_started() {
            response.request_focus();
        }
        if let Some(value) = moved {
            self.act(move |model| model.move_to(index, value));
        }
        describe(
            ui,
            id,
            Role::Slider,
            &self.model.at(index).id,
            scale.value(),
            [scale.minimum(), scale.maximum()],
            scale.step,
        );
    }

    pub fn scrollbar(&mut self, ui: &mut Ui, index: usize, area: Rect, bar: &Scrollbar) {
        let id = Self::id(index).with("barra");
        let axis = axis_of(bar.orientation);
        let sense = self.sense(index, Sense::click_and_drag());
        let response = ui.interact(area, id, sense);
        let colors = self.colors;
        let length = area.size()[axis];
        #[allow(clippy::cast_possible_truncation, reason = "va de 0 a 1")]
        let seen = (bar.page / (bar.maximum() - bar.minimum() + bar.page)) as f32;
        let knob_length = (length * seen).clamp(24.0_f32.min(length), length);
        let at = portion(bar.value(), bar.minimum(), bar.maximum());
        let mut knob = area.shrink(2.0);

        knob.min[axis] = area.min[axis] + (length - knob_length) * at;
        knob.max[axis] = knob.min[axis] + knob_length;

        self.own(index, id);
        ui.painter().rect_filled(area, BAR / 2.0, colors.hovered);
        ui.painter().rect_filled(
            knob,
            (BAR - 4.0) / 2.0,
            if response.hovered() || response.dragged() {
                colors.soft
            } else {
                colors.border
            },
        );
        self.focus_ring(ui, area, &response, BAR / 2.0);

        // Se recuerda por dónde se tomó, para que no salte al empezar.
        let grip = id.with("agarre");
        let moved = if response.is_pointer_button_down_on()
            && let Some(pointer) = response.interact_pointer_pos()
        {
            let start = ui.input(|input| input.pointer.primary_pressed());

            if start {
                let grabbed = if knob.contains(pointer) {
                    pointer[axis] - knob.min[axis]
                } else {
                    knob_length / 2.0
                };

                ui.data_mut(|data| data.insert_temp(grip, grabbed));
            }

            let grabbed = ui
                .data(|data| data.get_temp(grip))
                .unwrap_or(knob_length / 2.0);
            let free = (length - knob_length).max(1.0);
            let along = ((pointer[axis] - grabbed - area.min[axis]) / free).clamp(0.0, 1.0);

            Some(f64::from(along).mul_add(bar.maximum() - bar.minimum(), bar.minimum()))
        } else {
            let steps = asked_steps(ui, id) - wheel_steps(ui, &response);
            let page = bar.page / bar.step;

            match moved_by_keys(ui, &response, page) {
                // En una vertical, hacia abajo se avanza.
                Some(Move::Steps(own)) => {
                    let is_vertical_key = ui.input(|input| {
                        [Key::ArrowUp, Key::ArrowDown, Key::PageUp, Key::PageDown]
                            .into_iter()
                            .any(|key| input.key_pressed(key))
                    });
                    let own = if is_vertical_key { -own } else { own };

                    Some(own.mul_add(bar.step, bar.value()))
                }
                Some(Move::Start) => Some(bar.minimum()),
                Some(Move::End) => Some(bar.maximum()),
                None if steps != 0.0 => Some(steps.mul_add(bar.step, bar.value())),
                None => None,
            }
        };

        if response.clicked() || response.drag_started() {
            response.request_focus();
        }
        if let Some(value) = moved {
            self.act(move |model| model.move_to(index, value));
        }
        describe(
            ui,
            id,
            Role::ScrollBar,
            &self.model.at(index).id,
            bar.value(),
            [bar.minimum(), bar.maximum()],
            bar.step,
        );
    }

    pub fn progress(&self, ui: &Ui, index: usize, area: Rect, progress: &Progress) {
        let axis = axis_of(progress.orientation);
        let colors = self.colors;
        let mut body = area;

        if progress.shows_text && axis == 0 {
            self.write(
                ui,
                area.center_top(),
                Align2::CENTER_TOP,
                &progress_text(progress),
                normal(SMALL_TEXT),
                colors.soft,
            );
            body.min.y = area.max.y - PROGRESS;
        }

        // Si sobra sitio, va en medio.
        let extra = (body.size()[1 - axis] - PROGRESS) / 2.0;

        body.min[1 - axis] += extra;
        body.max[1 - axis] -= extra;
        ui.painter().rect_filled(body, 3.0, colors.pressed);

        let length = body.size()[axis];
        #[allow(clippy::cast_possible_truncation, reason = "va de 0 a 1")]
        let (from, to) = progress
            .pulses
            .map_or((0.0, progress.fraction as f32), |pulses| {
                // Sin saber cuánto falta, un tramo va de un lado a otro.
                const PART: f64 = 0.2;
                let way = (f64::from(pulses) * progress.pulse_step).rem_euclid(2.0);
                let at = if way > 1.0 { 2.0 - way } else { way } * (1.0 - PART);

                (at as f32, (at + PART) as f32)
            });
        let (from, to) = if progress.is_inverted {
            (1.0 - to, 1.0 - from)
        } else {
            (from, to)
        };
        let mut done = body;

        done.min[axis] = length.mul_add(from, body.min[axis]);
        done.max[axis] = length.mul_add(to, body.min[axis]);
        if done.size()[axis] > 0.0 {
            ui.painter().rect_filled(done, 3.0, colors.accent);
        }
        if progress.shows_text && axis == 1 {
            self.write(
                ui,
                area.center(),
                Align2::CENTER_CENTER,
                &progress_text(progress),
                normal(SMALL_TEXT),
                colors.text,
            );
        }

        let id = ui.scope_id().with("progreso");

        ui.interact(area, id, Sense::hover()).widget_info(|| {
            WidgetInfo::labeled(
                Role::ProgressIndicator,
                true,
                progress.text.as_deref().unwrap_or(&self.model.at(index).id),
            )
        });
        if progress.pulses.is_none() {
            ui.ctx().accesskit_node_builder(id, |node| {
                node.set_numeric_value(progress.fraction * 100.0);
                node.set_min_numeric_value(0.0);
                node.set_max_numeric_value(100.0);
            });
        }
    }

    pub fn spinner(&self, ui: &Ui, area: Rect, spinner: &Spinner) {
        const RADIUS: f32 = 9.0;

        if !spinner.is_active {
            return;
        }

        let is_calm = ui.style().animation_time == 0.0;
        let turn = if is_calm { 3.0 } else { 0.9 };
        #[allow(clippy::cast_possible_truncation, reason = "es una fracción de vuelta")]
        let start = ((ui.input(|input| input.time) / turn).fract() as f32) * std::f32::consts::TAU;
        let center = area.center();
        let points = (0..=8_u8)
            .map(|step| {
                let angle = f32::from(step).mul_add(std::f32::consts::FRAC_PI_2 / 8.0, start);

                center + RADIUS * vec2(angle.cos(), angle.sin())
            })
            .collect();

        ui.painter()
            .circle_stroke(center, RADIUS, Stroke::new(2.0, self.colors.pressed));
        ui.painter().add(Shape::line(
            points,
            Stroke::new(2.0, self.colors.accent_text),
        ));
        ui.ctx()
            .request_repaint_after_secs(if is_calm { 0.1 } else { 0.016 });
        ui.interact(area, ui.scope_id().with("carga"), Sense::hover())
            .widget_info(|| WidgetInfo::labeled(Role::ProgressIndicator, true, "Cargando"));
    }

    pub fn separator(&self, ui: &Ui, area: Rect, separator: &clrs_vm::gui::Separator) {
        let line = Stroke::new(1.0, self.colors.line);

        match separator.orientation {
            Orientation::Horizontal => {
                ui.painter()
                    .hline(area.x_range(), area.center().y.floor() + 0.5, line);
            }
            Orientation::Vertical => {
                ui.painter()
                    .vline(area.center().x.floor() + 0.5, area.y_range(), line);
            }
        }
    }
}

/// Un número con los decimales que enseña el deslizador.
fn rounded(scale: Scale, value: f64) -> f64 {
    let power = 10.0_f64.powi(scale.decimals.min(15));

    (value * power).round() / power
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_is_written_with_its_decimals() {
        assert_eq!(written(3.0, 0), "3");
        assert_eq!(written(2.5, 2), "2.50");
        assert_eq!(written(-0.001, 2), "0.00");
        assert_eq!(written(-1.0, 0), "-1");
    }
}
