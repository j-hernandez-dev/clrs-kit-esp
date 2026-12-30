//! Ejecutar el programa en una terminal del editor.
//!
//! La terminal ejecuta `clrs dap --conectar`, que se conecta a este proceso por la red del propio equipo. Con una clave, para que
//! no pueda hacerlo otro programa. Después sólo hay que pasar los mensajes.

use std::fmt;
use std::hash::{BuildHasher, Hasher, RandomState};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, Shutdown, TcpListener, TcpStream};
use std::str::FromStr;
use std::sync::mpsc::{RecvTimeoutError, SyncSender, sync_channel};
use std::thread;
use std::time::{Duration, Instant};

use super::client::{Client, Request};
use super::launch::Launch;
use super::session::{Place, describe_end};
use super::{converse, listen};
use crate::json::{Object, Value, list, parse, quote};
use crate::style::Status;
use crate::transport;

/// Lo más que se espera a que la terminal ejecute el programa. Una puede tardar en empezar, o preguntar algo.
const PATIENCE: Duration = Duration::from_mins(2);
/// Lo más que se espera a que el otro lado lea lo último.
const FAREWELL: Duration = Duration::from_secs(2);

/// Con quién se conecta el que se ejecuta en la terminal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Link {
    port: u16,
    key: String,
}

impl fmt::Display for Link {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}:{}", self.port, self.key)
    }
}

impl FromStr for Link {
    type Err = ();

    fn from_str(text: &str) -> Result<Self, ()> {
        let (port, key) = text.split_once(':').ok_or(())?;

        Ok(Self {
            port: port.parse().map_err(|_| ())?,
            key: key.to_owned(),
        })
    }
}

/// Depura en esta terminal el programa que pide el otro lado. Da cómo terminó.
pub fn attach(link: &Link) -> io::Result<Option<Status>> {
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, link.port))?;

    stream.set_nodelay(true)?;
    writeln!(stream, "{}", link.key)?;

    let input = BufReader::new(stream.try_clone()?);
    let result = converse(input, stream.try_clone()?, Place::Terminal);

    // Cerrar con algo sin leer perdería lo último que se envió: se espera a que el otro lado termine.
    if stream.shutdown(Shutdown::Write).is_ok() && stream.set_read_timeout(Some(FAREWELL)).is_ok() {
        let mut rest = [0; 256];

        while matches!(stream.read(&mut rest), Ok(count) if count > 0) {}
    }
    result
}

/// Lo que puede ocurrir.
enum Event {
    /// Un mensaje del editor. Nada, si ya no hay más.
    Editor(Option<String>),
    /// El programa se conectó.
    Linked(TcpStream),
    /// Un mensaje suyo. Nada, si se desconectó.
    Program(Option<String>),
}

/// Pide una terminal y pasa los mensajes hasta que se despide el editor. `greeting` y `order` son los que ya envió: el primero, y el
/// que pide ejecutar el programa.
pub fn run<W: Write>(
    client: &mut Client<W>,
    input: impl BufRead + Send + 'static,
    greeting: &str,
    order: &str,
    launch: &Launch,
) -> io::Result<()> {
    let (sender, events) = sync_channel(64);
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let link = Link {
        port: listener.local_addr()?.port(),
        key: new_key(),
    };

    client.ask("runInTerminal", describe_terminal(launch, &link)?)?;
    listen(input, sender.clone(), Event::Editor);
    thread::spawn({
        let sender = sender.clone();

        move || {
            if let Some(stream) = wait_for(&listener, &link.key) {
                let _ = sender.send(Event::Linked(stream));
            }
        }
    });

    let mut relay = Relay {
        client,
        program: None,
        waiting: vec![greeting.to_owned(), order.to_owned()],
        unanswered: Vec::new(),
        is_ending: false,
        is_farewell: false,
        has_ended: false,
    };
    let limit = Instant::now() + PATIENCE;
    let mut is_linked = false;

    loop {
        let event = if is_linked {
            events.recv().map_err(|_| RecvTimeoutError::Disconnected)
        } else {
            events.recv_timeout(limit.saturating_duration_since(Instant::now()))
        };

        match event {
            Ok(Event::Editor(Some(message))) => {
                if relay.receive(message)? {
                    return Ok(());
                }
            }
            // El editor se cerró: al soltar la conexión, el programa también termina.
            Ok(Event::Editor(None)) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
            Ok(Event::Linked(stream)) => {
                is_linked = true;
                relay.connect(stream, &sender)?;
            }
            Ok(Event::Program(Some(message))) => relay.pass(&message)?,
            Ok(Event::Program(None)) => {
                if relay.disconnect()? {
                    return Ok(());
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                return relay.give_up("La terminal no llegó a ejecutar el programa.");
            }
        }
    }
}

struct Relay<'a, W> {
    client: &'a mut Client<W>,
    program: Option<TcpStream>,
    /// Lo que se le enviará cuando se conecte.
    waiting: Vec<String>,
    /// Lo que pidió el editor y todavía no tiene respuesta: su número y qué es.
    unanswered: Vec<(String, String)>,
    /// Si el editor pidió que el programa termine, y si se despidió.
    is_ending: bool,
    is_farewell: bool,
    /// Si ya se avisó de que terminó.
    has_ended: bool,
}

