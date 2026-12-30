//! Dibuja los componentes de una ventana y recoge lo que hace la persona en ellos.
//!
//! No los cambia mientras los dibuja: apunta lo que hay que hacer y se hace al final, con las reglas de CLRS VM.

mod alert;
mod buttons;
mod choosers;
mod colors;
mod containers;
mod dates;
mod lists;
mod measure;
mod menus;
mod meter;
mod pictures;
mod pieces;
mod ranges;
mod status;
mod texts;
pub mod title_bar;
mod tree;

use std::collections::{HashMap, HashSet};

use clrs_vm::gui::{Content, Cursor, ImageSource, Model, Pointer, Press};
use egui::{
    Align2, Color32, CursorIcon, Event, Id, PointerButton, Pos2, Rect, Sense, Ui, UiBuilder, pos2,
    vec2,
};

pub use alert::draw as draw_alert;
pub use alert::size as alert_size;
use measure::Measure;

use crate::icons;
use crate::layout::{Area, Layout, Placed};
use crate::theme::{self, Colors, DISABLED};

/// Algo que hay que hacer en los componentes.
pub type Act = Box<dyn FnOnce(&mut Model)>;

/// Lo que recuerda una ventana entre un cuadro y el siguiente, y no es del programa.
#[derive(Default)]
pub struct Memory {
    /// De qué componente es cada control que puede tener el teclado.
    pub owners: HashMap<Id, usize>,
    /// Qué control de un componente recibe el teclado.
    pub targets: HashMap<usize, Id>,
    /// Lo que se escribe en un número antes de darlo por bueno.
    drafts: HashMap<Id, String>,
    /// El tono, la saturación y el brillo que se eligieron para un color: de un gris no se pueden saber.
    shades: HashMap<usize, colors::Shade>,
    /// Los cuadros combinados con la lista abierta.
    combos: HashMap<usize, choosers::OpenList>,
    /// Desde qué fila se extiende una selección con `Mayús`.
    anchors: HashMap<usize, usize>,
    /// Sobre qué componentes estaba el puntero, y dónde.
    hovered: HashSet<usize>,
    pointer: Option<Pos2>,
    /// La última pulsación, para contar las seguidas.
    last_press: Option<LastPress>,
    /// El menú contextual abierto.
    menu: Option<menus::OpenMenu>,
    /// Lo que se señala, y desde cuándo, para mostrar su ayuda.
    pointed: Option<(usize, f64)>,
    /// Los desplazamientos que ya tocaron un borde.
    edges: HashMap<usize, [bool; 4]>,
    pictures: pictures::Pictures,
    /// Si lo último que usó la persona fue el teclado, y no el puntero.
    uses_keys: bool,
    /// Lo último que tuvo el teclado.
    last_focus: Option<Id>,
    /// Los iconos que pide el programa y no existen: los nuevos, y todos los que hubo.
    pub unknown_icons: Vec<String>,
    seen_icons: HashSet<String>,
    /// Si ya se vio: la primera vez, el teclado se da a lo primero que lo admite.
    is_seen: bool,
}

#[derive(Clone, Copy)]
struct LastPress {
    time: f64,
    place: Pos2,
    button: PointerButton,
    count: u32,
}

/// Una ventana que se está dibujando.
pub struct Drawing<'m> {
    model: &'m Model,
    memory: &'m mut Memory,
    colors: Colors,
    /// El lugar de cada componente que se ve.
    placed: Placed,
    acts: Vec<Act>,
    /// Lo que mide la ventana.
    window: Rect,
}

fn to_rect(area: Area) -> Rect {
    let [x, y] = area.start;
    let [width, height] = area.size;

    // En píxeles enteros, las líneas salen nítidas.
    Rect::from_min_max(
        pos2(x.round(), y.round()),
        pos2((x + width).round(), (y + height).round()),
    )
}

fn to_area(rect: Rect) -> Area {
    Area {
        start: rect.min.into(),
        size: rect.size().into(),
    }
}

