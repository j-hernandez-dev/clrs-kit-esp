//! La pila que necesita el compilador.

use std::panic;
use std::thread;

/// Un nivel del programa ocupa hasta 10 KB de pila sin optimizar, y caben [`MAXIMUM_LEVELS`]. El
/// sistema sólo da la memoria que se llega a usar.
///
/// [`MAXIMUM_LEVELS`]: crate::MAXIMUM_LEVELS
const STACK_SIZE: usize = 64 << 20;

/// Hace un trabajo con pila suficiente para cualquier programa que se admite.
///
/// Leer un programa y recorrer su árbol baja un nivel cada vez, y la pila normal no alcanza para los
/// más anidados. Basta con usarlo una vez, alrededor de todo el trabajo.
pub fn with_deep_stack<T: Send>(work: impl FnOnce() -> T + Send) -> T {
    thread::scope(|scope| {
        thread::Builder::new()
            .stack_size(STACK_SIZE)
            .spawn_scoped(scope, work)
            .expect("hace falta un hilo con más pila")
            .join()
            .unwrap_or_else(|problem| panic::resume_unwind(problem))
    })
}
