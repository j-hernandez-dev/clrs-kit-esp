//! Por dónde lee y escribe un programa.

use std::io;
use std::sync::Arc;

/// Despierta a un programa que espera.
pub type Waker = Arc<dyn Fn() + Send + Sync>;

/// Lo que da pedir una línea sin esperarla.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Line {
    /// La línea. Nada, si la entrada ya terminó.
    Read(Option<String>),
    /// Todavía no la hay.
    Waiting,
}

/// La consola de un programa: la terminal, un archivo, un panel del editor…
pub trait Console {
    /// Escribe una línea. No lleva el salto del final.
    fn write_line(&mut self, line: &str) -> io::Result<()>;

    /// Lee una línea, sin su salto. Nada, si la entrada ya terminó.
    fn read_line(&mut self) -> io::Result<Option<String>>;

    /// Lo mismo, pero sin esperar a que se escriba: si todavía no hay ninguna línea, avisa cuando la haya y se le vuelve a
    /// preguntar. Con ventanas, el programa las atiende mientras tanto. Una consola que no sabe hacerlo espera.
    fn poll_line(&mut self, _wake: &Waker) -> io::Result<Line> {
        self.read_line().map(Line::Read)
    }

    /// El programa va a esperar a que ocurra algo: lo que escribió ya tiene que verse.
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