/// El lado de una ventana vacía.
const EMPTY: f32 = 200.0;

/// Lo que mide una ventana con su tamaño natural y con el mínimo.
pub fn window_size(ui: &Ui, model: &Model, window: usize) -> [[f32; 2]; 2] {
    let measure = Measure::new(model, ui.ctx());
    let layout = Layout::new(&measure);
    let width = layout.width(window);
    let requested = match &model.at(window).content {
        Content::Window(own) => own.size.map(|size| {
            #[allow(clippy::cast_precision_loss, reason = "ninguna pantalla es tan grande")]
            (size > 0).then_some(size as f32)
        }),
        _ => [None; 2],
    };
    // Si el programa no pide otro ancho, el título se lee entero en su barra.
    let title = match &model.at(window).content {
        Content::Window(own) if own.is_decorated => {
            let buttons = if own.is_dialog { 90.0 } else { 190.0 };

            pieces::text_width(ui, &own.title, theme::normal(theme::SMALL_TEXT)) + buttons
        }
        _ => 0.0,
    };
    // Una ventana vacía no mide nada, pero hay que verla.
    let is_empty = model
        .at(window)
        .children
        .iter()
        .all(|&child| !model.at(child).look.is_visible);
    let floating = menus::floating_room(model, window);
    let least = floating.map(|size| size.max(if is_empty { EMPTY } else { 1.0 }));
    let natural = requested[0]
        .unwrap_or_else(|| width.natural.max(title.min(480.0)).max(least[0]).ceil())
        .max(width.minimum);
    let height = layout.height(window, natural);

    [
        [
            natural,
            requested[1]
                .unwrap_or_else(|| height.natural.max(least[1]))
                .max(height.minimum),
        ],
        [
            width.minimum,
            layout
                .height(window, width.minimum)
                .minimum
                .min(height.minimum),
        ],
    ]
}

/// Dibuja una ventana. Da lo que hay que hacer.
pub fn draw(ui: &mut Ui, model: &Model, window: usize, memory: &mut Memory) -> Vec<Act> {
    let area = ui.max_rect();
    let colors = theme::colors(ui.ctx());

    ui.painter().rect_filled(area, 0.0, colors.background);
    // Las flechas son de cada control: sólo el tabulador pasa de uno a otro.
    if let Some(focused) = ui.memory(egui::Memory::focused) {
        pieces::keep_arrows(ui, focused, pieces::Arrows::Both);
        memory.last_focus = Some(focused);
    }
    memory.owners.clear();
    memory.targets.clear();
    ui.input(|input| {
        for event in &input.events {
            match event {
                Event::Key { pressed: true, .. } => memory.uses_keys = true,
                Event::PointerButton { pressed: true, .. } => memory.uses_keys = false,
                _ => {}
            }
        }
    });

    let mut drawing = Drawing {
        model,
        memory,
        colors,
        placed: Placed::default(),
        acts: Vec::new(),
        window: area,
    };

    drawing.inside(ui, window, area);
    drawing.menus(ui, window);
    drawing.watch_pointer(ui);
    drawing.show_help(ui);
    drawing.show_cursor(ui);
    drawing.check_icons();
    drawing.keep_focus(ui);
    drawing.focus_pressed(ui);
    drawing.start_focus(ui, window);
    drawing.acts
}

/// El velo de una ventana que espera a que se cierre otra.
pub fn draw_veil(ui: &Ui) {
    let layer = egui::LayerId::new(egui::Order::Tooltip, Id::unique("velo"));

    ui.ctx().layer_painter(layer).rect_filled(
        ui.ctx().content_rect(),
        0.0,
        theme::colors(ui.ctx()).veil,
    );
}

