//! `BarraEstado`.

use clrs_vm::gui::{Content, StatusBar};
use egui::accesskit::{Live, Role};
use egui::text::{LayoutJob, TextWrapping};
use egui::{Rect, Sense, Stroke, Ui, WidgetInfo, pos2};

use super::Drawing;
use super::measure::Measure;
use crate::layout::{Layout, Size};
use crate::theme::{ROW, TEXT, WINDOW_MARGIN, normal};

/// Su alto.
pub const BAR: f32 = ROW;
/// Lo que deja libre a los lados, y entre una cosa y otra.
const PADDING: f32 = 12.0;
/// Lo que se ve como mínimo de su texto.
const SMALLEST_TEXT: f32 = 60.0;
/// Lo que ocupa como mucho, por su cuenta, un avance o un nivel.
const WIDEST: f32 = 130.0;
/// Lo que mide de alto un separador.
const LINE: f32 = 14.0;

/// Lo que mide de ancho cada cosa que informa a la derecha.
fn widths(measure: &Measure<'_>, index: usize) -> Vec<(usize, Size)> {
    let layout = Layout::new(measure);

    measure
        .placed_children(index)
        .into_iter()
        .map(|child| {
            let size = layout.width(child);
            let is_bar = matches!(
                measure.model().at(child).content,
                Content::Progress(_) | Content::Meter(_)
            );

            (
                child,
                if is_bar {
                    Size::new(size.minimum, size.natural.min(WIDEST).max(size.minimum))
                } else {
                    size
                },
            )
        })
        .collect()
}

pub fn width(measure: &Measure<'_>, index: usize, own: &StatusBar) -> Size {
    let text = measure.text_width(&own.text);
    let inside = widths(measure, index).into_iter().fold(
        Size::new(text.min(SMALLEST_TEXT), text),
        |all, (_, size)| {
            Size::new(
                all.minimum + PADDING + size.minimum,
                all.natural + PADDING + size.natural,
            )
        },
    );

    // Va de borde a borde: el margen de la ventana no cuenta.
    inside.plus(2.0 * (PADDING - WINDOW_MARGIN))
}

impl Drawing<'_> {
    pub fn status_bar(&mut self, ui: &mut Ui, index: usize, area: Rect, own: &StatusBar) {
        let colors = self.colors;
        // De borde a borde, si está abajo del todo.
        let is_at_bottom = (area.max.y - self.window.max.y).abs() < 1.0;
        let bar = if is_at_bottom {
            Rect::from_min_max(
                pos2(self.window.min.x, area.min.y),
                pos2(self.window.max.x, area.max.y),
            )
        } else {
            area
        };

        ui.set_clip_rect(bar.intersect(ui.clip_rect().expand(WINDOW_MARGIN)));
        ui.painter().hline(
            bar.x_range(),
            bar.min.y + 0.5,
            Stroke::new(1.0, colors.line),
        );

        let children = widths(&Measure::new(self.model, ui.ctx()), index);
        #[allow(clippy::cast_precision_loss, reason = "son muy pocos")]
        let gaps = PADDING * children.len() as f32;
        let room = bar.width() - 2.0 * PADDING - gaps;
        let text_width = super::pieces::text_width(ui, &own.text, normal(TEXT));
        let natural: f32 = children.iter().map(|(_, size)| size.natural).sum();
        // Si no cabe todo, primero se estrechan los avances, y después se recorta el texto.
        let is_tight = natural + text_width.min(SMALLEST_TEXT) > room;
        let inside = Rect::from_min_max(pos2(bar.min.x, bar.min.y + 1.0), bar.max);
        let widths: Vec<_> = children
            .into_iter()
            .map(|(child, size)| (child, if is_tight { size.minimum } else { size.natural }))
            .collect();
        // Donde termina el texto.
        let right = widths
            .iter()
            .fold(bar.max.x - PADDING, |right, (_, width)| {
                right - width - PADDING
            });
        let left = bar.min.x + PADDING;
        let mut job = LayoutJob::simple(
            own.text.replace(['\n', '\r'], " "),
            normal(TEXT),
            colors.text,
            f32::INFINITY,
        );

        job.wrap = TextWrapping::truncate_at_width((right - left).max(0.0));

        let galley = ui.ctx().fonts_mut(|fonts| fonts.layout_job(job));
        let at = pos2(left, inside.center().y - galley.size().y / 2.0);

        ui.painter().galley(at, galley, colors.text);

        let id = Self::id(index).with("estado");

        ui.interact(
            Rect::from_min_max(bar.min, pos2(right.max(left), bar.max.y)),
            id,
            Sense::hover(),
        )
        .widget_info(|| WidgetInfo::labeled(Role::Status, true, &own.text));
        // Un cambio se oye sin mover el teclado.
        ui.ctx()
            .accesskit_node_builder(id, |node| node.set_live(Live::Polite));

        let mut start = right + PADDING;

        for (child, width) in widths {
            let mut place =
                Rect::from_min_max(pos2(start, inside.min.y), pos2(start + width, inside.max.y));

            if matches!(self.model.at(child).content, Content::Separator(_)) {
                place = place.shrink2(egui::vec2(0.0, (place.height() - LINE) / 2.0));
            }
            self.inside(ui, child, place);
            start += width + PADDING;
        }
    }
}
