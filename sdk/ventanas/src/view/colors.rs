//! `SelectorColor`.

use clrs_vm::gui::ColorPicker;
use egui::accesskit::{Action, HasPopup, Role};
use egui::{
    Align2, Color32, CursorIcon, Id, Key, Mesh, Popup, PopupCloseBehavior, Pos2, Rect, Response,
    Sense, SetOpenCommand, Shape, Stroke, StrokeKind, Ui, WidgetInfo, pos2, vec2,
};

use super::Drawing;
use super::pieces::{Arrows, is_dismissed, keep_arrows};
use super::ranges::asked_steps;
use super::texts::PADDING;
use crate::theme::{CONTROL, CONTROL_CORNER, TEXT, normal};

/// El cuadro con el color, en el botón, y lo que lo separa de su código.
const SWATCH: f32 = 18.0;
const SWATCH_GAP: f32 = 8.0;
/// El panel: el ancho de su contenido, y el mínimo si la ventana es estrecha; su margen, y lo que separa una parte de otra.
const WIDTH: f32 = 216.0;
const SMALLEST_WIDTH: f32 = 150.0;
const PANEL_MARGIN: f32 = 10.0;
const PANEL_GAP: f32 = 9.0;
/// Lo que ocupan sus bordes con su margen.
const SIDES: f32 = 2.0 * PANEL_MARGIN + 2.0;
/// El alto de la gama, y el mínimo si la ventana es baja.
const RANGE: f32 = 120.0;
const SMALLEST_RANGE: f32 = 60.0;
const TONE: f32 = 12.0;
const SAMPLE: f32 = 20.0;
/// Lo que mide todo menos la gama.
const REST: f32 = TONE + SAMPLE + CONTROL + 3.0 * PANEL_GAP + SIDES;
/// Lo que mide abierto.
pub const PANEL_SIZE: [f32; 2] = [WIDTH + SIDES, RANGE + REST];

/// Los colores que se ofrecen, con el nombre que oye quien no los ve.
const SAMPLES: [(&str, [u8; 3]); 7] = [
    ("Rojo", [0xB3, 0x26, 0x1E]),
    ("Ámbar", [0xE0, 0xA2, 0x3A]),
    ("Verde", [0x2E, 0x7D, 0x32]),
    ("Azul", [0x1F, 0x6C, 0xC9]),
    ("Morado", [0x6A, 0x3F, 0xB5]),
    ("Negro", [0x24, 0x27, 0x2C]),
    ("Blanco", [0xFF, 0xFF, 0xFF]),
];

/// Un color por su tono, su saturación y su brillo, los tres de 0 a 1.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shade {
    tone: f32,
    saturation: f32,
    brightness: f32,
}

impl Shade {
    fn of(color: [u8; 3]) -> Self {
        let [red, green, blue] = color.map(|part| f32::from(part) / 255.0);
        let most = red.max(green).max(blue);
        let spread = most - red.min(green).min(blue);
        let sixths = if spread == 0.0 {
            0.0
        } else if most == red {
            ((green - blue) / spread).rem_euclid(6.0)
        } else if most == green {
            (blue - red) / spread + 2.0
        } else {
            (red - green) / spread + 4.0
        };

        Self {
            tone: sixths / 6.0,
            saturation: if most == 0.0 { 0.0 } else { spread / most },
            brightness: most,
        }
    }

    fn color(self) -> [u8; 3] {
        let part = |offset: f32| {
            let at = self.tone.mul_add(6.0, offset).rem_euclid(6.0);
            let tint = at.min(4.0 - at).clamp(0.0, 1.0);
            let own = self.brightness * self.saturation.mul_add(-tint, 1.0);

            #[allow(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "va de 0 a 255"
            )]
            ((own.clamp(0.0, 1.0) * 255.0).round() as u8)
        };

        [part(5.0), part(3.0), part(1.0)]
    }

    /// El mismo tono, lo más vivo posible.
    const fn pure(self) -> Self {
        Self {
            saturation: 1.0,
            brightness: 1.0,
            ..self
        }
    }
}

const fn painted([red, green, blue]: [u8; 3]) -> Color32 {
    Color32::from_rgb(red, green, blue)
}

/// Lee un código escrito por una persona. La almohadilla se puede omitir.
fn read_code(text: &str) -> Option<[u8; 3]> {
    let text = text.trim();

    ColorPicker::read_code(&format!("#{}", text.strip_prefix('#').unwrap_or(text)))
}

