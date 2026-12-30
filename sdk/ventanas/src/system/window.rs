//! Una ventana del sistema.

use std::num::NonZeroU32;
use std::sync::Arc;
use std::time::Instant;

use clrs_vm::gui::{Content, Model, Shared, Theme, WindowState};
use egui::{Event, FullOutput, OpenUrl, OutputCommand, ViewportCommand, ViewportId};
use egui_winit::accesskit_winit;
use winit::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use winit::event::{ElementState, MouseButton, WindowEvent};
use winit::event_loop::ActiveEventLoop;
use winit::window::{Fullscreen, Window, WindowAttributes, WindowButtons, WindowId};

use super::graphics::{Canvas, Graphics};
use super::keyboard::{Held, told};
use super::{Notice, Proxy};
use crate::pane::{Frame, KeyPress, Pane, Sizes, Subject, alert_of};
use crate::view::title_bar::{BarAct, TitleBar};

/// Lo que un programa quiere de una ventana.
#[derive(Debug, Clone)]
pub struct Wanted {
    pub subject: Subject,
    /// La ventana de la que depende.
    pub parent: Option<usize>,
    title: String,
    /// Si es una alerta o un `Dialogo`.
    is_dialog: bool,
    is_resizable: bool,
    is_decorated: bool,
    is_closable: bool,
    /// El tamaño que pidió el programa, si pidió alguno.
    size: [i32; 2],
    state: WindowState,
    presented: u32,
    is_blocked: bool,
    theme: Theme,
}

impl Wanted {
    pub fn new(model: &Model, subject: Subject, is_blocked: bool) -> Self {
        let base = Self {
            subject,
            parent: None,
            title: String::new(),
            is_dialog: true,
            is_resizable: false,
            is_decorated: true,
            is_closable: true,
            size: [-1; 2],
            state: WindowState::default(),
            presented: 0,
            is_blocked,
            theme: model.theme,
        };

        match subject {
            Subject::Window(index) => match &model.at(index).content {
                Content::Window(own) => Self {
                    parent: model.at(index).owner,
                    title: own.title.clone(),
                    is_dialog: own.is_dialog,
                    is_resizable: own.is_resizable,
                    is_decorated: own.is_decorated,
                    is_closable: own.is_closable,
                    size: own.size,
                    state: own.state,
                    presented: own.presented,
                    ..base
                },
                _ => base,
            },
            // Una alerta no tiene título: lo que dice ya está dentro.
            Subject::Alert(operation) => {
                let parent = model
                    .dialogs()
                    .iter()
                    .find(|dialog| dialog.operation == operation)
                    .and_then(|dialog| dialog.parent);
                let title = parent
                    .and_then(|parent| match &model.at(parent).content {
                        Content::Window(own) => Some(own.title.clone()),
                        _ => None,
                    })
                    .or_else(|| alert_of(model, operation).map(|alert| alert.message.clone()));

                Self {
                    parent,
                    title: title.unwrap_or_default(),
                    ..base
                }
            }
        }
    }

    fn buttons(&self) -> WindowButtons {
        let mut buttons = WindowButtons::empty();

        if self.is_closable {
            buttons |= WindowButtons::CLOSE;
        }
        if !self.is_dialog {
            buttons |= WindowButtons::MINIMIZE;
            if self.is_resizable {
                buttons |= WindowButtons::MAXIMIZE;
            }
        }
        buttons
    }
}

/// Una ventana del sistema. Lo que se suelta antes va antes.
pub struct SystemWindow {
    pub program: u64,
    shared: Arc<Shared>,
    pane: Pane,
    state: egui_winit::State,
    canvas: Canvas,
    pub window: Arc<Window>,
    /// Lo último que se le pidió al sistema.
    applied: Wanted,
    sizes: Option<Sizes>,
    held: Held,
    /// Cuándo hay que volver a dibujarla.
    pub repaints_at: Option<Instant>,
    /// Si el escritorio no dibuja la barra de título, y la tiene que dibujar CLRS.
    draws_bar: bool,
    /// Los colores de su barra. Nada, si los decide el sistema.
    theme: Option<Option<egui::Theme>>,
    /// Si conviene esperar a la pantalla al dibujar. En Wayland, una ventana tapada no terminaría.
    waits: bool,
}

