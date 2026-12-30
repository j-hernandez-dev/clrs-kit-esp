//! `clrs.lib.gui`: los componentes de un programa y lo que ocurre en ellos, sin dibujarlos.
//!
//! El programa y quien muestra las ventanas van en hilos distintos y comparten un [`Model`]. El programa lo cambia con las
//! funciones de la biblioteca; quien lo muestra, con lo que hace la persona: ver `person`. Los dos usan las mismas reglas, y por
//! eso marcar una opción avisa de lo mismo la marque quien la marque.
//!
//! - `model` son todos los componentes y lo que hace cada función.
//! - `component` y `content` son un componente: lo que tienen todos y lo propio de cada uno.
//! - `events` y `dialogs` son lo que llega al programa y lo que espera a una persona.

mod choices;
mod component;
mod content;
mod datum;
mod dialogs;
mod events;
mod images;
mod model;
mod person;
mod problem;
mod session;

pub use choices::{
    Align, BadgePlace, Cursor, Ellipsis, Justification, Level, Orientation, ScrollPolicy,
    SelectionMode, Side, Theme, Wrap,
};
pub use component::{Callback, Cell, Component, Look, Margin};
pub use content::*;
pub use datum::Datum;
pub use dialogs::{FileAction, OpenDialog};
pub use events::{DefaultAction, Notice, Request};
pub use model::{Model, Outcome, argument_problem, check_arguments};
pub use person::{Key, Pointer, Press};
pub use problem::Problem;
pub use session::{Screen, Shared};

pub use catalogo::gui::Kind;
/// Un número como lo muestra `escribir`.
pub use catalogo::number_text;

/// Lo que da cambiar algo de un componente.
pub(crate) type Written = Result<(), Problem>;