/// El ancho de su botón. Es siempre el mismo, aunque unas cifras sean más anchas que otras.
pub fn button_width(text: impl Fn(&str) -> f32) -> f32 {
    ["#DDDDDD", "#000000"]
        .map(text)
        .into_iter()
        .fold(0.0, f32::max)
        + SWATCH
        + SWATCH_GAP
        + 2.0 * PADDING
}

/// Pinta un rectángulo con un color en cada esquina: las de arriba y las de abajo, de izquierda a derecha.
fn gradient(ui: &Ui, area: Rect, corners: [Color32; 4]) {
    let mut mesh = Mesh::default();
    let places = [
        area.left_top(),
        area.right_top(),
        area.left_bottom(),
        area.right_bottom(),
    ];

    for (place, color) in places.into_iter().zip(corners) {
        mesh.colored_vertex(place, color);
    }
    mesh.add_triangle(0, 1, 2);
    mesh.add_triangle(2, 1, 3);
    ui.painter().add(Shape::mesh(mesh));
}

/// Lo que se avanza con las flechas, a lo ancho y a lo alto. Con `Mayús`, diez veces más.
fn moved_by_keys(ui: &Ui, response: &Response) -> [f32; 2] {
    if !response.has_focus() {
        return [0.0; 2];
    }
    keep_arrows(ui, response.id, Arrows::Both);
    ui.input(|input| {
        let size = if input.modifiers.shift { 10.0 } else { 1.0 };
        let steps = |more, less| {
            let count = |key| f32::from(u8::from(input.key_pressed(key)));

            (count(more) - count(less)) * size
        };

        [
            steps(Key::ArrowRight, Key::ArrowLeft),
            steps(Key::ArrowUp, Key::ArrowDown),
        ]
    })
}

/// El lugar que señala la persona dentro de algo, de 0 a 1 en cada dirección. Nada, si no lo pulsa.
fn pointed(response: &Response) -> Option<[f32; 2]> {
    let area = response.rect;
    let place = response
        .interact_pointer_pos()
        .filter(|_| response.is_pointer_button_down_on())?;

    Some([
        ((place.x - area.min.x) / area.width()).clamp(0.0, 1.0),
        ((place.y - area.min.y) / area.height()).clamp(0.0, 1.0),
    ])
}

/// Lo que cambia en un panel mientras se dibuja.
struct Panel {
    id: Id,
    shade: Shade,
    /// El código que se está escribiendo.
    draft: Option<String>,
    /// El ancho de cada parte.
    width: f32,
    /// El color que se elige.
    picked: Option<[u8; 3]>,
    /// Si se da por terminado.
    is_done: bool,
    /// Los controles que tiene, para saber si el teclado sale de él.
    controls: Vec<Id>,
}

