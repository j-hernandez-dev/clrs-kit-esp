//! Por dónde lee y escribe un programa.

use std::io;

/// La consola de un programa: la terminal, un archivo, un panel del editor…
pub trait Console {
    /// Escribe una línea. No lleva el salto del final.
    fn write_line(&mut self, line: &str) -> io::Result<()>;

    /// Lee una línea, sin su salto. Nada, si la entrada ya terminó.
    fn read_line(&mut self) -> io::Result<Option<String>>;
}
