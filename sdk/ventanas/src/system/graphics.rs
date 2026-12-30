//! Con qué se dibuja una ventana: OpenGL o, donde no lo hay, wgpu.
//!
//! OpenGL ocupa mucha menos memoria y abre antes. wgpu sirve también en un equipo sin tarjeta gráfica, como una máquina virtual.
#![allow(
    unsafe_code,
    reason = "crear y usar OpenGL lo exige: cada superficie se suelta antes que su ventana, y el contexto, después de todas"
)]

use std::num::NonZeroU32;
use std::sync::Arc;

use egui::epaint::textures::TexturesDelta;
use egui::{ClippedPrimitive, Context, ViewportId};
use glutin::config::{Config, ConfigTemplateBuilder};
use glutin::context::{ContextAttributesBuilder, PossiblyCurrentContext};
use glutin::display::GetGlDisplay;
use glutin::prelude::*;
use glutin::surface::{Surface, SurfaceAttributesBuilder, SwapInterval, WindowSurface};
use glutin_winit::{ApiPreference, DisplayBuilder, GlWindow};
use winit::event_loop::ActiveEventLoop;
use winit::raw_window_handle::HasWindowHandle;
use winit::window::{Window, WindowAttributes};

/// Lo que comparten las ventanas para dibujarse.
#[derive(Default)]
pub enum Graphics {
    /// Todavía no se abrió ninguna.
    #[default]
    Unknown,
    OpenGl {
        config: Config,
        context: PossiblyCurrentContext,
        functions: Arc<glow::Context>,
    },
    Wgpu,
}

/// Donde se dibuja una ventana.
pub enum Canvas {
    OpenGl {
        painter: egui_glow::Painter,
        surface: Surface<WindowSurface>,
    },
    Wgpu(Box<egui_wgpu::winit::Painter>),
}

impl Graphics {
    /// Crea una ventana y donde se dibuja.
    pub fn window(
        &mut self,
        events: &ActiveEventLoop,
        attributes: &WindowAttributes,
        context: &Context,
    ) -> Result<(Arc<Window>, Canvas), String> {
        let prefers_wgpu = std::env::var_os("CLRS_SIN_OPENGL").is_some();

        if matches!(self, Self::Unknown) && !prefers_wgpu {
            // Si falla, se prueba de la otra forma, con otra ventana.
            if let Ok(first) = self.start_opengl(events, attributes) {
                return Ok(first);
            }
        }
        match self {
            Self::OpenGl {
                config,
                context,
                functions,
            } => {
                let window = glutin_winit::finalize_window(events, attributes.clone(), config)
                    .map_err(|error| error.to_string())?;
                let surface = surface(config, &window)?;
                let painter = painter(context, &surface, functions)?;

                Ok((Arc::new(window), Canvas::OpenGl { painter, surface }))
            }
            Self::Unknown | Self::Wgpu => {
                let window = events
                    .create_window(attributes.clone())
                    .map_err(|error| error.to_string())?;
                let window = Arc::new(window);
                let mut painter = pollster::block_on(egui_wgpu::winit::Painter::new(
                    context.clone(),
                    egui_wgpu::WgpuConfiguration::default(),
                    false,
                    egui_wgpu::RendererOptions::default(),
                ));

                pollster::block_on(painter.set_window(ViewportId::ROOT, Some(Arc::clone(&window))))
                    .map_err(|error| error.to_string())?;
                *self = Self::Wgpu;
                Ok((window, Canvas::Wgpu(Box::new(painter))))
            }
        }
    }