/// El tamaño de una ventana, que tiene que caber en la pantalla.
fn fitting(size: [f32; 2], window: &Window) -> LogicalSize<f32> {
    let limit = window
        .current_monitor()
        .map(|monitor| monitor.size().to_logical::<f32>(monitor.scale_factor()));
    let [width, height] = size;

    limit.map_or_else(
        || LogicalSize::new(width.max(1.0), height.max(1.0)),
        |limit| {
            LogicalSize::new(
                width.clamp(1.0, limit.width.max(1.0)),
                height.clamp(1.0, (limit.height - 80.0).max(1.0)),
            )
        },
    )
}

impl SystemWindow {
    /// Abre una ventana y la enseña ya dibujada.
    #[allow(
        clippy::too_many_arguments,
        reason = "es lo que hace falta para abrirla"
    )]
    pub fn open(
        events: &ActiveEventLoop,
        graphics: &mut Graphics,
        proxy: &Proxy,
        shared: &Arc<Shared>,
        program: u64,
        wanted: Wanted,
        parent: Option<&Window>,
        theme: Option<egui::Theme>,
    ) -> Result<Self, String> {
        let mut pane = Pane::new(wanted.subject);

        pane.context.add_font_provider(super::fonts::system());
        crate::theme::set_calm(&pane.context, super::theme::is_calm());

        let scale = parent.map_or_else(
            || {
                events
                    .primary_monitor()
                    .map_or(1.0, |monitor| monitor.scale_factor())
            },
            Window::scale_factor,
        );
        #[allow(clippy::cast_possible_truncation, reason = "va de 1 a 5, más o menos")]
        let sizes = pane.sizes(&shared.lock(), scale as f32);
        let natural = sizes.map_or([400.0, 300.0], |sizes| sizes.natural);
        let attributes = Window::default_attributes()
            .with_title(wanted.title.as_str())
            .with_inner_size(LogicalSize::new(natural[0].max(1.0), natural[1].max(1.0)))
            .with_resizable(wanted.is_resizable)
            .with_decorations(wanted.is_decorated && !draws_bar(events))
            .with_enabled_buttons(wanted.buttons())
            .with_maximized(wanted.state.is_maximized)
            .with_visible(false);
        let attributes = for_system(attributes, &wanted, parent);
        let (window, canvas) = graphics.window(events, &attributes, &pane.context)?;

        #[allow(clippy::cast_possible_truncation, reason = "va de 1 a 5, más o menos")]
        let mut state = egui_winit::State::new(
            pane.context.clone(),
            ViewportId::ROOT,
            &window,
            Some(window.scale_factor() as f32),
            window.theme(),
            canvas.largest_texture(),
        );

        state.init_accesskit(events, &window, proxy.clone());

        let id = window.id();
        let proxy = proxy.clone();

        pane.context.set_request_repaint_callback(move |request| {
            // Si el hilo ya no está, no hay nada que dibujar.
            let _ = proxy.send_event(Notice::Repaint(id, request.delay));
        });

        let waits = !is_wayland(events);
        let draws_bar = draws_bar(events);
        let mut own = Self {
            program,
            shared: Arc::clone(shared),
            pane,
            state,
            canvas,
            window,
            applied: wanted,
            sizes: None,
            held: Held::default(),
            repaints_at: None,
            waits,
            draws_bar,
            theme: None,
        };

        // Los puntos de su pantalla pueden no ser los que se pensaban: al dibujarla ya se sabe lo que mide.
        own.paint(graphics, theme);
        if let Some(sizes) = own.sizes {
            own.resize_to(graphics, sizes.natural);
        }
        if let Some(parent) = parent {
            own.center_on(parent);
        }
        own.paint(graphics, theme);
        own.set_minimum();
        if own.applied.state.is_fullscreen {
            own.window
                .set_fullscreen(Some(Fullscreen::Borderless(None)));
        }
        own.window.set_visible(true);
        if own.applied.state.is_minimized {
            own.window.set_minimized(true);
        } else {
            own.window.focus_window();
        }
        own.window.request_redraw();
        Ok(own)
    }

    pub fn id(&self) -> WindowId {
        self.window.id()
    }

    pub const fn subject(&self) -> Subject {
        self.pane.subject
    }

    /// Si espera a que se cierre otra.
    pub const fn is_blocked(&self) -> bool {
        self.applied.is_blocked
    }

    pub fn repaint_at(&mut self, time: Instant) {
        self.repaints_at = Some(self.repaints_at.map_or(time, |own| own.min(time)));
    }

    /// Suelta la ventana. Lo que se dibuja en ella, antes que ella: si no, falla en Linux.
    pub fn close(mut self, graphics: &Graphics) {
        self.canvas.destroy(graphics);

        let Self {
            state,
            canvas,
            window,
            ..
        } = self;

        drop(canvas);
        drop(state);
        drop(window);
    }

    /// La centra sobre otra.
    fn center_on(&self, parent: &Window) {
        let Ok(place) = parent.outer_position() else {
            return;
        };
        let (outer, own) = (parent.outer_size(), self.window.outer_size());
        let start = |place: i32, outer: u32, own: u32| {
            place + (i32::try_from(outer).unwrap_or(0) - i32::try_from(own).unwrap_or(0)) / 2
        };

        self.window.set_outer_position(PhysicalPosition::new(
            start(place.x, outer.width, own.width).max(0),
            start(place.y, outer.height, own.height).max(0),
        ));
    }

    fn resize_to(&mut self, graphics: &Graphics, size: [f32; 2]) {
        // Si ocupa la pantalla, su tamaño no es el suyo.
        if self.applied.state.is_maximized || self.applied.state.is_fullscreen {
            return;
        }

        let size = fitting(size, &self.window);

        // Si no lo da ahora, avisará cuando cambie.
        if let Some(size) = self.window.request_inner_size(size) {
            self.resized(graphics, size);
        }
    }

    fn resized(&mut self, graphics: &Graphics, size: PhysicalSize<u32>) {
        if let (Some(width), Some(height)) =
            (NonZeroU32::new(size.width), NonZeroU32::new(size.height))
        {
            self.canvas.resize(graphics, width, height);
        }
    }

    fn set_minimum(&self) {
        if let Some(sizes) = self.sizes {
            self.window
                .set_min_inner_size(Some(fitting(sizes.minimum, &self.window)));
        }
    }

    /// Cambia lo que haya cambiado en el programa.
    pub fn apply(&mut self, wanted: Wanted) {
        let window = &self.window;
        let old = &self.applied;

        if wanted.title != old.title {
            window.set_title(&wanted.title);
        }
        if wanted.is_resizable != old.is_resizable {
            window.set_resizable(wanted.is_resizable);
        }
        if wanted.is_decorated != old.is_decorated {
            window.set_decorations(wanted.is_decorated && !self.draws_bar);
        }
        if wanted.buttons() != old.buttons() {
            window.set_enabled_buttons(wanted.buttons());
        }
        if wanted.state.is_maximized != old.state.is_maximized {
            window.set_maximized(wanted.state.is_maximized);
        }
        if wanted.state.is_fullscreen != old.state.is_fullscreen {
            window.set_fullscreen(
                wanted
                    .state
                    .is_fullscreen
                    .then_some(Fullscreen::Borderless(None)),
            );
        }
        if wanted.state.is_minimized != old.state.is_minimized {
            window.set_minimized(wanted.state.is_minimized);
        }
        if wanted.presented != old.presented && !wanted.state.is_minimized {
            window.focus_window();
        }
        if wanted.is_blocked != old.is_blocked {
            set_blocked(window, wanted.is_blocked);
            // Al cerrarse lo que la bloqueaba, vuelve a ella.
            if !wanted.is_blocked {
                window.focus_window();
            }
        }
        if wanted.size != old.size {
            // Se da el tamaño nuevo al dibujarla, que es cuando se sabe.
            self.sizes = None;
        }
        self.applied = wanted;
        self.window.request_redraw();
    }

    /// Dibuja la ventana. Dice si la persona hizo algo que el programa ya sabe y que puede cambiar otras ventanas.
    pub fn paint(&mut self, graphics: &Graphics, theme: Option<egui::Theme>) -> bool {
        let size = self.window.inner_size();

        // Minimizada, no hay nada que dibujar.
        if size.width == 0 || size.height == 0 {
            return false;
        }
        self.apply_theme(theme);
        self.pane.bar = self.title_bar();

        let mut input = self.state.take_egui_input(&self.window);

        input.system_theme = theme;

        let Frame {
            output,
            links,
            has_news,
            sizes,
            bar,
            unknown_icons,
        } = self
            .pane
            .frame(&self.shared, input, self.applied.is_blocked);
        let FullOutput {
            mut platform_output,
            textures_delta,
            shapes,
            pixels_per_point,
            viewport_output,
        } = output;

        super::warn_of_icons(unknown_icons);
        for command in viewport_output
            .into_values()
            .flat_map(|viewport| viewport.commands)
        {
            self.edit(&command);
        }
        platform_output.commands.extend(
            links
                .into_iter()
                .map(|link| OutputCommand::OpenUrl(OpenUrl::new_tab(link))),
        );
        self.state
            .handle_platform_output(&self.window, platform_output);

        let shapes = self.pane.context.tessellate(shapes, pixels_per_point);

        self.canvas.paint(
            graphics,
            &self.window,
            pixels_per_point,
            &shapes,
            textures_delta,
            self.waits,
        );
        self.follow_sizes(graphics, sizes);
        if let Some(act) = bar.filter(|_| !self.applied.is_blocked) {
            return self.use_bar(act) || has_news;
        }
        // Si el programa decide sobre una tecla, hay que volver a mirar enseguida.
        if self.pane.is_waiting() {
            self.window.request_redraw();
        }
        has_news
    }

    /// La barra de título, si la tiene que dibujar CLRS.
    fn title_bar(&self) -> Option<TitleBar> {
        let own = &self.applied;

        (self.draws_bar && own.is_decorated && !own.state.is_fullscreen).then(|| TitleBar {
            title: own.title.clone(),
            can_minimize: !own.is_dialog,
            can_maximize: !own.is_dialog && own.is_resizable,
            can_close: own.is_closable,
            can_resize: own.is_resizable,
            is_maximized: self.window.is_maximized(),
        })
    }

    /// Hace lo que se pide en la barra. Dice si se quiere cerrar la ventana.
    fn use_bar(&self, act: BarAct) -> bool {
        // Si el escritorio no lo permite, no pasa nada.
        match act {
            BarAct::Move => {
                let _ = self.window.drag_window();
            }
            BarAct::Resize(direction) => {
                let _ = self.window.drag_resize_window(direction_of(direction));
            }
            BarAct::Minimize => self.window.set_minimized(true),
            BarAct::Maximize => self.window.set_maximized(!self.window.is_maximized()),
            BarAct::Close => self.ask_to_close(),
        }
        act == BarAct::Close
    }

    /// Pone la barra de título del mismo color que la ventana.
    fn apply_theme(&mut self, system: Option<egui::Theme>) {
        let own = match self.applied.theme {
            // En Windows, el sistema sabe cuáles son y avisa si cambian.
            Theme::System if cfg!(windows) => None,
            Theme::System => Some(system.unwrap_or(egui::Theme::Dark)),
            Theme::Light => Some(egui::Theme::Light),
            Theme::Dark => Some(egui::Theme::Dark),
        };

        if self.theme == Some(own) {
            return;
        }
        self.theme = Some(own);
        self.window.set_theme(own.map(|theme| match theme {
            egui::Theme::Light => winit::window::Theme::Light,
            egui::Theme::Dark => winit::window::Theme::Dark,
        }));
    }

    /// Se adapta a lo que mide lo que contiene.
    fn follow_sizes(&mut self, graphics: &Graphics, sizes: Option<Sizes>) {
        let old = self.sizes;

        self.sizes = sizes;

        let Some(sizes) = sizes else {
            return;
        };
        let is_visible = self.window.is_visible().unwrap_or(true);

        if !is_visible {
            return;
        }
        if old.map(|old| old.minimum) != Some(sizes.minimum) {
            self.set_minimum();
        }
        // El programa pidió otro tamaño, o la persona no puede darle ninguno.
        if old.is_none() || (!self.applied.is_resizable && old != Some(sizes)) {
            self.resize_to(graphics, sizes.natural);
        }
    }

    /// Lo que se hace con el texto de un campo desde un menú.
    fn edit(&mut self, command: &ViewportCommand) {
        let event = match command {
            ViewportCommand::RequestCut => Event::Cut,
            ViewportCommand::RequestCopy => Event::Copy,
            ViewportCommand::RequestPaste => match self.state.clipboard_text() {
                Some(text) => Event::Paste(text),
                None => return,
            },
            _ => return,
        };

        self.state.egui_input_mut().events.push(event);
        self.window.request_redraw();
    }

    /// La persona pide cerrarla.
    pub fn ask_to_close(&self) {
        if !self.applied.is_closable {
            return;
        }
        self.pane.close(&mut self.shared.lock(), None);
        self.shared.wake();
    }

    /// Lo que pide un lector de pantalla.
    pub fn read(&mut self, event: accesskit_winit::WindowEvent) {
        match event {
            accesskit_winit::WindowEvent::InitialTreeRequested => {
                self.pane.context.enable_accesskit();
            }
            accesskit_winit::WindowEvent::ActionRequested(request) => {
                if !self.applied.is_blocked {
                    self.state.on_accesskit_action_request(request);
                }
            }
            accesskit_winit::WindowEvent::AccessibilityDeactivated => {
                self.pane.context.disable_accesskit();
            }
        }
        self.window.request_redraw();
    }

    /// Lo que hace la persona, y lo que le pasa a la ventana.
    pub fn receive(&mut self, graphics: &Graphics, event: &WindowEvent) {
        let before = self.state.egui_input().events.len();
        let response = self.state.on_window_event(&self.window, event);

        match event {
            WindowEvent::KeyboardInput {
                event: key,
                is_synthetic: false,
                ..
            } => {
                let events = self.state.egui_input_mut().events.split_off(before);

                self.pane.press(
                    &self.shared,
                    KeyPress {
                        key: told(key, &self.held),
                        is_down: key.state == ElementState::Pressed,
                        events,
                    },
                );
                self.window.request_redraw();
            }
            WindowEvent::ModifiersChanged(modifiers) => self.held.modifiers = modifiers.state(),
            WindowEvent::MouseInput { state, button, .. } => {
                let place = match button {
                    MouseButton::Left => 0,
                    MouseButton::Middle => 1,
                    MouseButton::Right => 2,
                    MouseButton::Back => 3,
                    MouseButton::Forward => 4,
                    MouseButton::Other(_) => usize::MAX,
                };

                if let Some(held) = self.held.buttons.get_mut(place) {
                    *held = *state == ElementState::Pressed;
                }
            }
            WindowEvent::Resized(size) => {
                self.resized(graphics, *size);
                self.tell_state(None);
                self.window.request_redraw();
            }
            WindowEvent::Focused(is_active) => {
                if !is_active {
                    self.held = Held::default();
                }
                self.tell_state(Some(*is_active));
            }
            _ => {}
        }
        if response.repaint {
            self.window.request_redraw();
        }
    }

    /// Cuenta al programa cómo está la ventana, si la persona o el sistema la cambiaron.
    fn tell_state(&mut self, is_active: Option<bool>) {
        let Subject::Window(index) = self.pane.subject else {
            return;
        };
        let old = self.applied.state;
        let now = WindowState {
            is_maximized: self.window.is_maximized(),
            is_fullscreen: self.window.fullscreen().is_some(),
            is_minimized: self.window.is_minimized().unwrap_or(false),
            is_active: is_active.unwrap_or(old.is_active),
        };

        if now == old {
            return;
        }

        let mut model = self.shared.lock();

        if let Content::Window(own) = &model.at(index).content {
            let mut state = own.state;

            // Sólo lo que cambió: lo demás puede haberlo pedido el programa y no estar hecho todavía.
            for (field, old, now) in [
                (&mut state.is_maximized, old.is_maximized, now.is_maximized),
                (
                    &mut state.is_fullscreen,
                    old.is_fullscreen,
                    now.is_fullscreen,
                ),
                (&mut state.is_minimized, old.is_minimized, now.is_minimized),
                (&mut state.is_active, old.is_active, now.is_active),
            ] {
                if old != now {
                    *field = now;
                }
            }
            model.set_window_state(index, state);
        }
        drop(model);
        self.applied.state = now;
    }
}

