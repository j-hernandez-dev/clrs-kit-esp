//! `Medidor`.

use clrs_vm::gui::{Level, Meter};
use egui::accesskit::Role;
use egui::{Align2, Color32, Rect, Sense, Stroke, Ui, WidgetInfo, pos2, vec2};

use super::Drawing;
use super::ranges::axis_of;
use crate::icons;
use crate::layout::Size;
use crate::theme::{TEXT, normal};

/// El grosor de su barra, y lo que sobresalen las marcas de sus límites.
const THICKNESS: f32 = 10.0;
const MARK: f32 = 2.0;
/// Lo que mide de alto uno horizontal.
const HEIGHT: f32 = 24.0;
/// Lo que ocupa el aviso, con lo que lo separa de la barra.
const NOTICE: f32 = icons::SIZE + 9.0;
/// Lo que separa la barra del texto, y lo que ocupa éste como mínimo: así no se mueve la barra al cambiar un número.
const GAP: f32 = 9.0;
const SMALLEST_TEXT: f32 = 36.0;
/// Lo que ocupa el texto debajo de uno vertical.
const TEXT_BELOW: f32 = 22.0;

/// Lo que ocupan, antes y después de la barra, el aviso y el texto.
fn rooms(meter: &Meter, axis: usize, text: impl Fn(&str) -> f32) -> [f32; 2] {
    // El sitio del aviso se guarda siempre que pueda hacer falta.
    let notice = if meter.limits().next().is_some() {
        NOTICE
    } else {
        0.0
    };
    let shown = if !meter.shows_text {
        0.0
    } else if axis == 0 {
        GAP + text(&meter.shown_text()).max(SMALLEST_TEXT)
    } else {
        TEXT_BELOW
    };

    [notice, shown]
}

pub fn size(meter: &Meter, axis: usize, text: impl Fn(&str) -> f32) -> Size {
    let own = axis_of(meter.orientation);

    if axis == own {
        let rooms: f32 = rooms(meter, axis, text).iter().sum();

        Size::new(50.0, 120.0)
            .plus(rooms)
            .max(Size::new(0.0, 200.0))
    } else if axis == 1 {
        Size::fixed(HEIGHT)
    } else if meter.shows_text {
        Size::fixed(text(&meter.shown_text()).max(HEIGHT))
    } else {
        Size::fixed(HEIGHT)
    }
}

impl Drawing<'_> {
    pub fn meter(&self, ui: &Ui, index: usize, area: Rect, meter: &Meter) {
        let axis = axis_of(meter.orientation);
        let colors = self.colors;
        let level = meter.level();
        let text = meter.shown_text();
        let [notice, shown] = rooms(meter, axis, |text| {
            super::pieces::text_width(ui, text, normal(TEXT))
        });
        let (color, icon, spoken) = match level {
            Level::Normal => (colors.accent, None, ""),
            Level::Attention => (colors.attention, Some("dialog-warning"), ", atención"),
            Level::Critical => (colors.critical, Some("dialog-error"), ", crítico"),
        };
        let mut body = Rect::from_center_size(
            area.center(),
            if axis == 0 {
                vec2(area.width(), THICKNESS)
            } else {
                vec2(THICKNESS, area.height())
            },
        );

        body.min[axis] += notice;
        body.max[axis] = (body.max[axis] - shown).max(body.min[axis]);
        ui.painter().rect_filled(body, 3.0, colors.pressed);

        // Uno vertical se llena hacia arriba, como un termómetro.
        let place = |value: f64| {
            #[allow(clippy::cast_possible_truncation, reason = "va de 0 a 1")]
            let portion = meter.portion(value) as f32;

            if axis == 0 {
                egui::lerp(body.min.x..=body.max.x, portion)
            } else {
                egui::lerp(body.max.y..=body.min.y, portion)
            }
        };
        let mut full = body;

        if axis == 0 {
            full.max.x = place(meter.value());
        } else {
            full.min.y = place(meter.value());
        }
        if full.size()[axis] > 0.0 {
            ui.painter().rect_filled(full, 3.0, color);
        }

        let mark = Stroke::new(1.0, colors.border);

        for limit in meter.limits() {
            let at = place(limit).round() + 0.5;

            if axis == 0 {
                ui.painter().vline(at, body.y_range().expand(MARK), mark);
            } else {
                ui.painter().hline(body.x_range().expand(MARK), at, mark);
            }
        }
        if let Some(icon) = icon {
            let half = icons::SIZE / 2.0;
            let center = if axis == 0 {
                pos2(area.min.x + half, body.center().y)
            } else {
                pos2(body.center().x, area.min.y + half)
            };

            self.icon(ui, icon, center, color);
        }
        if meter.shows_text {
            self.meter_text(ui, area, axis, &text, colors.text);
        }

        let id = ui.scope_id().with("medidor");
        let [minimum, maximum] = meter.range();

        ui.interact(area, id, Sense::hover())
            .widget_info(|| WidgetInfo::labeled(Role::Meter, true, &self.model.at(index).id));
        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_numeric_value(meter.value());
            node.set_min_numeric_value(minimum);
            node.set_max_numeric_value(maximum);
            // Quien no ve el color oye el nivel.
            node.set_value(format!("{text}{spoken}"));
        });
    }

    fn meter_text(&self, ui: &Ui, area: Rect, axis: usize, text: &str, color: Color32) {
        let (place, anchor) = if axis == 0 {
            (area.right_center(), Align2::RIGHT_CENTER)
        } else {
            (area.center_bottom(), Align2::CENTER_BOTTOM)
        };

        self.write(ui, place, anchor, text, normal(TEXT), color);
    }
}
