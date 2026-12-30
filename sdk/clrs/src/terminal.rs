//! La consola de un programa: la terminal, o a donde se envíe su entrada y su salida.

use std::io::{self, BufRead, BufWriter, ErrorKind, Stdout, Write};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use clrs_vm::{Console, Line, Waker};

/// Lo que se ve cuando un programa espera un dato.
const PROMPT: &str = "> ";
/// Lo que tarda como mucho en verse lo que escribe un programa.
const DELAY: Duration = Duration::from_millis(15);

/// Por dónde se escribe. Lo comparten el programa y quien lo ejecuta.
///
/// Mostrar cada línea por separado cuesta mucho más que escribirla, así que se juntan las seguidas. Otro hilo las muestra
/// enseguida: un programa que calcula durante un rato no se queda con la última.
#[derive(Clone)]
pub struct Output(Arc<Shared>);

struct Shared {
    writer: Mutex<Writer>,
    /// Hay algo que mostrar.
    written: Condvar,
}

struct Writer {
    buffer: BufWriter<Stdout>,
    is_pending: bool,
    /// Si ya hay un hilo que lo muestra.
    is_watched: bool,
}

impl Default for Output {
    fn default() -> Self {
        Self(Arc::new(Shared {
            writer: Mutex::new(Writer {
                buffer: BufWriter::new(io::stdout()),
                is_pending: false,
                is_watched: false,
            }),
            written: Condvar::new(),
        }))
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Writer> {
        self.writer.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn watch(&self) {
        loop {
            drop(
                self.written
                    .wait_while(self.lock(), |writer| !writer.is_pending)
                    .unwrap_or_else(PoisonError::into_inner),
            );
            thread::sleep(DELAY);
            // Si no se puede, lo dirá lo siguiente que se escriba.
            let _ = self.lock().flush();
        }
    }
}

impl Writer {
    fn flush(&mut self) -> io::Result<()> {
        self.is_pending = false;
        self.buffer.flush()
    }
}

impl Output {
    /// Escribe un texto tal cual.
    pub fn write(&self, text: &str) -> io::Result<()> {
        self.write_parts(&[text])
    }

    fn write_parts(&self, parts: &[&str]) -> io::Result<()> {
        let mut writer = self.0.lock();

        for part in parts {
            check(writer.buffer.write_all(part.as_bytes()))?;
        }
        if !writer.is_pending {
            writer.is_pending = true;
            if writer.is_watched {
                self.0.written.notify_one();
            } else {
                let shared = Arc::clone(&self.0);

                writer.is_watched = true;
                thread::Builder::new()
                    .name("salida".to_owned())
                    .spawn(move || shared.watch())?;
            }
        }
        Ok(())
    }

    /// Muestra lo que falte.
    pub fn flush(&self) -> io::Result<()> {
        check(self.0.lock().flush())
    }
}

/// Si ya nadie lee lo que se escribe, como en `clrs programa.clrs | head`, no queda nada que hacer.
fn check(result: io::Result<()>) -> io::Result<()> {
    if matches!(&result, Err(error) if error.kind() == ErrorKind::BrokenPipe) {
        std::process::exit(1);
    }
    result
}

/// La consola de un programa.
#[derive(Default)]
pub struct Terminal {
    /// Por dónde escribe.
    pub output: Output,
    /// Quien lee la entrada mientras se atienden las ventanas.
    reader: Option<Reader>,
}

/// Por dónde se piden y se reciben las líneas.
struct Reader {
    ask: Sender<Waker>,
    lines: Receiver<io::Result<Option<String>>>,
    is_reading: bool,
}

impl Reader {
    fn start() -> io::Result<Self> {
        let (ask, asked) = mpsc::channel::<Waker>();
        let (tell, lines) = mpsc::channel();

        thread::Builder::new()
            .name("entrada".to_owned())
            .spawn(move || {
                for wake in asked {
                    if tell.send(read_line()).is_err() {
                        break;
                    }
                    wake();
                }
            })?;
        Ok(Self {
            ask,
            lines,
            is_reading: false,
        })
    }
}

fn read_line() -> io::Result<Option<String>> {
    let mut line = Vec::new();

    if io::stdin().lock().read_until(b'\n', &mut line)? == 0 {
        return Ok(None);
    }
    while matches!(line.last(), Some(b'\n' | b'\r')) {
        line.pop();
    }
    // Un archivo que no es UTF-8 se lee igual: lo que no se entiende se ve como «�».
    Ok(Some(String::from_utf8_lossy(&line).into_owned()))
}

impl Terminal {
    /// La que escribe por ahí.
    pub const fn new(output: Output) -> Self {
        Self {
            output,
            reader: None,
        }
    }

    fn prompt(&self) -> io::Result<()> {
        self.output.write(PROMPT)?;
        self.output.flush()
    }
}

impl Console for Terminal {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        self.output.write_parts(&[line, "\n"])
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        self.prompt()?;
        read_line()
    }

    fn poll_line(&mut self, wake: &Waker) -> io::Result<Line> {
        if !self.reader.as_ref().is_some_and(|reader| reader.is_reading) {
            self.prompt()?;
        }

        let reader = match &mut self.reader {
            Some(reader) => reader,
            None => self.reader.insert(Reader::start()?),
        };

        if !reader.is_reading {
            reader.is_reading = true;
            // Si quien lee ya no está, la entrada terminó.
            if reader.ask.send(Arc::clone(wake)).is_err() {
                return Ok(Line::Read(None));
            }
        }
        match reader.lines.try_recv() {
            Ok(line) => {
                reader.is_reading = false;
                line.map(Line::Read)
            }
            Err(TryRecvError::Empty) => Ok(Line::Waiting),
            Err(TryRecvError::Disconnected) => Ok(Line::Read(None)),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        self.output.flush()
    }
}