/// Si CLRS tiene que dibujar la barra de título: el escritorio GNOME no la dibuja en Wayland.
fn draws_bar(events: &ActiveEventLoop) -> bool {
    let is_gnome = || {
        std::env::var("XDG_CURRENT_DESKTOP")
            .is_ok_and(|names| names.split(':').any(|name| name == "GNOME"))
    };

    // Para probarla en otros sistemas.
    std::env::var_os("CLRS_BARRA_PROPIA").is_some() || (is_wayland(events) && is_gnome())
}

const fn direction_of(direction: egui::ResizeDirection) -> winit::window::ResizeDirection {
    use egui::ResizeDirection as From;
    use winit::window::ResizeDirection as To;

    match direction {
        From::North => To::North,
        From::South => To::South,
        From::East => To::East,
        From::West => To::West,
        From::NorthEast => To::NorthEast,
        From::SouthEast => To::SouthEast,
        From::NorthWest => To::NorthWest,
        From::SouthWest => To::SouthWest,
    }
}

/// Si algo es una forma de usar la ventana.
pub const fn is_use(event: &WindowEvent) -> bool {
    matches!(
        event,
        WindowEvent::KeyboardInput { .. }
            | WindowEvent::MouseInput { .. }
            | WindowEvent::MouseWheel { .. }
            | WindowEvent::CursorMoved { .. }
            | WindowEvent::CursorEntered { .. }
            | WindowEvent::Ime(_)
            | WindowEvent::Touch(_)
    )
}

