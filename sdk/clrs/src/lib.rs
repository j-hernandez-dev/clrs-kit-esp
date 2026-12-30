//! Lo que comparten el comando `clrs` y los programas que exporta, y su servidor para editores.
//!
//! - `disk` lee los archivos de código.
//! - `editor` atiende a un editor por LSP. `json` es como se escriben los mensajes, y `tree`, el árbol de un programa.
//! - `terminal` es la consola de un programa.
//! - `package` pone un programa dentro de un ejecutable y lo saca de él.
//! - `exported` es lo que hace un ejecutable al abrirlo.
//! - `system` es lo que hay que pedir a cada sistema.
//!
//! Los ejecutables de los que parte son `clrs-consola` y `clrs-ventanas`, que están en `bin/`.

pub mod disk;
pub mod editor;
pub mod exported;
pub mod json;
pub mod package;
pub mod system;
pub mod terminal;
pub mod tree;