/// El borde de una ventana que no lo tiene.
pub fn draw_border(ui: &Ui) {
    let layer = egui::LayerId::new(egui::Order::Tooltip, Id::unique("borde"));

    ui.ctx().layer_painter(layer).rect_stroke(
        ui.ctx().content_rect(),
        0.0,
        egui::Stroke::new(1.0, theme::colors(ui.ctx()).border),
        egui::StrokeKind::Inside,
    );
}

impl Memory {
    /// Si hay una lista de sugerencias o un menú contextual abiertos.
    pub fn has_floating(&self) -> bool {
        self.menu.is_some() || !self.combos.is_empty()
    }
}

impl Drawing<'_> {
    /// Apunta algo que hay que hacer.
    fn act(&mut self, act: impl FnOnce(&mut Model) + 'static) {
        self.acts.push(Box::new(act));
    }

    /// Apunta los iconos que no existen. En su lugar se ve una figura neutra.
    fn check_icons(&mut self) {
        for &index in self.placed.areas.keys() {
            let name = match &self.model.at(index).content {
                Content::Button(own) => own.icon.as_ref(),
                Content::MenuButton(own) => own.face.icon.as_ref(),
                Content::Image(own) => match &own.source {
                    ImageSource::Icon(name) => Some(name),
                    _ => None,
                },
                _ => None,
            };

            if let Some(name) = name
                && !icons::exists(name)
                && self.memory.seen_icons.insert(name.clone())
            {
                self.memory.unknown_icons.push(name.clone());
            }
        }
    }

    /// `Escape` no quita el teclado a un control.
    fn keep_focus(&self, ui: &Ui) {
        if ui.input(|input| input.key_pressed(egui::Key::Escape))
            && ui.memory(egui::Memory::focused).is_none()
            && let Some(last) = self.memory.last_focus
            && self.memory.owners.contains_key(&last)
        {
            ui.memory_mut(|memory| memory.request_focus(last));
        }
    }

    /// Pulsar un control con el puntero le da el teclado.
    fn focus_pressed(&self, ui: &Ui) {
        if !ui.input(|input| input.pointer.primary_pressed()) {
            return;
        }
        for &id in self.memory.owners.keys() {
            if let Some(response) = ui.ctx().read_response(id)
                && response.is_pointer_button_down_on()
                && response.sense.is_focusable()
            {
                response.request_focus();
            }
        }
    }

    /// Al abrirse la ventana, el teclado está en lo primero que lo admite.
    fn start_focus(&mut self, ui: &Ui, window: usize) {
        if std::mem::replace(&mut self.memory.is_seen, true)
            || ui.memory(egui::Memory::focused).is_some()
        {
            return;
        }

        let mut pending = vec![window];

        while let Some(index) = pending.pop() {
            let component = self.model.at(index);

            // Una etiqueta que se puede seleccionar no es lo que se quiere usar.
            if !matches!(component.content, Content::Label(_))
                && self.model.can_focus(index)
                && self.model.is_responsive(index)
                && let Some(&target) = self.memory.targets.get(&index)
            {
                ui.memory_mut(|memory| memory.request_focus(target));
                return;
            }
            pending.extend(component.children.iter().rev());
        }
    }

    /// Cómo se llama un control para egui.
    fn id(index: usize) -> Id {
        Id::unique(("clrs", index))
    }

    /// Un control de un componente que puede recibir el teclado. El primero es el que lo recibe con `Enfocar`.
    fn own(&mut self, index: usize, id: Id) {
        self.memory.owners.insert(id, index);
        self.memory.targets.entry(index).or_insert(id);
    }

    /// Lo que responde un control de un componente: puede recibir el teclado si lo dice su propiedad `enfocable`.
    fn sense(&self, index: usize, sense: Sense) -> Sense {
        if self.model.at(index).look.is_focusable {
            sense
        } else {
            sense - Sense::FOCUSABLE
        }
    }

    /// Coloca un componente en un lugar y lo dibuja con todo lo que contiene.
    fn inside(&mut self, ui: &mut Ui, index: usize, area: Rect) {
        let placed = {
            let measure = Measure::new(self.model, ui.ctx());

            Layout::new(&measure).place(index, to_area(area))
        };

        self.placed.areas.extend(placed.areas);
        self.placed.items.extend(placed.items);
        self.component(ui, index);
    }

    fn area_of(&self, index: usize) -> Option<Rect> {
        self.placed.areas.get(&index).map(|&area| to_rect(area))
    }

    fn component(&mut self, parent: &mut Ui, index: usize) {
        let component = self.model.at(index);
        let Some(area) = self.area_of(index) else {
            return;
        };

        if !component.look.is_visible {
            return;
        }

        let mut ui = parent.new_child(UiBuilder::new().scope_id(Self::id(index)).max_rect(area));

        ui.visuals_mut().disabled_alpha = DISABLED;
        if !component.look.is_enabled && ui.is_enabled() {
            ui.disable();
        }
        if component.look.opacity < 1.0 {
            #[allow(clippy::cast_possible_truncation, reason = "va de 0 a 1")]
            ui.multiply_opacity(component.look.opacity as f32);
        }

        let ui = &mut ui;

        match &component.content {
            Content::Label(label) => self.label(ui, index, area, label),
            Content::Heading(heading) => self.heading(ui, area, heading),
            Content::Badge(badge) => self.badge(ui, index, area, badge),
            Content::Entry(entry) => self.entry(ui, index, area, entry),
            Content::TextArea(own) => self.text_area(ui, index, area, own),
            Content::Button(button) => self.button(ui, index, area, button),
            Content::Check(check) => self.check(ui, index, area, check),
            Content::Switch(switch) => self.switch(ui, index, area, switch),
            Content::NumberField(field) => self.number_field(ui, index, area, field),
            Content::Slider(slider) => self.slider(ui, index, area, slider),
            Content::Scrollbar(bar) => self.scrollbar(ui, index, area, bar),
            Content::Progress(progress) => self.progress(ui, index, area, progress),
            Content::Spinner(spinner) => self.spinner(ui, area, spinner),
            Content::DropDown(list) => self.drop_down(ui, index, area, list),
            Content::ComboBox(combo) => self.combo_box(ui, index, area, combo),
            Content::Calendar(calendar) => self.calendar(ui, index, area, calendar),
            Content::TimePicker(picker) => self.time_picker(ui, index, area, *picker),
            Content::Image(image) => self.image(ui, index, area, image),
            Content::Separator(separator) => self.separator(ui, area, separator),
            Content::Window(_) | Content::Stack(_) | Content::Grid(_) => self.children(ui, index),
            Content::ScrollArea(own) => self.scroll_area(ui, index, area, own),
            Content::Titled(titled) => self.titled(ui, index, area, titled),
            Content::Sections(sections) => self.sections(ui, index, area, sections),
            Content::List(list) => self.list(ui, index, area, list),
            Content::Table(table) => self.table(ui, index, area, table),
            Content::Tree(tree) => self.tree(ui, index, area, tree),
            Content::MenuBar(_) => self.menu_bar(ui, index, area),
            Content::Breadcrumbs(own) => self.breadcrumbs(ui, index, area, own),
            Content::ColorPicker(own) => self.color_picker(ui, index, area, *own),
            Content::MenuButton(own) => self.menu_button(ui, index, area, own),
            Content::StatusBar(own) => self.status_bar(ui, index, area, own),
            Content::Meter(own) => self.meter(ui, index, area, own),
            // No ocupan un lugar.
            Content::Options(_)
            | Content::Tooltip(_)
            | Content::Alert(_)
            | Content::FileDialog(_) => {}
        }
    }

    fn children(&mut self, ui: &mut Ui, index: usize) {
        for &child in &self.model.at(index).children {
            self.component(ui, child);
        }
    }

    // ---- Lo común a todos

    /// Los componentes que hay bajo un punto, de fuera hacia dentro.
    fn under(&self, ui: &Ui, place: Pos2) -> Vec<usize> {
        // Lo que flota tapa lo que hay debajo.
        if ui
            .ctx()
            .layer_id_at(place)
            .is_some_and(|layer| layer != ui.layer_id())
        {
            return Vec::new();
        }

        let mut under: Vec<_> = self
            .placed
            .areas
            .iter()
            .filter(|&(&index, &area)| {
                to_rect(area).contains(place) && self.is_shown_at(index, place)
            })
            .map(|(&index, _)| (self.depth(index), index))
            .collect();

        under.sort_unstable();
        under.into_iter().map(|(_, index)| index).collect()
    }

    /// Si un punto está dentro de todo lo que contiene a un componente: lo que queda fuera al desplazarse no se ve.
    fn is_shown_at(&self, index: usize, place: Pos2) -> bool {
        std::iter::successors(self.model.at(index).parent, |&at| self.model.at(at).parent).all(
            |at| {
                self.area_of(at).is_none_or(|area| area.contains(place))
                    || !matches!(self.model.at(at).content, Content::ScrollArea(_))
            },
        )
    }

    fn depth(&self, index: usize) -> usize {
        std::iter::successors(self.model.at(index).parent, |&at| self.model.at(at).parent).count()
    }

    /// Avisa de lo que hace el puntero a los componentes que lo atienden.
    fn watch_pointer(&mut self, ui: &Ui) {
        let (place, events, time) =
            ui.input(|input| (input.pointer.latest_pos(), input.events.clone(), input.time));
        let place = place.filter(|&place| self.window.contains(place));
        let under = place.map_or_else(Vec::new, |place| self.under(ui, place));
        let now: HashSet<_> = under.iter().copied().collect();
        let before = std::mem::replace(&mut self.memory.hovered, now.clone());
        let has_moved = place != self.memory.pointer;

        self.memory.pointer = place;
        for left in before.difference(&now).copied() {
            if self.model.at(left).is_alive {
                self.point(left, Pointer::Left, "puntero_salio");
            }
        }
        for &index in &under {
            let Some(place) = place else {
                break;
            };
            let at = self.in_component(index, place);

            if !before.contains(&index) {
                self.point(index, Pointer::Entered(at), "puntero_entro");
            } else if has_moved {
                self.point(index, Pointer::Moved(at), "puntero_movido");
            }
        }
        for event in events {
            if let egui::Event::PointerButton {
                pos,
                button,
                pressed,
                ..
            } = event
            {
                let count = self.count_press(pos, button, pressed, time);

                for index in self.under(ui, pos) {
                    let press = Press {
                        count,
                        at: self.in_component(index, pos),
                        button: match button {
                            PointerButton::Primary => 1,
                            PointerButton::Middle => 2,
                            PointerButton::Secondary => 3,
                            PointerButton::Extra1 => 8,
                            PointerButton::Extra2 => 9,
                        },
                    };

                    if pressed {
                        self.point(index, Pointer::Pressed(press), "presionado");
                    } else {
                        self.point(index, Pointer::Released(press), "liberado");
                    }
                }
            }
        }
    }

    fn point(&mut self, index: usize, pointer: Pointer, event: &str) {
        if self.model.at(index).listens(event) && self.model.is_responsive(index) {
            self.act(move |model| model.point(index, pointer));
        }
    }

    fn in_component(&self, index: usize, place: Pos2) -> [f64; 2] {
        let corner = self.area_of(index).map_or(Pos2::ZERO, |area| area.min);

        [f64::from(place.x - corner.x), f64::from(place.y - corner.y)]
    }

    /// Cuántas veces seguidas se pulsó en el mismo sitio.
    fn count_press(
        &mut self,
        place: Pos2,
        button: PointerButton,
        is_press: bool,
        time: f64,
    ) -> u32 {
        const TIME: f64 = 0.4;
        const DISTANCE: f32 = 6.0;

        if !is_press {
            return self.memory.last_press.map_or(1, |last| last.count);
        }

        let count = match self.memory.last_press {
            Some(last)
                if last.button == button
                    && time - last.time < TIME
                    && last.place.distance(place) < DISTANCE =>
            {
                last.count + 1
            }
            _ => 1,
        };

        self.memory.last_press = Some(LastPress {
            time,
            place,
            button,
            count,
        });
        count
    }

    /// Muestra la ayuda de lo que se señala, cuando el puntero lleva un momento quieto.
    fn show_help(&mut self, ui: &Ui) {
        const WAIT: f64 = 0.5;

        let time = ui.input(|input| input.time);
        let place = self.memory.pointer;
        let with_help = place.and_then(|place| {
            self.under(ui, place)
                .into_iter()
                .rev()
                .find_map(|index| self.help_of(index).map(|text| (index, text.to_owned())))
        });
        let Some(((index, text), place)) = with_help.zip(place) else {
            self.memory.pointed = None;
            return;
        };
        let is_quiet = ui
            .input(|input| input.pointer.delta() == egui::Vec2::ZERO && !input.pointer.any_down());
        let since = match self.memory.pointed {
            Some((known, since)) if known == index && (is_quiet || time - since >= WAIT) => since,
            _ => time,
        };

        self.memory.pointed = Some((index, since));
        if time - since < WAIT {
            #[allow(clippy::cast_possible_truncation, reason = "es menos de un segundo")]
            ui.ctx()
                .request_repaint_after_secs((WAIT - (time - since)) as f32);
            return;
        }
        self.bubble(ui, place, &text);
    }

    fn help_of(&self, index: usize) -> Option<&str> {
        self.model
            .at(index)
            .companions
            .iter()
            .find_map(|&companion| match &self.model.at(companion).content {
                Content::Tooltip(help)
                    if self.model.at(companion).look.is_enabled && !help.text.is_empty() =>
                {
                    Some(help.text.as_str())
                }
                _ => None,
            })
    }

    fn bubble(&self, ui: &Ui, place: Pos2, text: &str) {
        egui::Area::new(Id::unique("ayuda"))
            .order(egui::Order::Tooltip)
            .fixed_pos(place + vec2(12.0, 20.0))
            .constrain_to(self.window.shrink(4.0))
            .interactable(false)
            .show(ui.ctx(), |ui| {
                egui::Frame::popup(ui.style())
                    .corner_radius(4.0)
                    .inner_margin(egui::Margin::symmetric(9, 5))
                    .show(ui, |ui| {
                        ui.set_max_width(320.0);

                        let response = ui.label(egui::RichText::new(text).size(13.0));

                        ui.ctx().accesskit_node_builder(response.id, |node| {
                            node.set_role(egui::accesskit::Role::Tooltip);
                        });
                    });
            });
    }

    /// Pone el puntero que pidió el programa para lo que se señala.
    fn show_cursor(&self, ui: &Ui) {
        let Some(place) = self.memory.pointer else {
            return;
        };
        let wanted = self
            .under(ui, place)
            .into_iter()
            .rev()
            .find_map(|index| self.model.at(index).look.cursor);

        if let Some(cursor) = wanted {
            ui.ctx().set_cursor_icon(match cursor {
                Cursor::Normal => CursorIcon::Default,
                Cursor::Pointer => CursorIcon::PointingHand,
                Cursor::Text => CursorIcon::Text,
                Cursor::Wait => CursorIcon::Wait,
                Cursor::Cross => CursorIcon::Crosshair,
                Cursor::Move => CursorIcon::Move,
                Cursor::Forbidden => CursorIcon::NotAllowed,
            });
        }
    }

    /// Escribe un texto de una línea.
    fn write(
        &self,
        ui: &Ui,
        place: Pos2,
        anchor: Align2,
        text: &str,
        font: egui::FontId,
        color: Color32,
    ) -> Rect {
        ui.painter().text(place, anchor, text, font, color)
    }
}
