//! Las ventanas del sistema.
//!
//! Todas se manejan en un hilo, el mismo mientras dure el proceso: el sistema no admite otro. El programa va en el suyo, así
//! que un cálculo largo no congela lo que se ve.

mod files;
mod fonts;
mod graphics;
mod icon;
mod keyboard;
mod theme;
mod window;

use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use clrs_vm::gui::{Datum, Screen, Shared};
use egui_winit::accesskit_winit;
use winit::application::ApplicationHandler;
use winit::event::{StartCause, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::window::WindowId;

use crate::pane::{Subject, is_blocked, wanted};
use graphics::Graphics;
use window::{SystemWindow, Wanted};

/// Las ventanas de un programa, en la pantalla.
#[derive(Debug)]
pub struct SystemScreen {
    /// El número del programa: en un proceso puede haber varios.
    program: u64,
    /// Si ya se avisó de que hay algo que mirar.
    is_told: Arc<AtomicBool>,
}

impl Default for SystemScreen {
    fn default() -> Self {
        static COUNT: AtomicU64 = AtomicU64::new(0);

        Self {
            program: COUNT.fetch_add(1, Ordering::Relaxed),
            is_told: Arc::default(),
        }
    }
}

/// Lo que recibe el hilo de las ventanas.
enum Notice {
    /// Un programa empieza a usar ventanas.
    Open(u64, Arc<Shared>, Arc<AtomicBool>),
    /// Puede haber algo distinto que mostrar.
    Changed(u64),
    /// Un programa terminó. Hay que avisar cuando ya no quede nada suyo.
    Close(u64, Sender<()>),
    /// Hay que dibujar una ventana dentro de un tiempo.
    Repaint(WindowId, Duration),
    /// Se eligió algo en un diálogo de archivos, o nada.
    Files(u64, u64, Option<Vec<String>>),
    /// Los colores del sistema cambiaron.
    #[cfg_attr(windows, allow(dead_code, reason = "Windows avisa a cada ventana"))]
    Theme(egui::Theme),
    /// Algo que pide un lector de pantalla.
    Reader(accesskit_winit::Event),
}

impl From<accesskit_winit::Event> for Notice {
    fn from(event: accesskit_winit::Event) -> Self {
        Self::Reader(event)
    }
}

type Proxy = EventLoopProxy<Notice>;

/// El hilo de las ventanas. Lo crea el primer programa que las usa.
static HOST: Mutex<Option<Proxy>> = Mutex::new(None);

fn host() -> Result<Proxy, String> {
    let mut host = HOST.lock().unwrap_or_else(PoisonError::into_inner);

    if let Some(proxy) = &*host {
        return Ok(proxy.clone());
    }

    let (ready, answer) = mpsc::channel();

    thread::Builder::new()
        .name("ventanas".to_owned())
        .spawn(move || run(&ready))
        .map_err(|error| error.to_string())?;

    let proxy = answer
        .recv()
        .unwrap_or_else(|_| Err("el sistema no respondió".to_owned()))?;

    *host = Some(proxy.clone());
    Ok(proxy)
}

fn run(ready: &Sender<Result<Proxy, String>>) {
    let mut builder = EventLoop::<Notice>::with_user_event();

    use_any_thread(&mut builder);
    match builder.build() {
        Ok(events) => {
            let proxy = events.create_proxy();

            theme::watch(proxy.clone());
            // Si nadie espera, tampoco hay nada que mostrar.
            let _ = ready.send(Ok(proxy.clone()));
            // Sólo termina con el proceso.
            let _ = events.run_app(&mut Host::new(proxy));
        }
        Err(error) => {
            let _ = ready.send(Err(error.to_string()));
        }
    }
}

#[cfg(windows)]
fn use_any_thread(builder: &mut winit::event_loop::EventLoopBuilder<Notice>) {
    use winit::platform::windows::EventLoopBuilderExtWindows;

    builder.with_any_thread(true);
}

#[cfg(not(windows))]
fn use_any_thread(builder: &mut winit::event_loop::EventLoopBuilder<Notice>) {
    use winit::platform::wayland::EventLoopBuilderExtWayland;
    use winit::platform::x11::EventLoopBuilderExtX11;

    EventLoopBuilderExtX11::with_any_thread(builder, true);
    EventLoopBuilderExtWayland::with_any_thread(builder, true);
}

impl SystemScreen {
    fn tell(&self, notice: Notice) {
        let host = HOST.lock().unwrap_or_else(PoisonError::into_inner);

        if let Some(proxy) = &*host {
            // Sólo falla si el hilo ya no está, y entonces no hay nada que mostrar.
            let _ = proxy.send_event(notice);
        }
    }
}

impl Screen for SystemScreen {
    fn open(&self, shared: &Arc<Shared>) -> Result<(), String> {
        host()?;
        self.tell(Notice::Open(
            self.program,
            Arc::clone(shared),
            Arc::clone(&self.is_told),
        ));
        Ok(())
    }

    fn refresh(&self) {
        // Con un aviso basta para todo lo que cambie hasta que se mire.
        if !self.is_told.swap(true, Ordering::AcqRel) {
            self.tell(Notice::Changed(self.program));
        }
    }

    fn close(&self) {
        const LIMIT: Duration = Duration::from_secs(2);

        let (done, answer) = mpsc::channel();

        self.tell(Notice::Close(self.program, done));
        // Si el sistema no termina de cerrarlas, lo hará al acabar el proceso.
        let _ = answer.recv_timeout(LIMIT);
    }
}

/// Un programa que usa ventanas.
struct Program {
    shared: Arc<Shared>,
    is_told: Arc<AtomicBool>,
    /// Los diálogos de archivos abiertos.
    files: HashMap<u64, files::Asking>,
}

/// Lo que maneja las ventanas de todos los programas.
struct Host {
    proxy: Proxy,
    graphics: Graphics,
    programs: HashMap<u64, Program>,
    windows: Vec<SystemWindow>,
    /// Los colores del sistema. Nada, si no se sabe.
    theme: Option<egui::Theme>,
}

impl Host {
    fn new(proxy: Proxy) -> Self {
        Self {
            proxy,
            graphics: Graphics::default(),
            programs: HashMap::new(),
            windows: Vec::new(),
            theme: None,
        }
    }

    fn window(&self, id: WindowId) -> Option<usize> {
        self.windows.iter().position(|window| window.id() == id)
    }

    fn close_window(&mut self, at: usize) {
        let window = self.windows.remove(at);

        window.close(&self.graphics);
    }

    /// Hace que en la pantalla haya lo que dice un programa.
    fn update(&mut self, events: &ActiveEventLoop, program: u64) {
        let Some(own) = self.programs.get(&program) else {
            return;
        };
        let shared = Arc::clone(&own.shared);

        own.is_told.store(false, Ordering::Release);

        let wanted: Vec<_> = {
            let model = shared.lock();

            wanted(&model)
                .into_iter()
                .map(|subject| Wanted::new(&model, subject, is_blocked(&model, subject)))
                .collect()
        };
        let mut at = 0;

        while at < self.windows.len() {
            let own = &self.windows[at];

            if own.program == program
                && !wanted.iter().any(|wanted| wanted.subject == own.subject())
            {
                self.close_window(at);
            } else {
                at += 1;
            }
        }
        for wanted in wanted {
            let parent = wanted
                .parent
                .and_then(|parent| self.find(program, Subject::Window(parent)))
                .map(|at| Arc::clone(&self.windows[at].window));

            if let Some(at) = self.find(program, wanted.subject) {
                self.windows[at].apply(wanted);
            } else {
                match SystemWindow::open(
                    events,
                    &mut self.graphics,
                    &self.proxy,
                    &shared,
                    program,
                    wanted,
                    parent.as_deref(),
                    self.theme,
                ) {
                    Ok(window) => self.windows.push(window),
                    Err(error) => {
                        shared.fail(error);
                        return;
                    }
                }
            }
        }
        self.update_files(program, &shared);
    }

    /// Abre y cierra los diálogos de archivos.
    fn update_files(&mut self, program: u64, shared: &Shared) {
        let model = shared.lock();
        let windows = &self.windows;
        let Some(own) = self.programs.get_mut(&program) else {
            return;
        };

        own.files.retain(|&operation, asking| {
            let is_wanted = model
                .dialogs()
                .iter()
                .any(|dialog| dialog.operation == operation);

            if !is_wanted {
                asking.cancel();
            }
            is_wanted
        });
        for dialog in model.dialogs() {
            let Some(action) = dialog.action else {
                continue;
            };
            let clrs_vm::gui::Content::FileDialog(content) = &dialog.content else {
                continue;
            };
            let parent = dialog.parent.and_then(|parent| {
                windows
                    .iter()
                    .find(|window| {
                        window.program == program && window.subject() == Subject::Window(parent)
                    })
                    .map(|window| &*window.window)
            });
            let operation = dialog.operation;
            let proxy = self.proxy.clone();

            own.files.entry(operation).or_insert_with(|| {
                files::ask(action, content, parent, move |answer| {
                    // Si ya no está, nadie espera la respuesta.
                    let _ = proxy.send_event(Notice::Files(program, operation, answer));
                })
            });
        }
    }

    fn find(&self, program: u64, subject: Subject) -> Option<usize> {
        self.windows
            .iter()
            .position(|window| window.program == program && window.subject() == subject)
    }

    /// Dibuja una ventana y hace lo que pidió la persona en ella.
    fn paint(&mut self, events: &ActiveEventLoop, at: usize) {
        let window = &mut self.windows[at];
        let program = window.program;

        if window.paint(&self.graphics, self.theme) {
            self.update(events, program);
        }
    }

    /// La persona usa una ventana que espera a que se cierre otra: se le enseña cuál.
    fn show_blocker(&self, at: usize) {
        let own = &self.windows[at];
        let last = self
            .windows
            .iter()
            .rev()
            .find(|window| window.program == own.program && !window.is_blocked());

        if let Some(last) = last {
            last.window.focus_window();
        }
    }
}

impl ApplicationHandler<Notice> for Host {
    fn resumed(&mut self, events: &ActiveEventLoop) {
        if let Some(theme) = events.system_theme() {
            self.theme = Some(theme::of(theme));
        }
    }

    fn new_events(&mut self, events: &ActiveEventLoop, _: StartCause) {
        let now = Instant::now();
        let mut next: Option<Instant> = None;

        for window in &mut self.windows {
            match window.repaints_at {
                Some(time) if time <= now => {
                    window.repaints_at = None;
                    window.window.request_redraw();
                }
                Some(time) => next = Some(next.map_or(time, |next| next.min(time))),
                None => {}
            }
        }
        events.set_control_flow(next.map_or(ControlFlow::Wait, ControlFlow::WaitUntil));
    }

    fn user_event(&mut self, events: &ActiveEventLoop, notice: Notice) {
        match notice {
            Notice::Open(program, shared, is_told) => {
                self.programs.insert(
                    program,
                    Program {
                        shared,
                        is_told,
                        files: HashMap::new(),
                    },
                );
                self.update(events, program);
            }
            Notice::Changed(program) => self.update(events, program),
            Notice::Close(program, done) => {
                if let Some(mut own) = self.programs.remove(&program) {
                    own.files.values_mut().for_each(files::Asking::cancel);
                }
                while let Some(at) = self
                    .windows
                    .iter()
                    .rposition(|window| window.program == program)
                {
                    self.close_window(at);
                }
                // Si ya no espera, terminó por su cuenta.
                let _ = done.send(());
            }
            Notice::Repaint(id, delay) => {
                if let Some(at) = self.window(id) {
                    let window = &mut self.windows[at];

                    if delay.is_zero() {
                        window.window.request_redraw();
                    } else if let Some(time) = Instant::now().checked_add(delay) {
                        window.repaint_at(time);
                        if let ControlFlow::WaitUntil(next) = events.control_flow()
                            && next <= time
                        {
                            return;
                        }
                        events.set_control_flow(ControlFlow::WaitUntil(time));
                    }
                }
            }
            Notice::Files(program, operation, answer) => {
                let Some(own) = self.programs.get_mut(&program) else {
                    return;
                };
                let shared = Arc::clone(&own.shared);

                own.files.remove(&operation);
                files::answer(&mut shared.lock(), operation, answer);
                shared.wake();
                self.update(events, program);
            }
            Notice::Theme(theme) => {
                self.theme = Some(theme);
                for window in &self.windows {
                    window.window.request_redraw();
                }
            }
            Notice::Reader(event) => {
                if let Some(at) = self.window(event.window_id) {
                    self.windows[at].read(event.window_event);
                }
            }
        }
    }

    fn window_event(&mut self, events: &ActiveEventLoop, id: WindowId, event: WindowEvent) {
        let Some(at) = self.window(id) else {
            return;
        };
        let program = self.windows[at].program;

        match event {
            WindowEvent::RedrawRequested => self.paint(events, at),
            WindowEvent::CloseRequested => {
                if self.windows[at].is_blocked() {
                    self.show_blocker(at);
                } else {
                    self.windows[at].ask_to_close();
                    self.update(events, program);
                }
            }
            WindowEvent::ThemeChanged(theme) => {
                self.theme = Some(theme::of(theme));
                for window in &self.windows {
                    window.window.request_redraw();
                }
            }
            event if self.windows[at].is_blocked() && window::is_use(&event) => {
                if window::is_press(&event) {
                    self.show_blocker(at);
                }
            }
            event => self.windows[at].receive(&self.graphics, &event),
        }
    }
}

/// Avisa, una vez, de los iconos que no existen. En su lugar se ve una figura neutra.
fn warn_of_icons(names: Vec<String>) {
    static TOLD: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

    for name in names {
        let mut told = TOLD.lock().unwrap_or_else(PoisonError::into_inner);

        if !told.contains(&name) {
            eprintln!("Aviso: no hay ningún icono «{name}».");
            told.insert(name);
        }
    }
}

/// Lo que se eligió, como lo recibe un programa.
fn paths(answer: Vec<String>, is_multiple: bool) -> Datum {
    let mut paths = answer.into_iter().map(Datum::Text);

    if is_multiple {
        Datum::Array(paths.collect())
    } else {
        paths.next().unwrap_or(Datum::Null)
    }
}
