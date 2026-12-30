//! `clrs`: el comando que une el compilador y la máquina virtual para la terminal y los editores.
//!
//! - `arguments` lee la orden y `help` explica cuáles hay.
//! - `orders` hace cada una.

mod arguments;
mod help;
mod orders;

use std::io::ErrorKind;
use std::process::ExitCode;

use arguments::{Order, Request, read_arguments};
use clrs::style::{Status, Style};

/// El código de salida cuando el programa tiene errores o alguna prueba no pasa.
const FAILURE: u8 = 1;
/// El de una orden que no se entiende.
const USAGE_ERROR: u8 = 2;

fn main() -> ExitCode {
    let request = match read_arguments(std::env::args_os().skip(1)) {
        Ok(request) => request,
        Err(problem) => {
            eprintln!("{problem}\n\n{}", help::USAGE);
            return ExitCode::from(USAGE_ERROR);
        }
    };

    match request {
        Request::Version => {
            println!(
                "clrs {} (bytecode {})",
                env!("CARGO_PKG_VERSION"),
                bytecode::FORMAT_VERSION
            );
            ExitCode::SUCCESS
        }
        Request::Help => {
            println!("{}", help::all());
            ExitCode::SUCCESS
        }
        Request::Notices => {
            print!("{}", help::NOTICES.concat());
            ExitCode::SUCCESS
        }
        Request::Serve => {
            let input = std::io::BufReader::new(std::io::stdin());
            let has_left_well = clrsc::with_deep_stack(move || {
                clrs::editor::serve(input, &mut std::io::stdout().lock())
            });

            match has_left_well {
                Ok(true) => ExitCode::SUCCESS,
                _ => ExitCode::from(FAILURE),
            }
        }
        Request::Debug(None) => {
            let input = std::io::BufReader::new(std::io::stdin());
            let result =
                clrsc::with_deep_stack(move || clrs::debugger::serve(input, std::io::stdout()));

            // Lo que quede en marcha termina con el comando.
            if result.is_ok() {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(FAILURE)
            }
        }
        Request::Debug(Some(link)) => {
            clrs::system::watch_interrupts();
            match clrsc::with_deep_stack(|| clrs::debugger::attach(&link)) {
                Ok(Some(Status::Correct | Status::Cancelled)) => ExitCode::SUCCESS,
                Ok(_) => ExitCode::from(FAILURE),
                Err(error) => {
                    // Nadie la espera ya: se repitió la orden que escribió el editor.
                    let problem = if error.kind() == ErrorKind::ConnectionRefused {
                        "Esta orden la escribe el editor y sólo sirve una vez. Ejecuta otra vez el programa desde él, o escribe clrs y el nombre del archivo.".to_owned()
                    } else {
                        format!(
                            "Se perdió la conexión con el editor que abrió el programa: {error}"
                        )
                    };

                    eprintln!("{}", Style::errors().error(&problem));
                    ExitCode::from(FAILURE)
                }
            }
        }
        Request::Do(order) => {
            // Antes que nada: lo siguiente ya abre otro hilo.
            clrs::system::watch_interrupts();
            // Un programa con muchos niveles, uno dentro de otro, no cabe en la pila normal.
            clrsc::with_deep_stack(|| match order {
                Order::Run(path) => orders::run::start(&path),
                Order::Test(path) => orders::test::start(&path),
                Order::Compile { path, output } => orders::compile::start(&path, output),
                Order::Export { path, output } => orders::export::start(&path, output),
                Order::Listing(path) => orders::compile::show_listing(&path),
            })
        }
    }
}
