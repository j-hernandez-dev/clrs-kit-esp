//! `BarraMenu`, `BotonMenu`, `MenuContextual` y `MigasPan`.

use clrs_vm::gui::{Breadcrumbs, Content, Kind, MenuButton, Model, Orientation};
use egui::accesskit::{HasPopup, Role};
use egui::{
    Align2, Color32, Context, CursorIcon, Id, Key, Order, Popup, Pos2, Rect, Sense, SetOpenCommand,
    Stroke, Ui, UiBuilder, WidgetInfo, pos2, vec2,
};

use super::pieces::{Look, is_dismissed, move_between, select_all, text_width, zone};
use super::{Drawing, colors};
use crate::layout::Size;
use crate::theme::{CONTROL, ROW, TEXT, WINDOW_MARGIN, normal};

/// El alto de una barra de menú.
pub const BAR: f32 = 33.0;
/// Lo que deja libre alrededor una lista que flota, con su borde.
const POPUP_MARGIN: f32 = 10.0;
/// Lo que separa el campo de búsqueda de una lista de sus opciones.
const SEARCH_GAP: f32 = 8.0;
/// Lo que separa dos elementos de unas migas.
const STEP: f32 = 24.0;

/// Un menú contextual abierto.
#[derive(Debug, Clone, Copy)]
pub struct OpenMenu {
    /// El menú, si el programa puso uno.
    menu: Option<usize>,
    /// El campo donde se abrió, que tiene además sus opciones de edición.
    field: Option<Id>,
    place: Pos2,
    /// Si se acaba de abrir: la pulsación que lo abrió no lo cierra.
    is_new: bool,
}

/// Lo que se puede hacer con el texto de un campo.
const EDITING: [&str; 4] = ["Cortar", "Copiar", "Pegar", "Seleccionar todo"];

pub fn bar_width(context: &Context, model: &Model, index: usize) -> f32 {
    let titles: f32 = model
        .at(index)
        .children
        .iter()
        .filter_map(|&menu| match &model.at(menu).content {
            Content::Options(own) => Some(own.title.as_str()),
            _ => None,
        })
        .map(|title| width(context, title) + 20.0)
        .sum();

    // Va de borde a borde: el margen de la ventana no cuenta.
    (titles + 16.0 - 2.0 * WINDOW_MARGIN).max(40.0)
}

fn width(context: &Context, text: &str) -> f32 {
    context.fonts_mut(|fonts| {
        fonts
            .layout_no_wrap(text.to_owned(), normal(TEXT), Color32::PLACEHOLDER)
            .size()
            .x
            .ceil()
    })
}

pub fn route_width(context: &Context, own: &Breadcrumbs) -> Size {
    #[allow(clippy::cast_precision_loss, reason = "no hay tantos")]
    let gaps = STEP * own.route.len().saturating_sub(1) as f32;
    let natural = own
        .route
        .iter()
        .map(|step| width(context, step))
        .sum::<f32>()
        + gaps
        + 8.0;

    Size::new(natural.min(gaps + 60.0), natural)
}

/// Si lo primero que se ve de algo es una barra de menú: entonces va pegada al borde de la ventana.
pub fn starts_with_bar(model: &Model, index: usize) -> bool {
    let component = model.at(index);

    match &component.content {
        _ if component.kind() == Kind::MenuBar => component.look.is_visible,
        Content::Stack(own) if own.orientation == Orientation::Vertical => component
            .children
            .iter()
            .find(|&&child| model.at(child).look.is_visible)
            .is_some_and(|&child| model.at(child).kind() == Kind::MenuBar),
        _ => false,
    }
}

/// Si lo último que se ve de algo es una barra de estado: también va pegada al borde.
pub fn ends_with_bar(model: &Model, index: usize) -> bool {
    let component = model.at(index);

    match &component.content {
        Content::StatusBar(_) => component.look.is_visible,
        Content::Stack(own) if own.orientation == Orientation::Vertical => component
            .children
            .iter()
            .rfind(|&&child| model.at(child).look.is_visible)
            .is_some_and(|&child| model.at(child).kind() == Kind::StatusBar),
        _ => false,
    }
}

