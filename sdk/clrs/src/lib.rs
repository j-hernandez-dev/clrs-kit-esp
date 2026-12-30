//! Lo que comparten el comando `clrs` y los programas que exporta, y sus servidores para editores.
//!
//! - `files` abre y compila el programa que se pide, y `disk` lee los archivos de código.
//! - `style`, `faults` y `results` son lo que se ve en la terminal. `terminal` es la consola de un programa, y `stage` lo ejecuta
//!   en ella.
//! - `editor` atiende a un editor por LSP, y `debugger`, por DAP. `transport` separa los mensajes, `json` es como se escriben y
//!   `tree`, el árbol de un programa.
//! - `package` pone un programa dentro de un ejecutable y lo saca de él.
//! - `exported` es lo que hace un ejecutable al abrirlo.
//! - `system` es lo que hay que pedir a cada sistema.
//!
//! Los ejecutables de los que parte son `clrs-consola` y `clrs-ventanas`, que están en `bin/`.

pub mod debugger;
pub mod disk;
pub mod editor;
pub mod exported;
pub mod faults;
pub mod files;
pub mod json;
pub mod package;
pub mod results;
pub mod stage;
pub mod style;
pub mod system;
pub mod terminal;
mod transport;
pub mod tree;
