//! CLRS VM, la máquina virtual de CLRS: ejecuta bytecode.
//!
//! No lee código CLRS ni conoce el compilador. [`run`] ejecuta un programa, y [`Console`] es por dónde lee y escribe.
//!
//! - `machine` es el ciclo que ejecuta las instrucciones.
//! - `value` y `heap` son los valores y dónde se guardan los que ocupan más que un número.
//! - `convert`, `power` y `show` dicen qué hacen las operaciones y cómo se escribe cada valor.

mod array;
mod console;
mod convert;
mod error;
mod heap;
mod machine;
mod power;
mod show;
mod text;
mod value;

pub use console::Console;
pub use error::RuntimeError;
pub use machine::run;