impl Drawing<'_> {
    pub fn color_picker(&mut self, ui: &mut Ui, index: usize, area: Rect, own: ColorPicker) {
        let id = Self::id(index).with("color");
        let response = ui.interact(area, id, self.sense(index, Sense::click()));
        let colors = self.colors;
        let code = ColorPicker::code(own.color);
        let popup = Popup::default_response_id(&response);
        let was_open = Popup::is_id_open(ui.ctx(), popup);

        self.own(index, id);
        response.widget_info(|| {
            WidgetInfo::labeled(Role::ColorWell, ui.is_enabled(), &self.model.at(index).id)
        });
        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_value(code.as_str());
            node.set_has_popup(HasPopup::Dialog);
            node.set_expanded(was_open);
        });
        self.frame(
            ui,
            area,
            self.fill_of(&response, colors.surface),
            colors.border,
            CONTROL_CORNER,
        );

        let swatch = Rect::from_center_size(
            pos2(area.min.x + PADDING + SWATCH / 2.0, area.center().y),
            vec2(SWATCH, SWATCH),
        );

        self.frame(ui, swatch, painted(own.color), colors.border, 3.0);
        self.write(
            ui,
            pos2(swatch.max.x + SWATCH_GAP, area.center().y),
            Align2::LEFT_CENTER,
            &code,
            normal(TEXT),
            colors.text,
        );
        self.focus_ring(ui, area, &response, CONTROL_CORNER);

        // La flecha abajo también lo abre.
        let opens_down = !was_open
            && response.has_focus()
            && ui.input(|input| input.key_pressed(Key::ArrowDown));
        let open = if opens_down {
            Some(SetOpenCommand::Bool(true))
        } else {
            response.clicked().then_some(SetOpenCommand::Toggle)
        };

        if was_open || open.is_some() {
            self.show_panel(ui, index, own.color, &response, open);
        }
    }

    /// Abre, dibuja y cierra el panel de un selector.
    fn show_panel(
        &mut self,
        ui: &Ui,
        index: usize,
        color: [u8; 3],
        response: &Response,
        open: Option<SetOpenCommand>,
    ) {
        let popup = Popup::default_response_id(response);
        let is_dismissed = is_dismissed(ui, popup);
        let field = response.id.with("código");
        let known = self.memory.shades.get(&index).copied();
        let mut panel = Panel {
            id: response.id,
            // El de un gris sólo se sabe si se acaba de elegir.
            shade: known
                .filter(|shade| shade.color() == color)
                .unwrap_or_else(|| {
                    let mut shade = Shade::of(color);

                    if shade.saturation == 0.0
                        && let Some(known) = known
                    {
                        shade.tone = known.tone;
                    }
                    shade
                }),
            draft: self.memory.drafts.remove(&field),
            width: (self.window.width() - SIDES - 8.0).clamp(SMALLEST_WIDTH, WIDTH),
            picked: None,
            is_done: false,
            controls: vec![response.id],
        };

        Popup::from_response(response)
            .open_memory(open)
            .accessible_name("Elegir un color")
            .close_behavior(PopupCloseBehavior::CloseOnClickOutside)
            .frame(egui::Frame::popup(ui.style()).inner_margin(PANEL_MARGIN))
            .gap(4.0)
            .show(|ui| {
                // En una ventana baja se encoge la gama y, si no basta, se desplaza todo.
                let room = self.window.height() - 8.0;
                let range = (room - REST).clamp(SMALLEST_RANGE, RANGE);

                egui::ScrollArea::vertical()
                    .max_height((room - SIDES).max(CONTROL))
                    .show(ui, |ui| {
                        ui.spacing_mut().item_spacing.y = PANEL_GAP;
                        self.range(ui, &mut panel, range);
                        self.tone(ui, &mut panel);
                        self.samples(ui, &mut panel, color);
                        self.code_field(ui, &mut panel, field, color);
                    });
                // Al abrirse, el teclado pasa a lo primero que tiene.
                if open.is_some() {
                    ui.data_mut(|data| data.insert_temp(popup, true));
                }
                if ui.data(|data| data.get_temp(popup)).unwrap_or(false) {
                    let first = panel.id.with("gama");

                    if ui.memory(|memory| memory.has_focus(first)) {
                        ui.data_mut(|data| data.remove::<bool>(popup));
                    } else {
                        ui.memory_mut(|memory| memory.request_focus(first));
                    }
                }
            });

        let is_open = Popup::is_id_open(ui.ctx(), popup);
        let is_entering = ui.data(|data| data.get_temp(popup)).unwrap_or(false);
        // Al pasar a otro control con el tabulador, se cierra.
        let leaves = is_open
            && !is_entering
            && ui
                .memory(egui::Memory::focused)
                .is_some_and(|focused| !panel.controls.contains(&focused));

        if panel.is_done || leaves {
            Popup::close_id(ui.ctx(), popup);
        }
        if panel.is_done || is_dismissed {
            // El teclado vuelve a donde estaba.
            response.request_focus();
        }
        if is_open && !panel.is_done && !leaves {
            if let Some(draft) = panel.draft {
                self.memory.drafts.insert(field, draft);
            }
        } else {
            ui.data_mut(|data| data.remove::<bool>(popup));
        }
        self.memory.shades.insert(index, panel.shade);
        if let Some(picked) = panel.picked
            && picked != color
        {
            self.act(move |model| model.pick_color(index, picked));
        }
    }

    /// El punto que señala lo elegido en la gama o en el tono.
    fn handle(&self, ui: &Ui, place: Pos2, response: &Response) {
        ui.painter()
            .circle_stroke(place, 6.5, Stroke::new(1.0, Color32::BLACK));
        ui.painter()
            .circle_stroke(place, 5.0, Stroke::new(2.0, Color32::WHITE));
        if self.memory.uses_keys && response.has_focus() {
            ui.painter()
                .circle_stroke(place, 9.0, Stroke::new(2.0, self.colors.accent_text));
        }
    }

    /// La gama: a lo ancho, la saturación; a lo alto, el brillo.
    fn range(&self, ui: &mut Ui, panel: &mut Panel, height: f32) {
        let (_, area) = ui.allocate_space(vec2(panel.width, height));
        let id = panel.id.with("gama");
        let response = ui
            .interact(area, id, Sense::click_and_drag())
            .on_hover_cursor(CursorIcon::Crosshair);
        let mut shade = panel.shade;

        panel.controls.push(id);
        if let Some([across, down]) = pointed(&response) {
            response.request_focus();
            shade.saturation = across;
            shade.brightness = 1.0 - down;
        }

        let [across, up] = moved_by_keys(ui, &response);
        #[allow(clippy::cast_possible_truncation, reason = "son muy pocos pasos")]
        let asked = asked_steps(ui, id) as f32;

        shade.saturation = ((across + asked) / 100.0 + shade.saturation).clamp(0.0, 1.0);
        shade.brightness = (up / 100.0 + shade.brightness).clamp(0.0, 1.0);
        panel.change(shade);

        // El tono puro, con blanco hacia la izquierda y negro hacia abajo.
        let pure = painted(shade.pure().color());
        let (clear, black) = (Color32::TRANSPARENT, Color32::BLACK);

        gradient(ui, area, [Color32::WHITE, pure, Color32::WHITE, pure]);
        gradient(ui, area, [clear, clear, black, black]);
        self.border(ui, area);
        self.handle(
            ui,
            pos2(
                egui::lerp(area.x_range(), shade.saturation),
                egui::lerp(area.max.y..=area.min.y, shade.brightness),
            ),
            &response,
        );
        describe(
            ui,
            id,
            "Saturación y brillo",
            shade.saturation * 100.0,
            100.0,
            &format!(
                "saturación {:.0} %, brillo {:.0} %",
                shade.saturation * 100.0,
                shade.brightness * 100.0
            ),
        );
    }

    fn tone(&self, ui: &mut Ui, panel: &mut Panel) {
        const PARTS: u8 = 6;

        let (_, area) = ui.allocate_space(vec2(panel.width, TONE));
        let id = panel.id.with("tono");
        let response = ui
            .interact(area, id, Sense::click_and_drag())
            .on_hover_cursor(CursorIcon::PointingHand);
        let mut shade = panel.shade;

        panel.controls.push(id);
        if let Some([across, _]) = pointed(&response) {
            response.request_focus();
            // El final es otra vez el rojo del principio.
            shade.tone = across.min(359.0 / 360.0);
        }

        let [across, up] = moved_by_keys(ui, &response);
        #[allow(clippy::cast_possible_truncation, reason = "son muy pocos pasos")]
        let asked = asked_steps(ui, id) as f32;
        let steps = across + up + asked;

        if steps != 0.0 {
            shade.tone = (steps / 360.0 + shade.tone).rem_euclid(1.0);
        }
        panel.change(shade);

        for part in 0..PARTS {
            let [from, to] = [part, part + 1].map(|at| f32::from(at) / f32::from(PARTS));
            let [start, end] =
                [from, to].map(|tone| painted(Shade { tone, ..shade }.pure().color()));
            let place = |portion| egui::lerp(area.x_range(), portion);

            gradient(
                ui,
                Rect::from_x_y_ranges(place(from)..=place(to), area.y_range()),
                [start, end, start, end],
            );
        }
        self.border(ui, area);
        self.handle(
            ui,
            pos2(egui::lerp(area.x_range(), shade.tone), area.center().y),
            &response,
        );

        let degrees = shade.tone * 360.0;

        describe(ui, id, "Tono", degrees, 360.0, &format!("{degrees:.0}°"));
    }

    fn samples(&self, ui: &mut Ui, panel: &mut Panel, color: [u8; 3]) {
        let (_, area) = ui.allocate_space(vec2(panel.width, SAMPLE));

        for (place, (name, sample)) in (0_u8..).zip(SAMPLES) {
            let step = (panel.width - SAMPLE) / 6.0;
            let body = Rect::from_min_size(
                area.min + vec2(step * f32::from(place), 0.0),
                vec2(SAMPLE, SAMPLE),
            );
            let id = panel.id.with(name);
            let response = ui
                .interact(body, id, Sense::click())
                .on_hover_cursor(CursorIcon::PointingHand);

            panel.controls.push(id);
            response.widget_info(|| {
                WidgetInfo::selected(Role::Button, ui.is_enabled(), sample == color, name)
            });
            self.frame(ui, body, painted(sample), self.colors.border, 3.0);
            if sample == color {
                ui.painter().rect_stroke(
                    body.expand(2.0),
                    5.0,
                    Stroke::new(1.0, self.colors.text),
                    StrokeKind::Outside,
                );
            }
            self.focus_ring(ui, body, &response, 3.0);
            if response.clicked() {
                panel.choose(sample);
            }
        }
    }

    fn code_field(&self, ui: &mut Ui, panel: &mut Panel, id: Id, color: [u8; 3]) {
        let (_, area) = ui.allocate_space(vec2(panel.width, CONTROL));
        let mut text = panel
            .draft
            .take()
            .unwrap_or_else(|| ColorPicker::code(panel.picked.unwrap_or(color)));

        panel.controls.push(id);
        self.frame(
            ui,
            area,
            self.colors.surface,
            self.colors.border,
            CONTROL_CORNER,
        );

        let (response, has_enter) = self.line_editor(
            ui,
            id,
            area.shrink2(vec2(PADDING, 0.0)),
            |edit| edit.char_limit(7),
            &mut text,
        );
        let code = read_code(&text);

        if let Some(code) = code
            && response.changed()
        {
            panel.choose(code);
        }
        // Lo escrito a medias se olvida al salir. Con `Entrar`, si es un color, se termina.
        panel.is_done = has_enter && code.is_some();
        if response.has_focus() && !(has_enter && code.is_none()) {
            panel.draft = Some(text);
        }
        ui.ctx()
            .accesskit_node_builder(id, |node| node.set_label("Código del color"));
        self.field_ring(ui, area, &response, CONTROL_CORNER);
    }

    fn border(&self, ui: &Ui, area: Rect) {
        ui.painter().rect_stroke(
            area,
            0.0,
            Stroke::new(1.0, self.colors.border),
            StrokeKind::Inside,
        );
    }
}

