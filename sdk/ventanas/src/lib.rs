//! Las ventanas de los programas de CLRS.
//!
//! CLRS VM guarda los componentes de un programa y sabe qué hace cada uno; aquí se dibujan y se recoge lo que hace la persona.
//!
//! - `theme` e `icons` son los colores, las medidas, la letra y los dibujos.
//! - `layout` calcula el lugar de cada componente, sin saber cómo se dibujan.
//! - `view` dibuja cada componente y dice qué hizo la persona con él.
//! - `pane` es lo que hay dentro de una ventana, y `keys`, sus teclas.
//! - `system` abre las ventanas en la pantalla, y `offscreen` las dibuja en una imagen, para las pruebas.
//!
//! Cómo encaja todo se explica en `docs/sdk/ventanas.md`.

mod icons;
mod keys;
mod layout;
pub mod offscreen;
mod pane;
mod system;
mod theme;
mod today;
mod view;

pub use egui;
pub use pane::Subject;
pub use system::SystemScreen;
pub use today::today;
