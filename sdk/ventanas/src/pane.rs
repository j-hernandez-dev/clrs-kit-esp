//! Lo que hay dentro de una ventana, sin lo que pone el sistema: recibe lo que hace la persona y da lo que hay que dibujar.

use std::collections::VecDeque;

use clrs_vm::gui::{Content, Datum, Key, Kind, Model, Shared};
use egui::epaint::textures::TexturesDelta;
use egui::{Context, Event, FullOutput, Popup, RawInput, UiBuilder};

use crate::keys::{Use, use_of};
use crate::theme;
use crate::view::title_bar::{self, BarAct, TitleBar};
use crate::view::{self, Act, Memory};

/// Qué enseña una ventana.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Subject {
    /// Una `Ventana` o un `Dialogo`.
    Window(usize),
    /// Una alerta abierta, por su número.
    Alert(u64),
}

/// Una tecla que se pulsa o se suelta, y lo que significa para egui.
#[derive(Debug, Clone)]
pub struct KeyPress {
    pub key: Key,
    pub is_down: bool,
    pub events: Vec<Event>,
}

/// Una tecla que espera a que el programa decida si se usa.
struct Held {
    question: Option<u64>,
    events: Vec<Event>,
}

/// Lo que hay dentro de una ventana.
pub struct Pane {
    pub context: Context,
    pub subject: Subject,
    memory: Memory,
    /// Las teclas que esperan una respuesta, y las que llegaron después.
    held: VecDeque<Held>,
    /// Lo que ya se puede usar.
    ready: Vec<Event>,
    /// A qué componente hay que dar el teclado cuando se vea.
    wish: Option<usize>,
    /// Su barra de título, si el sistema no la dibuja.
    pub bar: Option<TitleBar>,
    /// Las letras y las imágenes que cambiaron al medir: van con el primer dibujo.
    textures: TexturesDelta,
}

/// Lo que da dibujar una ventana.
pub struct Frame {
    pub output: FullOutput,
    /// Las direcciones que hay que abrir en el navegador.
    pub links: Vec<String>,
    /// Si la persona hizo algo, y el programa tiene que enterarse.
    pub has_news: bool,
    /// Lo que mide ahora lo que contiene.
    pub sizes: Option<Sizes>,
    /// Lo que hizo la persona en la barra de título propia.
    pub bar: Option<BarAct>,
    /// Los iconos que pide el programa y no existen.
    pub unknown_icons: Vec<String>,
}

/// Lo que mide una ventana y lo mínimo que puede medir.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Sizes {
    pub natural: [f32; 2],
    pub minimum: [f32; 2],
}

impl Pane {
    pub fn new(subject: Subject) -> Self {
        let context = Context::default();

        theme::prepare(&context);
        Self {
            context,
            subject,
            memory: Memory::default(),
            held: VecDeque::new(),
            ready: Vec::new(),
            wish: None,
            bar: None,
            textures: TexturesDelta::default(),
        }
    }

    /// Lo que mide la ventana antes de verse por primera vez. Después, lo dice cada dibujo.
    pub fn sizes(&mut self, model: &Model, scale: f32) -> Option<Sizes> {
        let mut sizes = None;
        let mut input = RawInput::default();

        // Las letras se ajustan a los puntos de la pantalla.
        if let Some(viewport) = input.viewports.get_mut(&input.viewport_id) {
            viewport.native_pixels_per_point = Some(scale);
        }

        let output = self.context.run_ui(input, |ui| {
            sizes = sizes_of(ui, model, self.subject, self.bar.as_ref());
        });

        self.textures.append(output.textures_delta);
        sizes
    }

    /// Si hay algo que flota encima: entonces `Escape` lo cierra a él, y no a la ventana.
    fn has_floating(&self) -> bool {
        Popup::is_any_open(&self.context) || self.memory.has_floating()
    }

    /// Si alguna tecla espera a que el programa decida.
    pub fn is_waiting(&self) -> bool {
        !self.held.is_empty()
    }

