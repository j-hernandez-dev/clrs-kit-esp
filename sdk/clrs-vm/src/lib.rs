//! CLRS VM, la máquina virtual de CLRS: ejecuta bytecode.
//!
//! No lee código CLRS ni conoce el compilador. [`run`] ejecuta un programa, y [`Environment`] es lo que usa de fuera: la
//! [`Console`] por la que lee y escribe, y la carpeta de sus archivos.
//!
//! - `machine` es el ciclo que ejecuta las instrucciones.
//! - `value` y `heap` son los valores y dónde se guardan los que ocupan más que un número.
//! - `library` son las funciones de `clrs.lib.std`, con sus cálculos en `math` y su orden alfabético en `collation`.
//! - `convert`, `power` y `show` dicen qué hacen las operaciones y cómo se escribe cada valor.

mod array;
mod collation;
mod console;
mod convert;
mod error;
mod heap;
mod library;
mod machine;
mod math;
mod power;
mod show;
mod text;
mod value;

pub use console::Console;
pub use error::RuntimeError;
pub use machine::{Environment, run};
