//! La barra de título, donde el sistema no la dibuja.

use egui::accesskit::Role;
use egui::{
    Align2, CursorIcon, Id, Pos2, Rect, ResizeDirection, Sense, Stroke, Ui, WidgetInfo, pos2, vec2,
};

use super::pieces::text_width;
use crate::icons;
use crate::theme::{TEXT, bold, colors};

/// Su alto.
pub const HEIGHT: f32 = 36.0;
/// El ancho de cada botón.
const BUTTON: f32 = 40.0;
/// Lo cerca del borde que hay que estar para cambiar el tamaño.
const EDGE: f32 = 5.0;

/// Lo que se ve en la barra.
#[derive(Debug, Clone, PartialEq, Eq)]
#[allow(
    clippy::struct_excessive_bools,
    reason = "es lo que hay o no en la barra"
)]
pub struct TitleBar {
    pub title: String,
    pub can_minimize: bool,
    pub can_maximize: bool,
    pub can_close: bool,
    pub can_resize: bool,
    pub is_maximized: bool,
}

/// Lo que hace la persona en la barra o en los bordes de la ventana.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BarAct {
    Move,
    Resize(ResizeDirection),
    Minimize,
    Maximize,
    Close,
}

/// Lo que ocupa a lo ancho, con el título entero.
pub fn width(ui: &Ui, bar: &TitleBar) -> f32 {
    2.0_f32.mul_add(
        buttons(bar) * BUTTON,
        text_width(ui, &bar.title, bold(TEXT)),
    ) + 24.0
}

fn buttons(bar: &TitleBar) -> f32 {
    [bar.can_minimize, bar.can_maximize, bar.can_close]
        .into_iter()
        .filter(|&has| has)
        .map(|_| 1.0)
        .sum()
}

/// Dibuja la barra. Da lo que hace la persona.
pub fn draw(ui: &Ui, area: Rect, bar: &TitleBar) -> Option<BarAct> {
    let colors = colors(ui.ctx());
    let place = Rect::from_min_size(area.min, vec2(area.width(), HEIGHT));
    let handle = ui.interact(
        place,
        Id::unique("barra de título"),
        Sense::click_and_drag() - Sense::FOCUSABLE,
    );
    let mut act = None;

    ui.painter().rect_filled(place, 0.0, colors.background);
    ui.painter().hline(
        place.x_range(),
        place.max.y - 0.5,
        Stroke::new(1.0, colors.line),
    );
    handle.widget_info(|| WidgetInfo::labeled(Role::TitleBar, true, &bar.title));

    let side = buttons(bar) * BUTTON;
    let title = place.shrink2(vec2(side.max(12.0), 0.0));
    let mut inside = ui.painter().with_clip_rect(title.intersect(ui.clip_rect()));

    inside.set_opacity(if ui.input(|input| input.focused) {
        1.0
    } else {
        0.6
    });
    inside.text(
        title.center(),
        Align2::CENTER_CENTER,
        &bar.title,
        bold(TEXT),
        colors.text,
    );

    if handle.drag_started() {
        act = Some(BarAct::Move);
    }
    if handle.double_clicked() && bar.can_maximize {
        act = Some(BarAct::Maximize);
    }

    let mut right = place.max.x;

    for (has, icon, name, own) in [
        (bar.can_close, "window-close", "Cerrar", BarAct::Close),
        (
            bar.can_maximize,
            if bar.is_maximized {
                "window-restore"
            } else {
                "window-maximize"
            },
            if bar.is_maximized {
                "Restaurar"
            } else {
                "Maximizar"
            },
            BarAct::Maximize,
        ),
        (
            bar.can_minimize,
            "window-minimize",
            "Minimizar",
            BarAct::Minimize,
        ),
    ] {
        if !has {
            continue;
        }

        let button = Rect::from_min_size(
            pos2(right - BUTTON, place.min.y),
            vec2(BUTTON, HEIGHT - 1.0),
        );
        let response = ui.interact(
            button,
            Id::unique(("botón de la barra", icon)),
            Sense::CLICK,
        );

        right -= BUTTON;
        response.widget_info(|| WidgetInfo::labeled(Role::Button, true, name));
        if response.is_pointer_button_down_on() {
            ui.painter().rect_filled(button, 0.0, colors.pressed);
        } else if response.hovered() {
            ui.painter().rect_filled(button, 0.0, colors.hovered);
        }
        icons::draw(ui.painter(), icon, button.center(), 16.0, colors.text);
        if response.clicked() {
            act = Some(own);
        }
    }
    act.or_else(|| resize(ui, area, bar))
}

/// Los bordes de la ventana, para cambiar su tamaño.
fn resize(ui: &Ui, area: Rect, bar: &TitleBar) -> Option<BarAct> {
    if !bar.can_resize || bar.is_maximized {
        return None;
    }

    let (place, is_pressed) =
        ui.input(|input| (input.pointer.latest_pos(), input.pointer.primary_pressed()));
    let direction = edge(area, place?)?;

    ui.ctx().set_cursor_icon(match direction {
        ResizeDirection::North | ResizeDirection::South => CursorIcon::ResizeVertical,
        ResizeDirection::East | ResizeDirection::West => CursorIcon::ResizeHorizontal,
        ResizeDirection::NorthEast | ResizeDirection::SouthWest => CursorIcon::ResizeNeSw,
        ResizeDirection::NorthWest | ResizeDirection::SouthEast => CursorIcon::ResizeNwSe,
    });
    is_pressed.then_some(BarAct::Resize(direction))
}

/// En qué borde está un punto, si está en alguno.
fn edge(area: Rect, place: Pos2) -> Option<ResizeDirection> {
    let (west, east) = (place.x < area.min.x + EDGE, place.x > area.max.x - EDGE);
    let (north, south) = (place.y < area.min.y + EDGE, place.y > area.max.y - EDGE);

    Some(match (north, south, west, east) {
        (true, _, true, _) => ResizeDirection::NorthWest,
        (true, _, _, true) => ResizeDirection::NorthEast,
        (_, true, true, _) => ResizeDirection::SouthWest,
        (_, true, _, true) => ResizeDirection::SouthEast,
        (true, ..) => ResizeDirection::North,
        (_, true, ..) => ResizeDirection::South,
        (_, _, true, _) => ResizeDirection::West,
        (.., true) => ResizeDirection::East,
        _ => return None,
    })
}