    /// Crea el contexto de OpenGL con la primera ventana.
    fn start_opengl(
        &mut self,
        events: &ActiveEventLoop,
        attributes: &WindowAttributes,
    ) -> Result<(Arc<Window>, Canvas), String> {
        let text = |error: &dyn std::fmt::Display| error.to_string();
        let (window, config) = DisplayBuilder::new()
            .with_preference(ApiPreference::FallbackEgl)
            .with_window_attributes(Some(attributes.clone()))
            .build(events, ConfigTemplateBuilder::new(), |mut configs| {
                // Siempre hay al menos uno: si no, falla antes.
                configs.next().expect("hay alguna configuración")
            })
            .map_err(|error| text(&error))?;
        let window = window.ok_or("no se creó la ventana")?;
        let handle = window.window_handle().map_err(|error| text(&error))?;
        // SAFETY: la ventana existe mientras se crea el contexto, que después no depende de ella.
        let context = unsafe {
            config.display().create_context(
                &config,
                &ContextAttributesBuilder::new().build(Some(handle.as_raw())),
            )
        }
        .map_err(|error| text(&error))?;
        let surface = surface(&config, &window)?;
        let context = context
            .make_current(&surface)
            .map_err(|error| text(&error))?;
        // SAFETY: las funciones se piden al contexto que se acaba de activar en este hilo, el único que lo usa.
        let functions = Arc::new(unsafe {
            glow::Context::from_loader_function_cstr(|name| config.display().get_proc_address(name))
        });
        let painter = painter(&context, &surface, &functions)?;

        *self = Self::OpenGl {
            config,
            context,
            functions,
        };
        Ok((Arc::new(window), Canvas::OpenGl { painter, surface }))
    }
}

fn surface(config: &Config, window: &Window) -> Result<Surface<WindowSurface>, String> {
    let attributes = window
        .build_surface_attributes(SurfaceAttributesBuilder::default())
        .map_err(|error| error.to_string())?;

    // SAFETY: la superficie va siempre con su ventana y se suelta antes que ella.
    unsafe { config.display().create_window_surface(config, &attributes) }
        .map_err(|error| error.to_string())
}

fn painter(
    context: &PossiblyCurrentContext,
    surface: &Surface<WindowSurface>,
    functions: &Arc<glow::Context>,
) -> Result<egui_glow::Painter, String> {
    context
        .make_current(surface)
        .map_err(|error| error.to_string())?;
    egui_glow::Painter::new(Arc::clone(functions), "", None, true)
        .map_err(|error| error.to_string())
}

impl Canvas {
    /// El lado más largo que puede tener una imagen.
    pub fn largest_texture(&self) -> Option<usize> {
        match self {
            Self::OpenGl { painter, .. } => Some(painter.max_texture_side()),
            Self::Wgpu(painter) => painter.max_texture_side(),
        }
    }

    /// Se adapta al tamaño de su ventana.
    pub fn resize(&mut self, graphics: &Graphics, width: NonZeroU32, height: NonZeroU32) {
        match (self, graphics) {
            (Self::OpenGl { surface, .. }, Graphics::OpenGl { context, .. }) => {
                if context.make_current(surface).is_ok() {
                    surface.resize(context, width, height);
                }
            }
            (Self::Wgpu(painter), _) => {
                painter.on_window_resized(ViewportId::ROOT, width, height);
            }
            _ => {}
        }
    }

    /// Dibuja la ventana entera.
    pub fn paint(
        &mut self,
        graphics: &Graphics,
        window: &Arc<Window>,
        scale: f32,
        shapes: &[ClippedPrimitive],
        mut textures: TexturesDelta,
        waits: bool,
    ) {
        let size = window.inner_size();

        match (self, graphics) {
            (Self::OpenGl { painter, surface }, Graphics::OpenGl { context, .. }) => {
                if context.make_current(surface).is_err() {
                    textures.clear();
                    return;
                }

                let interval = if waits {
                    SwapInterval::Wait(NonZeroU32::MIN)
                } else {
                    SwapInterval::DontWait
                };

                // Si no se puede elegir, el sistema decide cuándo se ve.
                let _ = surface.set_swap_interval(context, interval);
                painter.clear([size.width, size.height], [0.0; 4]);
                painter.paint_and_update_textures(
                    [size.width, size.height],
                    scale,
                    shapes,
                    &mut textures,
                );
                window.pre_present_notify();
                // Si falla, el próximo dibujo lo arregla.
                let _ = surface.swap_buffers(context);
            }
            (Self::Wgpu(painter), _) => {
                painter.paint_and_update_textures(
                    ViewportId::ROOT,
                    scale,
                    [0.0; 4],
                    shapes,
                    &mut textures,
                    Vec::new(),
                    window,
                );
            }
            _ => {}
        }
        textures.clear();
    }

    /// Suelta lo que ocupa. Tiene que hacerse antes de cerrar la ventana.
    pub fn destroy(&mut self, graphics: &Graphics) {
        if let (Self::OpenGl { painter, surface }, Graphics::OpenGl { context, .. }) =
            (self, graphics)
        {
            // Aunque no se active, hay que soltarlo.
            let _ = context.make_current(surface);

            painter.destroy();
        }
    }
}