/// Lo que mide lo que abre un componente encima de la ventana. Nada, si no abre nada.
fn floating_size(model: &Model, index: usize) -> Option<[f32; 2]> {
    const SHOWN: usize = 8;

    #[allow(clippy::cast_precision_loss, reason = "se ven muy pocas")]
    let list = |count: usize| {
        // El ancho de una lista ya es, como poco, el de quien la abre.
        (count > 0).then(|| [0.0, ROW.mul_add(count.min(SHOWN) as f32, POPUP_MARGIN)])
    };

    match &model.at(index).content {
        Content::ColorPicker(_) => Some(colors::PANEL_SIZE),
        Content::DropDown(own) => list(own.options.len()).map(|[width, height]| {
            let search = if own.has_search {
                CONTROL + SEARCH_GAP
            } else {
                0.0
            };

            [width, height + search]
        }),
        Content::ComboBox(own) => list(own.options().len()),
        Content::MenuButton(own) => list(own.options.len()),
        Content::MenuBar(_) => list(
            model
                .at(index)
                .children
                .iter()
                .map(|&menu| model.options(menu).len())
                .max()?,
        ),
        _ => None,
    }
}

/// Lo que necesita medir una ventana para que se vea entero lo que se abre en ella: lo que flota no puede salir de su ventana.
pub fn floating_room(model: &Model, window: usize) -> [f32; 2] {
    // Lo que lo separa de los bordes.
    const GAP: f32 = 16.0;

    let mut pending = vec![window];
    let mut room = [0.0_f32; 2];

    while let Some(index) = pending.pop() {
        if !model.at(index).look.is_visible && index != window {
            continue;
        }
        pending.extend(&model.at(index).children);
        if let Some(size) = floating_size(model, index) {
            for axis in 0..2 {
                room[axis] = room[axis].max(size[axis] + GAP);
            }
        }
    }
    room
}

