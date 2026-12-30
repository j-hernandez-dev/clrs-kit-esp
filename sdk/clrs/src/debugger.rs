//! El servidor del depurador: `clrs dap`. Habla DAP, el protocolo con el que un editor depura un programa: puntos de interrupción,
//! avances, variables…
//!
//! El programa necesita una terminal donde escribir y leer, y sólo el editor puede abrirla. Por eso hay dos procesos: el que abre el
//! editor le pide una terminal, que ejecuta otro `clrs dap` con el programa, y desde ahí sólo pasa los mensajes de uno a otro. Si el
//! editor no sabe abrirla, basta el primero: el programa escribe y lee en la consola de depuración.
//!
//! - `client` son los mensajes, y `launch`, lo que se pide ejecutar.
//! - `relay` abre la terminal y pasa los mensajes.
//! - `session` contesta al editor mientras `running` ejecuta el programa en otro hilo.
//! - `sources`, `breakpoints` y `view` son los archivos, los puntos de interrupción y lo que se ve de un programa detenido.
//! - `reports` es lo que no está en DAP: los pasos y los resultados de las pruebas.

mod breakpoints;
mod client;
mod launch;
mod relay;
mod reports;
mod running;
mod session;
mod sources;
mod view;

use std::io::{self, BufRead, Write};
use std::sync::mpsc::SyncSender;
use std::thread;

pub use relay::{Link, attach};

use crate::json::parse;
use crate::style::Status;
use crate::transport;
use client::{Client, Request};
use launch::{Abilities, Launch};
use session::{Place, Session};

/// Lo que sabe hacer.
const CAPABILITIES: &str = r#"{"supportsConfigurationDoneRequest":true,"supportsTerminateRequest":true,"supportTerminateDebuggee":true,"supportsConditionalBreakpoints":true,"supportsHitConditionalBreakpoints":true,"supportsLogPoints":true}"#;

/// Atiende a un editor hasta que se despide o cierra la entrada.
///
/// Un programa con muchos niveles necesita [`with_deep_stack`](clrsc::with_deep_stack).
pub fn serve(input: impl BufRead + Send + 'static, output: impl Write) -> io::Result<()> {
    converse(input, output, Place::Editor).map(drop)
}

/// Lo mismo, con el programa en el sitio que se indica. Da cómo terminó, si llegó a ejecutarse.
fn converse(
    mut input: impl BufRead + Send + 'static,
    output: impl Write,
    place: Place,
) -> io::Result<Option<Status>> {
    let mut client = Client::new(output);
    let mut abilities = Abilities::default();
    let mut greeting = String::new();

    while let Some(text) = transport::read(&mut input)? {
        let Ok(message) = parse(&text) else {
            continue;
        };
        let Some(request) = Request::read(&message) else {
            continue;
        };

        match request.command {
            "initialize" => {
                abilities = Abilities::read(request.arguments);
                // En la terminal ya contestó quien la pidió.
                if place == Place::Editor {
                    client.respond(&request, Some(CAPABILITIES.to_owned()))?;
                }
                greeting.clone_from(&text);
            }
            "launch" => match Launch::read(request.arguments) {
                Ok(launch) => {
                    if place == Place::Editor && launch.in_terminal && abilities.opens_terminals {
                        return relay::run(&mut client, input, &greeting, &text, &launch)
                            .map(|()| None);
                    }
                    return Session::new(client, launch, abilities, place).run(&request, input);
                }
                Err(problem) => client.refuse(&request, &problem)?,
            },
            "disconnect" => return client.respond(&request, None).map(|()| None),
            command => client.refuse(&request, &not_available(command))?,
        }
    }
    Ok(None)
}

fn not_available(command: &str) -> String {
    format!("La operación «{command}» todavía no está disponible en el depurador CLRS.")
}

/// Lee los mensajes en otro hilo, y los reúne con lo demás que puede ocurrir. Al final envía que ya no hay más.
fn listen<E: Send + 'static>(
    mut input: impl BufRead + Send + 'static,
    events: SyncSender<E>,
    wrap: fn(Option<String>) -> E,
) {
    thread::spawn(move || {
        loop {
            let message = transport::read(&mut input).ok().flatten();
            let is_last = message.is_none();

            if events.send(wrap(message)).is_err() || is_last {
                break;
            }
        }
    });
}
