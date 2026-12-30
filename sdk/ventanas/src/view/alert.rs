//! Lo que contiene la ventana de un `DialogoAlerta`.

use clrs_vm::gui::Alert;
use egui::accesskit::Role;
use egui::{Color32, Context, Id, Key, Pos2, Rect, Sense, Ui, UiBuilder, pos2, vec2};

use super::pieces::{Arrows, Look, keep_arrows, text_width};
use super::{Drawing, Memory};
use crate::layout::Placed;
use crate::theme::{CONTROL, TEXT, WINDOW_MARGIN, colors, heading, normal};

/// Lo más ancho que es un texto.
const WIDEST: f32 = 340.0;
/// Lo que hay entre el mensaje, su detalle y los botones.
const GAPS: [f32; 2] = [8.0, 16.0];
const BETWEEN_BUTTONS: f32 = 8.0;

/// Los textos de los botones. Sin ninguno, uno para cerrarlo.
fn buttons(alert: &Alert) -> Vec<String> {
    if alert.buttons.is_empty() {
        vec!["Cerrar".to_owned()]
    } else {
        alert.buttons.clone()
    }
}

fn button_width(context: &Context, text: &str) -> f32 {
    context.fonts_mut(|fonts| {
        fonts
            .layout_no_wrap(text.to_owned(), normal(TEXT), Color32::PLACEHOLDER)
            .size()
            .x
            .ceil()
    }) + 28.0
}

/// Lo que mide la ventana de una alerta.
pub fn size(context: &Context, alert: &Alert) -> [f32; 2] {
    let measure = |text: &str, font| {
        context.fonts_mut(|fonts| {
            fonts
                .layout(text.to_owned(), font, Color32::PLACEHOLDER, WIDEST)
                .size()
        })
    };
    let message = measure(&alert.message, heading(3));
    let detail = alert
        .detail
        .as_deref()
        .map(|detail| measure(detail, normal(TEXT)));
    let texts = buttons(alert);
    #[allow(clippy::cast_precision_loss, reason = "no hay tantos")]
    let row = texts
        .iter()
        .map(|text| button_width(context, text))
        .sum::<f32>()
        + BETWEEN_BUTTONS * (texts.len() - 1) as f32;
    let width = message
        .x
        .max(detail.map_or(0.0, |detail| detail.x))
        .max(row)
        .max(240.0);
    let height = message.y + detail.map_or(0.0, |detail| detail.y + GAPS[0]) + GAPS[1] + CONTROL;

    [
        2.0_f32.mul_add(WINDOW_MARGIN, width).ceil(),
        2.0_f32.mul_add(WINDOW_MARGIN, height).ceil(),
    ]
}

/// Dibuja una alerta. Da el botón que se pulsa.
pub fn draw(ui: &mut Ui, alert: &Alert) -> Option<usize> {
    let area = ui.max_rect();
    let colors = colors(ui.ctx());
    let inside = area.shrink(WINDOW_MARGIN);
    let model = clrs_vm::gui::Model::new(None, [1, 1, 1], true);
    let mut memory = Memory {
        uses_keys: true,
        ..Memory::default()
    };
    let drawing = Drawing {
        model: &model,
        memory: &mut memory,
        colors,
        placed: Placed::default(),
        acts: Vec::new(),
        window: area,
    };
    let mut top = inside.min.y;
    let mut chosen = None;

    ui.painter().rect_filled(area, 0.0, colors.background);
    ui.ctx().accesskit_node_builder(ui.unique_id(), |node| {
        node.set_role(Role::AlertDialog);
        node.set_label(alert.message.as_str());
        node.set_modal();
        if let Some(detail) = &alert.detail {
            node.set_description(detail.as_str());
        }
    });
    for (text, font, color, gap) in [
        (Some(&alert.message), heading(3), colors.text, GAPS[0]),
        (alert.detail.as_ref(), normal(TEXT), colors.soft, 0.0),
    ] {
        let Some(text) = text else {
            continue;
        };
        let galley = ui
            .ctx()
            .fonts_mut(|fonts| fonts.layout(text.clone(), font, color, inside.width()));
        let height = galley.size().y;
        let place = Rect::from_min_size(pos2(inside.min.x, top), vec2(inside.width(), height));

        ui.painter()
            .galley(Pos2::new(inside.min.x, top), galley, color);
        ui.interact(place, Id::unique(("alerta", text)), Sense::hover())
            .widget_info(|| egui::WidgetInfo::labeled(Role::Label, true, text));
        top += height + gap;
    }

    let texts = buttons(alert);
    let mut right = inside.max.x;
    let ids: Vec<_> = (0..texts.len())
        .map(|button| Id::unique(("botón de la alerta", button)))
        .collect();
    let default = alert.default_button;
    let mut places = Vec::new();

    // Van a la derecha, en su orden.
    for text in texts.iter().rev() {
        let width = text_width(ui, text, normal(TEXT)) + 28.0;

        places.push(Rect::from_min_size(
            pos2(right - width, inside.max.y - CONTROL),
            vec2(width, CONTROL),
        ));
        right -= width + BETWEEN_BUTTONS;
    }
    places.reverse();
    for (button, (text, place)) in texts.iter().zip(places).enumerate() {
        let look = Look {
            is_primary: default == Some(button),
            ..Look::new(text)
        };
        let own = ui.new_child(UiBuilder::new().max_rect(place));

        if drawing
            .push_button(&own, ids[button], place, Sense::click(), &look)
            .clicked()
        {
            chosen = Some(button);
        }
    }
    // Al abrirse, el teclado está en el predeterminado o en el último.
    if ui.memory(egui::Memory::focused).is_none() {
        ui.memory_mut(|memory| memory.request_focus(ids[default.unwrap_or(ids.len() - 1)]));
    }
    // Las flechas también pasan de un botón a otro.
    if let Some(at) = ui
        .memory(egui::Memory::focused)
        .and_then(|focused| ids.iter().position(|&id| id == focused))
    {
        let next = ui.input(|input| {
            if input.key_pressed(Key::ArrowRight) {
                Some((at + 1) % ids.len())
            } else if input.key_pressed(Key::ArrowLeft) {
                Some((at + ids.len() - 1) % ids.len())
            } else {
                None
            }
        });

        keep_arrows(ui, ids[at], Arrows::Horizontal);
        ui.memory_mut(|memory| {
            if let Some(next) = next {
                memory.request_focus(ids[next]);
            }
        });
    }
    // Una alerta sin botones propios sólo se cierra: no se eligió ninguno.
    chosen.map(|button| {
        if alert.buttons.is_empty() {
            usize::MAX
        } else {
            button
        }
    })
}
