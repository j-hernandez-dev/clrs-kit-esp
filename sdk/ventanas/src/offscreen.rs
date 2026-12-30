//! Ventanas que no se ven: se dibujan en una imagen y las usa un programa en lugar de una persona.
//!
//! Sirven para probar programas con ventanas en cualquier equipo, también sin escritorio. Todo es lo mismo que en una ventana de
//! verdad, menos lo que pone el sistema.

mod raster;

use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use clrs_vm::gui::{Datum, FileAction, Model, Screen, Shared};
use egui::accesskit::{NodeId, Role, Toggled, TreeUpdate};
use egui::{Event, Modifiers, PointerButton, Pos2, RawInput, Rect, pos2, vec2};

use crate::keys::{name_of, special_name};
use crate::pane::{KeyPress, Pane, Subject, is_blocked, wanted};
pub use raster::Picture;

/// Una pantalla que no se ve. El programa la usa en un hilo y quien hace de persona, en otro.
#[derive(Default)]
pub struct Offscreen {
    state: Mutex<State>,
    changed: Condvar,
}

#[derive(Default)]
struct State {
    shared: Option<Arc<Shared>>,
    /// Si el programa terminó.
    is_closed: bool,
}

impl Screen for Offscreen {
    fn open(&self, shared: &Arc<Shared>) -> Result<(), String> {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);

        state.shared = Some(Arc::clone(shared));
        state.is_closed = false;
        self.changed.notify_all();
        Ok(())
    }

    fn refresh(&self) {
        self.changed.notify_all();
    }

    fn close(&self) {
        self.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .is_closed = true;
        self.changed.notify_all();
    }
}

impl Offscreen {
    /// Espera a que el programa abra su pantalla.
    pub fn viewer(&self, limit: Duration) -> Option<Viewer> {
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let (state, _) = self
            .changed
            .wait_timeout_while(state, limit, |state| state.shared.is_none())
            .unwrap_or_else(PoisonError::into_inner);

        state.shared.clone().map(Viewer::new)
    }

    /// Si el programa terminó.
    pub fn is_closed(&self) -> bool {
        self.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .is_closed
    }
}

/// Algo que se ve en una ventana, como lo cuenta un lector de pantalla.
#[derive(Debug, Clone, PartialEq)]
pub struct Seen {
    /// Su papel.
    pub role: Role,
    /// Cómo se llama.
    pub name: String,
    /// Lo que vale: un texto o un número.
    pub value: Option<String>,
    /// Dónde está.
    pub area: Rect,
    /// Si está elegido, si es de lo que se elige.
    pub is_selected: Option<bool>,
    /// Si está marcado, si es de lo que se marca.
    pub is_checked: Option<bool>,
    /// Si está abierto, si es de lo que se abre.
    pub is_open: Option<bool>,
    /// Si se puede usar.
    pub is_enabled: bool,
    /// Si tiene el teclado.
    pub has_focus: bool,
}

impl std::fmt::Display for Seen {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let [left, top] = [self.area.min.x, self.area.min.y];
        let [width, height] = [self.area.width(), self.area.height()];

        write!(
            formatter,
            "{:?} «{}» {left:.0},{top:.0} {width:.0}×{height:.0}",
            self.role, self.name
        )?;
        if let Some(value) = &self.value {
            write!(formatter, " = {value}")?;
        }
        for (state, yes, no) in [
            (self.is_selected, "elegido", "sin elegir"),
            (self.is_checked, "marcado", "sin marcar"),
            (self.is_open, "abierto", "cerrado"),
        ] {
            if let Some(state) = state {
                write!(formatter, ", {}", if state { yes } else { no })?;
            }
        }
        if !self.is_enabled {
            write!(formatter, ", inactivo")?;
        }
        if self.has_focus {
            write!(formatter, ", con el teclado")?;
        }
        Ok(())
    }
}

/// Quien hace de persona: mira las ventanas y las usa.
pub struct Viewer {
    shared: Arc<Shared>,
    panes: HashMap<Subject, Glass>,
    time: f64,
    /// Los colores del sistema, que usa un programa si no elige otros.
    pub is_dark: bool,
    /// Las teclas que se mantienen pulsadas al usar el puntero.
    pub modifiers: Modifiers,
}

/// Una ventana que se mira.
struct Glass {
    pane: Pane,
    size: [f32; 2],
    events: Vec<Event>,
    modifiers: Modifiers,
    seen: Vec<Seen>,
    textures: raster::Textures,
    shapes: Vec<egui::epaint::ClippedPrimitive>,
}

