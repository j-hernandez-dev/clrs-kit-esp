//! `clrs`: el comando que une el compilador y la máquina virtual para la terminal y los editores.

use std::process::ExitCode;

/// Código de salida cuando la orden no se entiende.
const USAGE_ERROR: u8 = 2;

fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();

    if arguments.len() == 1 && arguments[0] == "--version" {
        println!(
            "clrs {} (bytecode {})",
            env!("CARGO_PKG_VERSION"),
            bytecode::FORMAT_VERSION
        );
        return ExitCode::SUCCESS;
    }

    eprintln!("Uso: clrs --version");
    ExitCode::from(USAGE_ERROR)
}