impl Drawing<'_> {
    /// Un botón que abre sus opciones debajo.
    pub fn menu_button(&mut self, ui: &mut Ui, index: usize, area: Rect, own: &MenuButton) {
        let id = Self::id(index).with("menú");
        // Sin opciones no hay nada que abrir.
        let is_usable = self.model.is_usable(index);
        let mut inside = ui.new_child(UiBuilder::new().max_rect(area));
        let ui = &mut inside;

        if !is_usable && ui.is_enabled() {
            ui.disable();
        }

        let look = Look {
            icon: own.face.icon.as_deref(),
            // Un icono solo se lee con el nombre que le dio el programa.
            name: if own.face.text.is_empty() {
                &self.model.at(index).id
            } else {
                &own.face.text
            },
            has_frame: own.face.has_frame,
            has_arrow: true,
            ..Look::new(&own.face.text)
        };
        let response = self.push_button(ui, id, area, self.sense(index, Sense::click()), &look);
        let is_open = Popup::is_id_open(ui.ctx(), Popup::default_response_id(&response));

        ui.ctx().accesskit_node_builder(id, |node| {
            node.set_has_popup(HasPopup::Menu);
            node.set_expanded(is_open);
        });
        if !is_usable {
            return;
        }
        self.own(index, id);

        // La flecha abajo también lo abre.
        let opens_down =
            !is_open && response.has_focus() && ui.input(|input| input.key_pressed(Key::ArrowDown));
        let open = opens_down.then_some(SetOpenCommand::Bool(true));

        if let Some(option) =
            self.floating_list(ui, &response, &own.options, None, Role::MenuItem, open)
        {
            self.act(move |model| model.choose_option(index, option));
        }
    }

    pub fn menu_bar(&mut self, ui: &mut Ui, index: usize, area: Rect) {
        let id = Self::id(index).with("barra");
        let colors = self.colors;
        // De borde a borde, si está arriba del todo.
        let is_at_top = (area.min.y - self.window.min.y).abs() < 1.0;
        let bar = if is_at_top {
            Rect::from_min_max(
                pos2(self.window.min.x, area.min.y),
                pos2(self.window.max.x, area.max.y),
            )
        } else {
            area
        };
        let mut inside = zone(ui, id, bar, Role::MenuBar, &self.model.at(index).id);
        let ui = &mut inside;
        let menus = self.model.at(index).children.clone();
        let popups: Vec<_> = menus
            .iter()
            .map(|&menu| Self::id(menu).with("lista"))
            .collect();
        let open = popups
            .iter()
            .position(|&popup| Popup::is_id_open(ui.ctx(), popup));
        let mut left = bar.min.x + 8.0;

        ui.set_clip_rect(bar.intersect(ui.clip_rect().expand(WINDOW_MARGIN)));
        ui.painter().hline(
            bar.x_range(),
            bar.max.y - 0.5,
            Stroke::new(1.0, colors.line),
        );
        for (place, &menu) in menus.iter().enumerate() {
            let Content::Options(own) = &self.model.at(menu).content else {
                continue;
            };
            let is_usable = self.model.is_usable(menu);
            let title = Rect::from_min_size(
                pos2(left, bar.min.y + 2.0),
                vec2(text_width(ui, &own.title, normal(TEXT)) + 20.0, ROW),
            );
            let title_id = Self::id(menu).with("título");
            let mut own_ui = ui.new_child(
                UiBuilder::new()
                    .scope_id(title_id.with("zona"))
                    .max_rect(title),
            );

            if !is_usable {
                own_ui.disable();
            }
            left = title.max.x;

            let look = Look {
                role: Role::MenuItem,
                has_frame: false,
                ..Look::new(&own.title)
            };
            let response = self.push_button(
                &own_ui,
                title_id,
                title,
                self.sense(index, Sense::click()),
                &look,
            );

            ui.ctx()
                .accesskit_node_builder(title_id, |node| node.set_has_popup(HasPopup::Menu));
            if !is_usable {
                continue;
            }
            self.own(index, title_id);

            // Con uno abierto, basta señalar otro o usar las flechas.
            let mut command = None;

            if let Some(open) = open
                && open != place
                && response.hovered()
            {
                command = Some(SetOpenCommand::Bool(true));
            }
            if open == Some(place)
                && let Some(next) = self.next_menu(ui, &menus, place)
            {
                Popup::open_id(ui.ctx(), popups[next]);
                continue;
            }
            if response.has_focus() && ui.input(|input| input.key_pressed(Key::ArrowDown)) {
                command = Some(SetOpenCommand::Bool(true));
            }

            let mut chosen = None;

            let is_dismissed = is_dismissed(ui, popups[place]);

            Popup::menu(&response)
                .id(popups[place])
                .open_memory(
                    command.or_else(|| response.clicked().then_some(SetOpenCommand::Toggle)),
                )
                .gap(2.0)
                .show(|ui| chosen = self.menu_options(ui, popups[place], &own.options, 150.0));
            if chosen.is_some() || is_dismissed {
                response.request_focus();
            }
            if let Some(option) = chosen {
                self.act(move |model| model.choose_option(menu, option));
            }
        }
    }

    /// Las opciones de un menú. Da la que se elige.
    fn menu_options(&self, ui: &mut Ui, id: Id, options: &[String], minimum: f32) -> Option<usize> {
        let mut chosen = None;
        let widest = options
            .iter()
            .map(|option| text_width(ui, option, normal(TEXT)) + 20.0)
            .fold(minimum, f32::max);
        let ids: Vec<_> = (0..options.len()).map(|option| id.with(option)).collect();

        ui.spacing_mut().item_spacing.y = 0.0;
        for (option, text) in options.iter().enumerate() {
            if self
                .option(ui, ids[option], widest, Role::MenuItem, text, false)
                .clicked()
            {
                chosen = Some(option);
                ui.close();
            }
        }
        move_between(ui, &ids, None);
        chosen
    }

    /// El menú al que llevan las flechas a los lados, si alguno se puede abrir.
    fn next_menu(&self, ui: &Ui, menus: &[usize], place: usize) -> Option<usize> {
        let step = ui.input(|input| {
            if input.key_pressed(Key::ArrowRight) {
                Some(1)
            } else if input.key_pressed(Key::ArrowLeft) {
                Some(menus.len() - 1)
            } else {
                None
            }
        })?;

        (1..menus.len())
            .map(|times| (place + step * times) % menus.len())
            .find(|&next| self.model.is_usable(menus[next]))
    }

    // ---- Menús contextuales

    /// Abre, dibuja y cierra los menús contextuales de una ventana.
    pub fn menus(&mut self, ui: &Ui, window: usize) {
        self.open_menu(ui, window);

        let Some(mut open) = self.memory.menu.take() else {
            return;
        };
        let (own, options) =
            open.menu
                .map_or((&[][..], None), |menu| match &self.model.at(menu).content {
                    Content::Options(own) if self.model.is_usable(menu) => {
                        (own.options.as_slice(), Some(menu))
                    }
                    _ => (&[][..], None),
                });
        let editing = if open.field.is_some() {
            EDITING.len()
        } else {
            0
        };
        let all: Vec<_> = EDITING[..editing]
            .iter()
            .map(|&text| text.to_owned())
            .chain(own.iter().cloned())
            .collect();

        if all.is_empty() {
            return;
        }

        let mut chosen = None;
        let id = Id::unique("menú contextual");
        let area = egui::Area::new(id)
            .order(Order::Foreground)
            .fixed_pos(open.place)
            .constrain_to(self.window.shrink(4.0))
            .show(ui.ctx(), |ui| {
                egui::Frame::popup(ui.style()).show(ui, |ui| {
                    chosen = self.menu_options(ui, id.with("opciones"), &all, 150.0);
                });
            });
        let (is_outside, has_escape) = ui.input(|input| {
            (
                input.pointer.any_pressed()
                    && input
                        .pointer
                        .interact_pos()
                        .is_some_and(|place| !area.response.rect.contains(place)),
                input.key_pressed(Key::Escape) || !input.focused,
            )
        });

        if let Some(chosen) = chosen {
            if chosen < editing {
                self.edit_field(ui, open.field, chosen);
            } else if let Some(menu) = options {
                let option = chosen - editing;

                self.act(move |model| model.choose_option(menu, option));
            }
        } else if open.is_new || !(is_outside || has_escape) {
            open.is_new = false;
            self.memory.menu = Some(open);
        }
        if self.memory.menu.is_none()
            && let Some(field) = open.field
        {
            ui.memory_mut(|memory| memory.request_focus(field));
        }
    }

    /// Mira si se pide un menú: con el botón derecho, con la tecla Menú o con `Mayús` + `F10`.
    fn open_menu(&mut self, ui: &Ui, window: usize) {
        let (clicked, asked) = ui.input_mut(|input| {
            let clicked = input
                .pointer
                .secondary_pressed()
                .then(|| input.pointer.interact_pos())
                .flatten();

            (clicked, input.consume_key(egui::Modifiers::SHIFT, Key::F10))
        });
        let focused = ui.memory(egui::Memory::focused);
        let (chain, place) = if let Some(place) = clicked {
            (self.under(ui, place), place)
        } else if asked {
            let index = focused
                .and_then(|focused| self.memory.owners.get(&focused).copied())
                .unwrap_or(window);
            let mut chain: Vec<_> =
                std::iter::successors(Some(index), |&at| self.model.at(at).parent).collect();
            let place = focused
                .and_then(|focused| ui.ctx().read_response(focused))
                .map_or_else(|| self.window.center(), |response| response.rect.center());

            chain.reverse();
            (chain, place)
        } else {
            return;
        };
        // Lo más de dentro primero.
        let menu = chain.iter().rev().find_map(|&index| {
            self.model
                .at(index)
                .companions
                .iter()
                .copied()
                .find(|&menu| {
                    self.model.at(menu).kind() == Kind::ContextMenu && self.model.is_usable(menu)
                })
        });
        let field = chain
            .last()
            .filter(|&&index| {
                self.model.is_responsive(index)
                    && matches!(
                        self.model.at(index).content,
                        Content::Entry(_)
                            | Content::TextArea(_)
                            | Content::NumberField(_)
                            | Content::ComboBox(_)
                            | Content::TimePicker(_)
                    )
            })
            .and_then(|index| self.memory.targets.get(index).copied());

        if menu.is_some() || field.is_some() {
            self.memory.menu = Some(OpenMenu {
                menu,
                field,
                place,
                is_new: true,
            });
            if let Some(field) = field {
                ui.memory_mut(|memory| memory.request_focus(field));
            }
        }
    }

    /// Hace algo con el texto de un campo.
    #[allow(clippy::unused_self, reason = "va con las demás")]
    fn edit_field(&self, ui: &Ui, field: Option<Id>, chosen: usize) {
        use egui::ViewportCommand;

        let Some(field) = field else {
            return;
        };

        ui.memory_mut(|memory| memory.request_focus(field));
        match chosen {
            0 => ui.ctx().send_viewport_cmd(ViewportCommand::RequestCut),
            1 => ui.ctx().send_viewport_cmd(ViewportCommand::RequestCopy),
            2 => ui.ctx().send_viewport_cmd(ViewportCommand::RequestPaste),
            _ => select_all(ui, field),
        }
    }

    // ---- Migas de pan

    pub fn breadcrumbs(&mut self, ui: &mut Ui, index: usize, area: Rect, own: &Breadcrumbs) {
        let colors = self.colors;
        let mut left = area.min.x + 4.0;
        let last = own.route.len().saturating_sub(1);
        let id = Self::id(index).with("migas");
        let mut inside = zone(ui, id, area, Role::Navigation, &self.model.at(index).id);
        let ui = &mut inside;

        ui.set_clip_rect(area.expand(4.0).intersect(ui.clip_rect()));
        for (step, text) in own.route.iter().enumerate() {
            let is_last = step == last;
            let place = Rect::from_min_size(
                pos2(left, area.min.y),
                vec2(text_width(ui, text, normal(TEXT)), area.height()),
            );
            let step_id = id.with(step);
            // El último informa de dónde se está: no se elige.
            let sense = if is_last {
                Sense::hover()
            } else {
                self.sense(index, Sense::click())
            };
            let mut response = ui.interact(place.expand2(vec2(4.0, 0.0)), step_id, sense);

            response.widget_info(|| {
                WidgetInfo::labeled(
                    if is_last { Role::Label } else { Role::Link },
                    ui.is_enabled(),
                    text,
                )
            });
            if !is_last {
                self.own(index, step_id);
                response = response.on_hover_cursor(CursorIcon::PointingHand);
                if response.hovered() {
                    ui.painter()
                        .rect_filled(place.expand2(vec2(4.0, 0.0)), 3.0, colors.hovered);
                }
            }
            self.write(
                ui,
                place.left_center(),
                Align2::LEFT_CENTER,
                text,
                normal(TEXT),
                if is_last {
                    colors.text
                } else {
                    colors.accent_text
                },
            );
            self.focus_ring(ui, place.expand2(vec2(3.0, -1.0)), &response, 3.0);
            left = place.max.x;
            if !is_last {
                crate::icons::draw(
                    ui.painter(),
                    "pan-end",
                    pos2(left + STEP / 2.0, area.center().y),
                    12.0,
                    colors.soft,
                );
                left += STEP;
            }
            if response.clicked() && !is_last {
                self.act(move |model| model.choose_step(index, step));
            }
        }
    }
}