impl<W: Write> Relay<'_, W> {
    /// Un mensaje del editor. Dice si no queda nada que hacer.
    fn receive(&mut self, text: String) -> io::Result<bool> {
        let Ok(message) = parse(&text) else {
            return Ok(false);
        };
        let Some(request) = Request::read(&message) else {
            // Lo único que se le pide es la terminal.
            if message
                .get("success")
                .is_some_and(|success| !success.is_true())
            {
                let reason = message.get("message").and_then(Value::as_text);

                self.give_up(&format!(
                    "No se pudo abrir la terminal: {}",
                    reason.unwrap_or("el editor no dice por qué.")
                ))?;
                return Ok(true);
            }
            return Ok(false);
        };

        self.is_ending |= request.is_ending();
        self.is_farewell |= request.is_farewell();
        if let Some(program) = &mut self.program {
            self.unanswered
                .push((request.number.to_owned(), request.command.to_owned()));
            // Si ya no está, enseguida se sabrá.
            let _ = transport::write(program, &text);
            return Ok(false);
        }
        if request.is_ending() {
            self.client.respond(&request, None)?;
            self.end()?;
            return Ok(self.is_farewell);
        }
        if self.has_ended {
            self.client.refuse(&request, "El programa ya terminó.")?;
        } else {
            self.waiting.push(text);
        }
        Ok(false)
    }

    /// El programa se conectó: recibe lo que se le pidió hasta ahora.
    fn connect(&mut self, stream: TcpStream, sender: &SyncSender<Event>) -> io::Result<()> {
        stream.set_nodelay(true)?;
        listen(
            BufReader::new(stream.try_clone()?),
            sender.clone(),
            Event::Program,
        );
        self.program = Some(stream);
        for message in std::mem::take(&mut self.waiting) {
            if let Some(program) = &mut self.program {
                let _ = transport::write(program, &message);
            }
            self.note(&message);
        }
        Ok(())
    }

    /// Apunta lo que espera una respuesta del programa. El saludo ya la tuvo.
    fn note(&mut self, text: &str) {
        if let Ok(message) = parse(text)
            && let Some(request) = Request::read(&message)
            && request.command != "initialize"
        {
            self.unanswered
                .push((request.number.to_owned(), request.command.to_owned()));
        }
    }

    /// Un mensaje del programa.
    fn pass(&mut self, text: &str) -> io::Result<()> {
        if let Ok(message) = parse(text) {
            if let Some(number) = message.get("request_seq") {
                self.unanswered.retain(|(own, _)| own != number.raw);
            }
            self.has_ended |= message.get("event").and_then(Value::as_text) == Some("terminated");
        }
        self.client.forward(text)
    }

    /// El programa se desconectó: terminó, o se cerró su terminal. Dice si no queda nada que hacer.
    fn disconnect(&mut self) -> io::Result<bool> {
        self.program = None;
        for (number, command) in std::mem::take(&mut self.unanswered) {
            let request = Request {
                number: &number,
                command: &command,
                arguments: &Value::default(),
            };

            if request.is_ending() {
                self.client.respond(&request, None)?;
            } else {
                self.client.refuse(&request, "El programa ya terminó.")?;
            }
        }
        self.end()?;
        Ok(self.is_farewell)
    }

    /// Avisa de que el programa terminó, si no lo hizo él.
    fn end(&mut self) -> io::Result<()> {
        if !std::mem::replace(&mut self.has_ended, true) {
            let (text, is_error) = describe_end(Status::Cancelled, false, self.is_ending);

            self.client.say(text, is_error)?;
            self.client.tell("terminated", None)?;
        }
        Ok(())
    }

    /// No se pudo ejecutar.
    fn give_up(&mut self, problem: &str) -> io::Result<()> {
        for text in std::mem::take(&mut self.waiting) {
            if let Ok(message) = parse(&text)
                && let Some(request) = Request::read(&message)
                && request.command != "initialize"
            {
                self.client.refuse(&request, problem)?;
            }
        }
        if !std::mem::replace(&mut self.has_ended, true) {
            self.client.tell("terminated", None)?;
        }
        Ok(())
    }
}

/// Espera a quien tiene la clave.
fn wait_for(listener: &TcpListener, key: &str) -> Option<TcpStream> {
    loop {
        let (stream, _) = listener.accept().ok()?;
        let mut own = vec![0; key.len() + 1];

        stream.set_read_timeout(Some(FAREWELL)).ok()?;
        if (&stream).read_exact(&mut own).is_ok() && own.strip_suffix(b"\n") == Some(key.as_bytes())
        {
            stream.set_read_timeout(None).ok()?;
            return Some(stream);
        }
    }
}

/// Una clave que no se puede adivinar: cada `RandomState` empieza con números al azar del sistema.
fn new_key() -> String {
    let part = || RandomState::new().build_hasher().finish();

    format!("{:016x}{:016x}", part(), part())
}

fn describe_terminal(launch: &Launch, link: &Link) -> io::Result<String> {
    let folder = match &launch.folder {
        Some(folder) => folder.clone(),
        None => std::env::current_dir()?,
    };
    let command = std::env::current_exe()?;

    Ok(Object::new()
        .text("kind", "integrated")
        .text("title", "CLRS")
        .text("cwd", &folder.to_string_lossy())
        .field(
            "args",
            list(
                [
                    command.to_string_lossy().as_ref(),
                    "dap",
                    "--conectar",
                    &link.to_string(),
                ]
                .map(quote),
            ),
        )
        .end())
}

#[cfg(test)]
mod tests {
    use super::{Link, new_key};

    #[test]
    fn a_link_is_read_as_it_is_written() {
        let link = Link {
            port: 40_000,
            key: new_key(),
        };

        assert_eq!(link.to_string().parse(), Ok(link));
        for broken in ["", "40000", "x:y", "70000:a"] {
            assert_eq!(broken.parse::<Link>(), Err(()), "{broken}");
        }
    }

    #[test]
    fn each_key_is_different() {
        let keys = [new_key(), new_key(), new_key()];

        assert!(keys.iter().all(|key| key.len() == 32));
        assert!(keys[0] != keys[1] && keys[1] != keys[2]);
        assert_ne!(keys[0][..16], keys[0][16..]);
    }
}