/// El tiempo que pasa entre dos cuadros. Es poco: así, dos pulsaciones seguidas son una doble.
const STEP: f64 = 0.002;
/// Cuántos cuadros se dibujan como mucho hasta que nada cambie.
const SETTLING: usize = 12;

impl Viewer {
    /// Mira las ventanas de un programa.
    pub fn new(shared: Arc<Shared>) -> Self {
        Self {
            shared,
            panes: HashMap::new(),
            time: 1.0,
            is_dark: false,
            modifiers: Modifiers::NONE,
        }
    }

    /// Lo que comparte con el programa.
    pub const fn shared(&self) -> &Arc<Shared> {
        &self.shared
    }

    /// Lo que se ve ahora: las ventanas y las alertas, por su orden.
    pub fn subjects(&self) -> Vec<Subject> {
        wanted(&self.shared.lock())
    }

    /// La ventana con ese título, si se ve.
    pub fn window(&self, title: &str) -> Option<Subject> {
        let model = self.shared.lock();

        wanted(&model)
            .into_iter()
            .find(|&subject| title_of(&model, subject) == title)
    }

    /// Dibuja todas las ventanas hasta que nada cambie.
    pub fn look(&mut self) {
        let wanted = self.subjects();

        self.panes.retain(|subject, _| wanted.contains(subject));
        for subject in wanted {
            for _ in 0..SETTLING {
                if !self.draw(subject) {
                    break;
                }
            }
        }
    }

    /// Dibuja una ventana. Dice si hay que volver a dibujarla enseguida.
    fn draw(&mut self, subject: Subject) -> bool {
        self.time += STEP;

        let glass = self.panes.entry(subject).or_insert_with(|| {
            let mut pane = Pane::new(subject);

            pane.context.enable_accesskit();
            // Una imagen no puede depender de cuándo se hace.
            pane.context
                .all_styles_mut(|style| style.visuals.text_cursor.blink = false);

            let size = pane
                .sizes(&self.shared.lock(), 1.0)
                .map_or([400.0, 300.0], |sizes| sizes.natural);

            Glass {
                pane,
                size,
                events: Vec::new(),
                modifiers: Modifiers::NONE,
                seen: Vec::new(),
                textures: raster::Textures::default(),
                shapes: Vec::new(),
            }
        });
        let is_blocked = is_blocked(&self.shared.lock(), subject);
        let modifiers = if glass.modifiers == Modifiers::NONE {
            self.modifiers
        } else {
            glass.modifiers
        };
        let mut events = vec![Event::ModifiersChanged(modifiers)];

        events.append(&mut glass.events);

        let input = RawInput {
            screen_rect: Some(Rect::from_min_size(Pos2::ZERO, glass.size.into())),
            time: Some(self.time),
            focused: true,
            events: if is_blocked { Vec::new() } else { events },
            system_theme: Some(if self.is_dark {
                egui::Theme::Dark
            } else {
                egui::Theme::Light
            }),
            ..RawInput::default()
        };
        let frame = glass.pane.frame(&self.shared, input, is_blocked);

        glass.textures.update(frame.output.textures_delta);
        glass.shapes = glass
            .pane
            .context
            .tessellate(frame.output.shapes, frame.output.pixels_per_point);
        if let Some(update) = frame.output.platform_output.accesskit_update {
            glass.seen = read(&update);
        }
        frame.has_news || glass.pane.context.has_requested_repaint()
    }

    /// Da un tamaño a una ventana, como si se arrastrara su borde.
    pub fn resize(&mut self, subject: Subject, size: [f32; 2]) {
        self.look();
        if let Some(glass) = self.panes.get_mut(&subject) {
            glass.size = size;
        }
        self.look();
    }

    /// Deja pasar un tiempo.
    pub fn wait(&mut self, seconds: f64) {
        self.time += seconds;
        self.look();
    }

    /// Todo lo que se ve en una ventana.
    pub fn seen(&self, subject: Subject) -> &[Seen] {
        self.panes
            .get(&subject)
            .map_or(&[], |glass| glass.seen.as_slice())
    }

    /// Lo primero que se ve con ese papel y ese nombre.
    pub fn find(&self, subject: Subject, role: Role, name: &str) -> Option<&Seen> {
        self.seen(subject)
            .iter()
            .find(|seen| seen.role == role && seen.name == name)
    }

    /// Una imagen de una ventana.
    pub fn picture(&self, subject: Subject) -> Option<Picture> {
        let glass = self.panes.get(&subject)?;

        Some(raster::paint(glass.size, &glass.shapes, &glass.textures))
    }