pub const fn is_press(event: &WindowEvent) -> bool {
    matches!(
        event,
        WindowEvent::MouseInput {
            state: ElementState::Pressed,
            ..
        }
    )
}

#[cfg(windows)]
fn for_system(
    attributes: WindowAttributes,
    wanted: &Wanted,
    parent: Option<&Window>,
) -> WindowAttributes {
    use winit::platform::windows::WindowAttributesExtWindows;
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};

    let attributes = attributes
        .with_class_name("CLRS")
        .with_window_icon(super::icon::small())
        .with_taskbar_icon(super::icon::large());
    let owner = parent
        .and_then(|parent| parent.window_handle().ok())
        .and_then(|handle| match handle.as_raw() {
            RawWindowHandle::Win32(handle) => Some(handle.hwnd.get()),
            _ => None,
        });

    // Un diálogo va siempre delante de su ventana y no aparece en la barra de tareas.
    match owner {
        Some(owner) if wanted.is_dialog => {
            attributes.with_owner_window(owner).with_skip_taskbar(true)
        }
        _ => attributes,
    }
}

#[cfg(not(windows))]
fn for_system(
    attributes: WindowAttributes,
    wanted: &Wanted,
    _: Option<&Window>,
) -> WindowAttributes {
    use winit::platform::wayland::WindowAttributesExtWayland;
    use winit::platform::x11::{WindowAttributesExtX11, WindowType};

    let attributes = WindowAttributesExtWayland::with_name(attributes, "clrs", "clrs");
    // En Wayland el icono sale de la ficha del programa instalado, y aquí no hay ninguna.
    let attributes = WindowAttributesExtX11::with_name(attributes, "clrs", "clrs")
        .with_window_icon(super::icon::large());

    if wanted.is_dialog {
        attributes.with_x11_window_type(vec![WindowType::Dialog])
    } else {
        attributes
    }
}

/// En Windows, una ventana que espera a otra ni siquiera recibe las pulsaciones.
#[cfg(windows)]
fn set_blocked(window: &Window, is_blocked: bool) {
    use winit::platform::windows::WindowExtWindows;

    window.set_enable(!is_blocked);
}

#[cfg(not(windows))]
const fn set_blocked(_: &Window, _: bool) {}

#[cfg(windows)]
const fn is_wayland(_: &ActiveEventLoop) -> bool {
    false
}

#[cfg(not(windows))]
fn is_wayland(events: &ActiveEventLoop) -> bool {
    use winit::platform::wayland::ActiveEventLoopExtWayland;

    events.is_wayland()
}