impl Panel {
    /// Cambia el color por su tono, su saturación y su brillo.
    fn change(&mut self, shade: Shade) {
        if shade != self.shade {
            self.shade = shade;
            self.picked = Some(shade.color());
            self.draft = None;
        }
    }

    /// Lo cambia por otro.
    fn choose(&mut self, color: [u8; 3]) {
        let tone = self.shade.tone;

        self.shade = Shade::of(color);
        if self.shade.saturation == 0.0 {
            self.shade.tone = tone;
        }
        self.picked = Some(color);
        self.draft = None;
    }
}

/// Lo que dice a un lector de pantalla una parte del panel que se desliza.
fn describe(ui: &Ui, id: Id, name: &str, value: f32, most: f32, text: &str) {
    ui.ctx().accesskit_node_builder(id, |node| {
        node.set_role(Role::Slider);
        node.set_label(name);
        node.set_value(text);
        node.set_numeric_value(f64::from(value.round()));
        node.set_min_numeric_value(0.0);
        node.set_max_numeric_value(f64::from(most));
        node.add_action(Action::Increment);
        node.add_action(Action::Decrement);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_color_keeps_its_parts() {
        // Todos los que tienen cada parte en pasos de 5.
        for red in (0..=255).step_by(5) {
            for green in (0..=255).step_by(5) {
                for blue in (0..=255).step_by(5) {
                    let color = [red, green, blue];

                    assert_eq!(Shade::of(color).color(), color);
                }
            }
        }
    }

    #[test]
    fn tones_are_the_usual_ones() {
        for (tone, color) in [
            (0.0, [255, 0, 0]),
            (60.0, [255, 255, 0]),
            (120.0, [0, 255, 0]),
            (180.0, [0, 255, 255]),
            (240.0, [0, 0, 255]),
            (300.0, [255, 0, 255]),
        ] {
            let shade = Shade {
                tone: tone / 360.0,
                saturation: 1.0,
                brightness: 1.0,
            };

            assert_eq!(shade.color(), color);
            assert!((Shade::of(color).tone * 360.0 - tone).abs() < 0.01);
        }
        assert_eq!(Shade::of([10, 10, 10]).saturation, 0.0);
    }

    #[test]
    fn a_code_is_read_as_written() {
        assert_eq!(read_code("#1f6cc9"), Some([0x1F, 0x6C, 0xC9]));
        assert_eq!(read_code(" 1F6CC9 "), Some([0x1F, 0x6C, 0xC9]));
        for text in ["", "#", "#1F6CC", "##1F6CC9", "azules"] {
            assert_eq!(read_code(text), None, "{text}");
        }
    }
}
