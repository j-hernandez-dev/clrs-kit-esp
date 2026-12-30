//! Lo que comparten las pruebas del comando.
#![allow(dead_code, reason = "cada archivo de pruebas usa una parte")]

use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Output, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;
use std::{fs, thread};

use clrs::json::{Value, parse};

/// Lo más que se espera un mensaje. Un equipo cargado tarda más.
pub const PATIENCE: Duration = Duration::from_secs(30);

/// El comando, con esos argumentos.
pub fn clrs(arguments: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_clrs"));

    command.args(arguments);
    command
}

/// Ejecuta algo que recibe esa entrada, y espera a que termine.
pub fn run(command: &mut Command, input: &str) -> Output {
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = start(command);
    let mut entry = child.stdin.take().expect("tiene entrada");
    let input = input.to_owned();
    // Si termina sin leerla toda, no pasa nada.
    let writer = thread::spawn(move || entry.write_all(input.as_bytes()));
    let output = child.wait_with_output().expect("termina");

    let _ = writer.join();
    output
}

/// En Linux, un ejecutable recién copiado puede seguir abierto un momento: lo tiene el proceso que otra prueba está creando.
fn start(command: &mut Command) -> Child {
    for _ in 0..100 {
        match command.spawn() {
            Err(error) if error.kind() == ErrorKind::ExecutableFileBusy => {
                thread::sleep(Duration::from_millis(20));
            }
            result => return result.expect("se puede ejecutar"),
        }
    }
    panic!("el ejecutable sigue ocupado");
}

/// Un servidor de `clrs`, y lo que se habla con él.
pub struct Server {
    pub process: Child,
    /// Por dónde se le habla. Al soltarla, el servidor ve que el editor se cerró.
    pub input: Option<ChildStdin>,
    messages: Receiver<String>,
    /// Lo que envió mientras se esperaba otra cosa.
    kept: Vec<String>,
}

impl Server {
    pub fn open(arguments: &[&str]) -> Self {
        let mut process = clrs(arguments)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("se puede ejecutar");
        let mut output = BufReader::new(process.stdout.take().unwrap());
        let (sender, messages) = channel();

        thread::spawn(move || {
            loop {
                let mut header = String::new();

                if output.read_line(&mut header).unwrap_or(0) == 0 {
                    return;
                }

                let length = header.trim().strip_prefix("Content-Length: ").unwrap();
                let mut content = vec![0; length.parse().unwrap()];
                let mut blank = [0; 2];

                output.read_exact(&mut blank).unwrap();
                output.read_exact(&mut content).unwrap();
                if sender.send(String::from_utf8(content).unwrap()).is_err() {
                    return;
                }
            }
        });
        Self {
            input: process.stdin.take(),
            process,
            messages,
            kept: Vec::new(),
        }
    }

    pub fn send(&mut self, content: &str) {
        let input = self.input.as_mut().expect("el editor sigue abierto");

        write!(input, "Content-Length: {}\r\n\r\n{content}", content.len())
            .expect("el servidor escucha");
    }

    /// El siguiente mensaje que cumple algo.
    pub fn wait(&mut self, accepts: impl Fn(&Value<'_>) -> bool) -> String {
        self.wait_for(PATIENCE, accepts)
            .expect("el servidor contesta")
    }

    /// Lo mismo, si llega antes de un tiempo.
    pub fn wait_for(
        &mut self,
        patience: Duration,
        accepts: impl Fn(&Value<'_>) -> bool,
    ) -> Option<String> {
        let is_it = |message: &String| accepts(&parse(message).expect("envía JSON"));

        if let Some(index) = self.kept.iter().position(&is_it) {
            return Some(self.kept.remove(index));
        }
        loop {
            let message = self.messages.recv_timeout(patience).ok()?;

            if is_it(&message) {
                return Some(message);
            }
            self.kept.push(message);
        }
    }

    /// Espera a que termine, y da su código de salida.
    pub fn exit_code(&mut self) -> Option<i32> {
        self.process.wait().unwrap().code()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        // Si una prueba falla, que no se quede abierto.
        let _ = self.process.kill();
    }
}

/// Lo que escribió algo, como texto.
pub fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Una carpeta que se borra al terminar.
pub struct Folder(PathBuf);

impl Folder {
    pub fn new() -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);

        let number = COUNT.fetch_add(1, Ordering::Relaxed);
        let path = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("clrs-{}-{number}", std::process::id()));

        fs::create_dir_all(&path).expect("se puede crear una carpeta");
        Self(path)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }

    pub fn write(&self, name: &str, content: &str) {
        self.write_bytes(name, content.as_bytes());
    }

    pub fn write_bytes(&self, name: &str, content: &[u8]) {
        let path = self.0.join(name);

        fs::create_dir_all(path.parent().expect("está en una carpeta"))
            .expect("se puede crear una carpeta");
        fs::write(path, content).expect("se puede escribir");
    }

    pub fn read(&self, name: &str) -> Vec<u8> {
        fs::read(self.0.join(name)).expect("existe")
    }

    pub fn remove(&self, name: &str) {
        fs::remove_file(self.0.join(name)).expect("existe");
    }

    /// Lo que tiene, en orden.
    pub fn names(&self) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(&self.0)
            .expect("existe")
            .map(|entry| {
                entry
                    .expect("se puede leer")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();

        names.sort();
        names
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        // Un antivirus puede tener abierto un ejecutable: lo que quede se borra con la carpeta de Cargo.
        let _ = fs::remove_dir_all(&self.0);
    }
}
