//! Ejecuta un programa como en la terminal y guarda lo que escribe, para compararlo con la 3.0.0.

use std::fs;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::atomic::{AtomicU32, Ordering};

use catalogo::find_function;
use clrs_vm::{Console, Environment};
use clrsc::{CompileFailure, Sources, normalize_path};

use crate::json::quote;
use crate::{Files, Program};

/// La semilla de los números al azar con la que se guardaron los resultados.
const SEED: u32 = 1;

/// El código con el que termina un programa que se detuvo por un error.
const FAILED: u8 = 70;

/// La consola de un programa: lo que recibe ya está escrito, y lo que escribe se guarda.
struct Recorded<'a> {
    input: Vec<&'a str>,
    output: String,
}

impl Console for Recorded<'_> {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        self.output.push_str(line);
        self.output.push('\n');
        Ok(())
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(self.input.pop().map(str::to_owned))
    }
}

/// Una carpeta vacía donde un programa puede crear archivos. Se borra al terminar.
struct Folder(PathBuf);

impl Folder {
    /// La de un programa, si usa archivos.
    fn for_program(program: &bytecode::Program) -> Option<Self> {
        static COUNT: AtomicU32 = AtomicU32::new(0);

        let uses_files = program
            .library
            .iter()
            .any(|name| find_function(name).is_some_and(|function| function.waits));

        uses_files.then(|| {
            let number = COUNT.fetch_add(1, Ordering::Relaxed);
            let folder =
                std::env::temp_dir().join(format!("clrs-pruebas-{}-{number}", std::process::id()));

            fs::create_dir(&folder).expect("se puede crear una carpeta temporal");
            Self(folder)
        })
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        // Si no se puede borrar, el sistema la quita con las demás temporales.
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Lo que hace un programa al ejecutarse, en JSON. Nada, si tiene errores o usa algo que el SDK todavía no sabe hacer.
pub fn run_json(program: &Program<'_>) -> Option<String> {
    let (path, source) = &program.files[0];
    let path = normalize_path(path).unwrap_or_else(|| path.to_string());
    let compiled = clrsc::compile(&path, source, &Files(&program.files)).ok()?;
    let mut console = Recorded {
        input: lines(&program.input),
        output: String::new(),
    };

    console.input.reverse();

    let folder = Folder::for_program(&compiled);
    let environment = Environment {
        console: &mut console,
        folder: folder.as_ref().map(|folder| folder.0.clone()),
        seed: Some(SEED),
    };

    let (status, error) = match clrs_vm::run(&compiled, environment) {
        Ok(notice) => (
            0,
            notice.map_or_else(String::new, |notice| format!("\n{notice}\n")),
        ),
        Err(error) => (FAILED, error.report(&compiled) + "\n"),
    };

    Some(format!(
        "{{\"status\":{status},\"output\":{},\"error\":{}}}",
        quote(&console.output),
        quote(&error)
    ))
}

/// Las líneas de una entrada. Después de la última puede no haber un salto.
fn lines(input: &str) -> Vec<&str> {
    let mut lines: Vec<_> = input
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect();

    if lines.last() == Some(&"") {
        lines.pop();
    }
    lines
}

/// La terminal.
struct Terminal(io::BufWriter<io::Stdout>);

impl Console for Terminal {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        self.0.write_all(line.as_bytes())?;
        self.0.write_all(b"\n")
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        let mut line = String::new();

        self.0.flush()?;
        if io::stdin().lock().read_line(&mut line)? == 0 {
            return Ok(None);
        }
        Ok(Some(line.trim_end_matches(['\r', '\n']).to_owned()))
    }
}

/// Los archivos del disco.
struct Disk;

impl Sources for Disk {
    fn find(&self, path: &str) -> Option<String> {
        fs::canonicalize(path)
            .ok()
            .and_then(|path| normalize_path(path.to_str()?.trim_start_matches(r"\\?\")))
    }

    fn read(&self, path: &str) -> io::Result<String> {
        fs::read_to_string(path)
    }
}

fn compile_file(path: &str) -> Result<bytecode::Program, String> {
    let path = Disk
        .find(path)
        .ok_or_else(|| format!("no se encontró {path}"))?;
    let source = fs::read_to_string(&path).map_err(|error| format!("{path}: {error}"))?;

    clrsc::compile(&path, &source, &Disk).map_err(|failure| match failure {
        CompileFailure::NotYet(what) => format!("el SDK todavía no sabe usar {what}"),
        CompileFailure::Errors(errors) => errors
            .iter()
            .map(|error| {
                let line = error.location.map_or(0, |place| place.start_line);

                format!("línea {line}: {}", error.message)
            })
            .collect::<Vec<_>>()
            .join("\n"),
    })
}

/// Ejecuta un programa del disco en la terminal.
pub fn run_file(path: &str) -> Result<ExitCode, String> {
    let program = compile_file(path)?;
    let mut terminal = Terminal(io::BufWriter::new(io::stdout()));
    let result = clrs_vm::run(&program, Environment::new(&mut terminal));

    terminal.0.flush().map_err(|error| error.to_string())?;
    Ok(match result {
        Ok(notice) => {
            if let Some(notice) = notice {
                eprintln!("\n{notice}");
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{}", error.report(&program));
            ExitCode::from(FAILED)
        }
    })
}

/// Muestra el bytecode de un programa del disco.
pub fn show_bytecode(path: &str) -> Result<ExitCode, String> {
    print!("{}", compile_file(path)?.listing());
    Ok(ExitCode::SUCCESS)
}