    fn send(&mut self, subject: Subject, events: impl IntoIterator<Item = Event>) {
        if let Some(glass) = self.panes.get_mut(&subject) {
            glass.events.extend(events);
        }
        self.look();
    }

    /// Mueve el puntero.
    pub fn point(&mut self, subject: Subject, place: Pos2) {
        self.send(subject, [Event::PointerMoved(place)]);
    }

    /// Pulsa y suelta un botón del puntero.
    pub fn click_at(&mut self, subject: Subject, place: Pos2, button: PointerButton) {
        let modifiers = self.modifiers;

        self.point(subject, place);
        for pressed in [true, false] {
            self.send(
                subject,
                [Event::PointerButton {
                    pos: place,
                    button,
                    pressed,
                    modifiers,
                }],
            );
        }
    }

    /// Pulsa algo que se ve. Dice si estaba.
    pub fn click(&mut self, subject: Subject, role: Role, name: &str) -> bool {
        self.look();

        let Some(place) = self
            .find(subject, role, name)
            .map(|seen| seen.area.center())
        else {
            return false;
        };

        self.click_at(subject, place, PointerButton::Primary);
        true
    }

    /// Lo mismo, dos veces seguidas.
    pub fn double_click(&mut self, subject: Subject, role: Role, name: &str) -> bool {
        // Lo separa de las pulsaciones anteriores.
        self.wait(1.0);
        self.click(subject, role, name) && self.click(subject, role, name)
    }

    /// Arrastra desde un punto hasta otro.
    pub fn drag(&mut self, subject: Subject, from: Pos2, to: Pos2) {
        const STEPS: u8 = 4;

        let button = |pressed, pos| Event::PointerButton {
            pos,
            button: PointerButton::Primary,
            pressed,
            modifiers: Modifiers::NONE,
        };

        self.point(subject, from);
        self.send(subject, [button(true, from)]);
        for step in 1..=STEPS {
            let along = f32::from(step) / f32::from(STEPS);

            self.point(subject, from + (to - from) * along);
        }
        self.send(subject, [button(false, to)]);
    }

    /// Mueve la rueda del ratón sobre un punto.
    pub fn scroll(&mut self, subject: Subject, place: Pos2, lines: f32) {
        self.point(subject, place);
        self.send(
            subject,
            [Event::MouseWheel {
                unit: egui::MouseWheelUnit::Line,
                delta: vec2(0.0, lines),
                phase: egui::TouchPhase::Move,
                source: egui::MouseWheelSource::Wheel,
                modifiers: Modifiers::NONE,
            }],
        );
        // El desplazamiento se suaviza en varios cuadros.
        for _ in 0..20 {
            self.wait(1.0 / 60.0);
        }
    }

    /// Pulsa y suelta una tecla.
    pub fn press(&mut self, subject: Subject, key: egui::Key, modifiers: Modifiers) {
        let name = special_name(key).map_or_else(
            || {
                let own = key.symbol_or_name();

                if modifiers.shift {
                    own.to_owned()
                } else {
                    own.to_lowercase()
                }
            },
            str::to_owned,
        );

        for pressed in [true, false] {
            let events = vec![Event::Key {
                key,
                physical_key: None,
                pressed,
                repeat: false,
                modifiers,
            }];

            self.press_named(subject, name.clone(), modifiers, pressed, events);
        }
    }

    /// Escribe un texto, letra por letra.
    pub fn write(&mut self, subject: Subject, text: &str) {
        for character in text.chars() {
            let events = vec![Event::Text(character.to_string())];

            self.press_named(subject, name_of(character), Modifiers::NONE, true, events);
            self.press_named(
                subject,
                name_of(character),
                Modifiers::NONE,
                false,
                Vec::new(),
            );
        }
    }

    fn press_named(
        &mut self,
        subject: Subject,
        name: String,
        modifiers: Modifiers,
        is_down: bool,
        events: Vec<Event>,
    ) {
        self.look();

        let shared = Arc::clone(&self.shared);

        if is_blocked(&shared.lock(), subject) {
            return;
        }
        if let Some(glass) = self.panes.get_mut(&subject) {
            glass.modifiers = modifiers;
            glass.pane.press(
                &shared,
                KeyPress {
                    key: clrs_vm::gui::Key {
                        name: Some(name),
                        code: 0,
                        modifiers: [
                            (modifiers.shift, "shift"),
                            (modifiers.ctrl, "control"),
                            (modifiers.alt, "alt"),
                        ]
                        .into_iter()
                        .filter(|(is_on, _)| *is_on)
                        .map(|(_, name)| name.to_owned())
                        .collect(),
                    },
                    is_down,
                    events,
                },
            );
        }
        self.look();
        // Si alguien puede impedir la tecla, hay que esperar a que lo decida.
        for _ in 0..100 {
            let is_waiting = self
                .panes
                .get(&subject)
                .is_some_and(|glass| glass.pane.is_waiting());

            if !is_waiting {
                break;
            }
            std::thread::sleep(Duration::from_millis(1));
            self.look();
        }
        if let Some(glass) = self.panes.get_mut(&subject) {
            glass.modifiers = Modifiers::NONE;
        }
    }