    /// Recibe una tecla. Si el programa la atiende, espera su respuesta antes de usarla.
    pub fn press(&mut self, shared: &Shared, press: KeyPress) {
        let Subject::Window(window) = self.subject else {
            self.ready.extend(press.events);
            return;
        };
        let mut model = shared.lock();
        let focused = self
            .context
            .memory(egui::Memory::focused)
            .and_then(|focused| self.memory.owners.get(&focused).copied())
            .filter(|&index| model.at(index).is_alive)
            .unwrap_or(window);
        let used = use_of(&model, focused, &press.key);
        let question = if press.is_down && used != Use::Writing {
            model.press_key(focused, &press.key, used == Use::Own)
        } else {
            if !press.is_down {
                model.release_key(focused, &press.key);
            }
            None
        };

        self.held.push_back(Held {
            question,
            events: press.events,
        });
        self.settle(&mut model);
        drop(model);
        shared.wake();
    }

    /// Usa las teclas que ya tienen respuesta, en orden.
    fn settle(&mut self, model: &mut Model) {
        while let Some(held) = self.held.front() {
            let is_prevented = match held.question {
                None => false,
                Some(question) => match model.take_reply(question) {
                    Some(is_prevented) => is_prevented,
                    None => return,
                },
            };

            if let Some(held) = self.held.pop_front()
                && !is_prevented
            {
                self.ready.extend(held.events);
            }
        }
    }

    /// Dibuja la ventana.
    pub fn frame(&mut self, shared: &Shared, mut input: RawInput, is_blocked: bool) -> Frame {
        let mut model = shared.lock();
        let mut acts: Vec<Act> = Vec::new();
        let mut chosen = None;
        let mut sizes = None;
        let mut bar = None;

        self.settle(&mut model);
        input.events.append(&mut self.ready);
        theme::choose(&self.context, model.theme);

        let closes = self.closes_with_escape(&model, &input.events);
        let mut output = self.context.run_ui(input, |ui| {
            let mut area = ui.max_rect();

            if let Some(own) = &self.bar {
                bar = title_bar::draw(ui, area, own);
                area.min.y += title_bar::HEIGHT;
            }

            let ui = &mut ui.new_child(UiBuilder::new().max_rect(area));

            // Si egui dibuja otra vez el mismo cuadro, sólo vale la última.
            match self.subject {
                Subject::Window(window) if model.at(window).is_alive => {
                    acts = view::draw(ui, &model, window, &mut self.memory);
                }
                Subject::Alert(operation) => {
                    if let Some(alert) = alert_of(&model, operation) {
                        chosen = view::draw_alert(ui, alert);
                    }
                }
                Subject::Window(_) => {}
            }
            if is_blocked {
                view::draw_veil(ui);
            }
            // Sin barra del sistema, tampoco hay un borde que la separe de lo de detrás.
            if self.bar.as_ref().is_some_and(|bar| !bar.is_maximized) {
                view::draw_border(ui);
            }
            sizes = sizes_of(ui, &model, self.subject, self.bar.as_ref());
        });
        let mut textures = std::mem::take(&mut self.textures);

        textures.append(output.textures_delta);
        output.textures_delta = textures;

        let mut has_news = !acts.is_empty() || closes || chosen.is_some();

        for act in acts {
            act(&mut model);
        }
        if closes || chosen.is_some() {
            self.close(&mut model, chosen);
        }
        self.give_focus(&mut model);

        let links = model.take_links();

        drop(model);
        if has_news {
            shared.wake();
            self.context.request_repaint();
        }
        has_news |= !links.is_empty();
        Frame {
            output,
            links,
            has_news,
            sizes,
            bar,
            unknown_icons: std::mem::take(&mut self.memory.unknown_icons),
        }
    }

    /// `Escape` cierra una alerta o un `Dialogo`, si no hay nada que flote encima.
    fn closes_with_escape(&self, model: &Model, events: &[Event]) -> bool {
        let has_escape = events.iter().any(|event| {
            matches!(
                event,
                Event::Key {
                    key: egui::Key::Escape,
                    pressed: true,
                    ..
                }
            )
        });

        has_escape
            && !self.has_floating()
            && match self.subject {
                Subject::Alert(_) => true,
                Subject::Window(window) => model.at(window).kind() == Kind::Dialog,
            }
    }

