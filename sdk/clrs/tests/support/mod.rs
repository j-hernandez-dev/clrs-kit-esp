//! Lo que comparten las pruebas del comando.
#![allow(dead_code, reason = "cada archivo de pruebas usa una parte")]

use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
use std::{fs, thread};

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