    /// Pide cerrar una ventana, como con el botón de su barra.
    pub fn close(&mut self, subject: Subject) {
        self.look();

        let shared = Arc::clone(&self.shared);

        if let Some(glass) = self.panes.get(&subject) {
            let mut model = shared.lock();

            if !is_blocked(&model, subject) {
                glass.pane.close(&mut model, None);
            }
        }
        shared.wake();
        self.look();
    }

    /// Si el programa espera a que se elija un archivo o una carpeta.
    pub fn is_asking_for_files(&self) -> bool {
        self.shared
            .lock()
            .dialogs()
            .iter()
            .any(|dialog| dialog.action.is_some())
    }

    /// Responde al diálogo de archivos que esté abierto. Dice cuál era.
    pub fn answer_files(&mut self, paths: Option<&[&str]>) -> Option<FileAction> {
        let mut model = self.shared.lock();
        let (operation, action) = model
            .dialogs()
            .iter()
            .find_map(|dialog| Some((dialog.operation, dialog.action?)))?;
        let answer = paths.map(|paths| {
            let mut paths = paths.iter().map(|path| Datum::Text((*path).to_owned()));

            if action.is_multiple() {
                Datum::Array(paths.collect())
            } else {
                paths.next().unwrap_or(Datum::Null)
            }
        });

        model.answer_dialog(operation, answer);
        drop(model);
        self.shared.wake();
        Some(action)
    }

    /// Espera a que se cumpla algo, mirando las ventanas mientras tanto.
    pub fn until(&mut self, limit: Duration, is_met: impl Fn(&Self) -> bool) -> bool {
        let start = Instant::now();

        loop {
            self.look();
            if is_met(self) {
                return true;
            }
            if start.elapsed() > limit {
                return false;
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    }
}

/// Lo que dice la barra de una ventana. Una alerta no tiene título: su mensaje.
fn title_of(model: &Model, subject: Subject) -> String {
    match subject {
        Subject::Window(window) => match &model.at(window).content {
            clrs_vm::gui::Content::Window(own) => own.title.clone(),
            _ => String::new(),
        },
        Subject::Alert(operation) => crate::pane::alert_of(model, operation)
            .map_or_else(String::new, |alert| alert.message.clone()),
    }
}

/// Lee lo que recibiría un lector de pantalla, de arriba abajo.
fn read(update: &TreeUpdate) -> Vec<Seen> {
    let nodes: HashMap<NodeId, _> = update.nodes.iter().map(|(id, node)| (*id, node)).collect();
    let mut seen = Vec::new();
    let mut pending = vec![update.tree.as_ref().map_or(update.focus, |tree| tree.root)];

    while let Some(id) = pending.pop() {
        let Some(node) = nodes.get(&id) else {
            continue;
        };
        let bounds = node.bounds().unwrap_or_default();

        #[allow(
            clippy::cast_possible_truncation,
            reason = "son medidas de una ventana"
        )]
        let area = Rect::from_min_max(
            pos2(bounds.x0 as f32, bounds.y0 as f32),
            pos2(bounds.x1 as f32, bounds.y1 as f32),
        );

        if !matches!(
            node.role(),
            Role::GenericContainer | Role::Window | Role::Unknown | Role::TextRun
        ) {
            seen.push(Seen {
                role: node.role(),
                // Un texto se lee en lo que vale.
                name: node
                    .label()
                    .or_else(|| (node.role() == Role::Label).then(|| node.value()).flatten())
                    .unwrap_or_default()
                    .to_owned(),
                value: node
                    .value()
                    .filter(|_| node.role() != Role::Label)
                    .map(str::to_owned)
                    .or_else(|| node.numeric_value().map(|value| value.to_string())),
                area,
                is_selected: node.is_selected(),
                is_checked: node.toggled().map(|toggled| toggled == Toggled::True),
                is_open: node.is_expanded(),
                is_enabled: !node.is_disabled(),
                has_focus: id == update.focus,
            });
        }
        pending.extend(node.children().iter().rev());
    }
    seen
}