    /// La persona cierra la ventana, o elige un botón de una alerta.
    pub fn close(&self, model: &mut Model, button: Option<usize>) {
        match self.subject {
            Subject::Window(window) => model.ask_to_close(window),
            Subject::Alert(operation) => {
                let answer = alert_of(model, operation).and_then(|alert| {
                    button
                        .filter(|&button| button < alert.buttons.len())
                        .or(alert.cancel_button)
                });

                #[allow(clippy::cast_precision_loss, reason = "no hay tantos botones")]
                model.answer_dialog(operation, answer.map(|button| Datum::Number(button as f64)));
            }
        }
    }

    /// Da el teclado al componente que pidió el programa.
    fn give_focus(&mut self, model: &mut Model) {
        if let Subject::Window(window) = self.subject
            && let Some(wish) = model.take_focus_wish(window)
        {
            self.wish = Some(wish);
        }
        if let Some(wish) = self.wish
            && let Some(&target) = self.memory.targets.get(&wish)
        {
            self.wish = None;
            self.context
                .memory_mut(|memory| memory.request_focus(target));
            self.context.request_repaint();
        }
    }
}

fn sizes_of(
    ui: &egui::Ui,
    model: &Model,
    subject: Subject,
    bar: Option<&TitleBar>,
) -> Option<Sizes> {
    let own = match subject {
        Subject::Window(window) if model.at(window).is_alive => {
            let [natural, minimum] = view::window_size(ui, model, window);

            Some(Sizes { natural, minimum })
        }
        Subject::Window(_) => None,
        Subject::Alert(operation) => alert_of(model, operation).map(|alert| {
            let size = view::alert_size(ui.ctx(), alert);

            Sizes {
                natural: size,
                minimum: size,
            }
        }),
    };

    own.map(|mut own| {
        if let Some(bar) = bar {
            let width = title_bar::width(ui, bar).min(480.0);

            own.natural[0] = own.natural[0].max(width);
            own.natural[1] += title_bar::HEIGHT;
            own.minimum[1] += title_bar::HEIGHT;
        }
        own
    })
}

/// La alerta de un diálogo abierto.
pub fn alert_of(model: &Model, operation: u64) -> Option<&clrs_vm::gui::Alert> {
    model
        .dialogs()
        .iter()
        .find(|dialog| dialog.operation == operation)
        .and_then(|dialog| match &dialog.content {
            Content::Alert(alert) => Some(alert),
            _ => None,
        })
}

/// Las ventanas que se tienen que ver, en el orden en que se crearon, y las alertas abiertas.
pub fn wanted(model: &Model) -> Vec<Subject> {
    model
        .windows()
        .filter(|&window| model.at(window).look.is_visible)
        .map(Subject::Window)
        .chain(
            model
                .dialogs()
                .iter()
                .filter(|dialog| matches!(dialog.content, Content::Alert(_)))
                .map(|dialog| Subject::Alert(dialog.operation)),
        )
        .collect()
}

/// Si una ventana está bloqueada: otra modal espera a que la cierren.
pub fn is_blocked(model: &Model, subject: Subject) -> bool {
    let order = wanted(model);
    let Some(own) = order.iter().position(|&other| other == subject) else {
        return false;
    };

    order.iter().enumerate().any(|(place, &other)| {
        other != subject
            && match other {
                Subject::Alert(operation) => {
                    let blocks = alert_of(model, operation).is_some_and(|alert| alert.is_modal);
                    let parent = model
                        .dialogs()
                        .iter()
                        .find(|dialog| dialog.operation == operation)
                        .and_then(|dialog| dialog.parent);

                    // Sin ventana, bloquea a todas; con una, a ella.
                    blocks
                        && place > own
                        && parent.is_none_or(|parent| subject == Subject::Window(parent))
                }
                Subject::Window(window) => {
                    matches!(&model.at(window).content, Content::Window(own) if own.is_modal)
                        && !depends_on(model, subject, window)
                }
            }
    })
}

/// Si algo se abrió desde una ventana, o desde otra que se abrió desde ella.
fn depends_on(model: &Model, subject: Subject, window: usize) -> bool {
    let first = match subject {
        Subject::Window(own) => model.at(own).owner,
        Subject::Alert(operation) => model
            .dialogs()
            .iter()
            .find(|dialog| dialog.operation == operation)
            .and_then(|dialog| dialog.parent),
    };

    std::iter::successors(first, |&own| model.at(own).owner).any(|own| own == window)
}
