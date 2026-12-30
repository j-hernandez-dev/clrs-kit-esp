//! `clrs exportar`.
//!
//! El ejecutable es una copia de CLRS VM con el programa dentro. Hay dos bases, que están junto a `clrs`: la de los programas
//! con ventanas pesa mucho más, y los demás no la necesitan.

use std::env::consts::EXE_SUFFIX;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use bytecode::{Instruction, Program};
use catalogo::Library;
use clrs::package::{attach, show_console};

use super::compile::prepare_to_deliver;
use super::{create, short, size_text};
use crate::FAILURE;
use crate::faults::{Purpose, show_problem};
use crate::style::Style;

/// Crea un ejecutable.
pub fn start(path: &Path, output: Option<PathBuf>) -> ExitCode {
    let Some((source, program)) = prepare_to_deliver(path, "exporta") else {
        return ExitCode::from(FAILURE);
    };
    let output = output.map_or_else(
        || {
            source
                .path
                .with_extension(EXE_SUFFIX.trim_start_matches('.'))
        },
        with_suffix,
    );
    let created = if output == source.path {
        Err(
            "El ejecutable no puede llamarse como el programa. Indica otro nombre con «--salida»."
                .to_owned(),
        )
    } else {
        build(&program).and_then(|bytes| {
            create(&output, &bytes, true)?;
            Ok(bytes.len())
        })
    };

    match created {
        Ok(size) => {
            show_created(&output, size, &program);
            ExitCode::SUCCESS
        }
        Err(problem) => {
            show_problem(Purpose::Build, &source.name(), &problem);
            ExitCode::from(FAILURE)
        }
    }
}

/// En Windows un ejecutable tiene que terminar en `.exe`. Lo demás del nombre se deja como está.
fn with_suffix(path: PathBuf) -> PathBuf {
    let has_suffix = path.to_string_lossy().to_lowercase().ends_with(EXE_SUFFIX);

    if has_suffix {
        return path;
    }

    let mut path = path.into_os_string();

    path.push(EXE_SUFFIX);
    path.into()
}

fn build(program: &Program) -> Result<Vec<u8>, String> {
    let has_windows = uses_windows(program);
    let name = format!(
        "clrs-{}{EXE_SUFFIX}",
        if has_windows { "ventanas" } else { "consola" }
    );
    let mut bytes = std::env::current_exe()
        .map(|own| own.with_file_name(&name))
        .and_then(fs::read)
        .map_err(|error| {
            format!(
                "No se pudo leer {name}, que va junto a clrs: {error}. Vuelve a instalar CLRS SDK."
            )
        })?;

    if has_windows
        && has(program, |instruction| {
            matches!(instruction, Instruction::Read { .. })
        })
    {
        show_console(&mut bytes);
    }
    attach(&mut bytes, program);
    Ok(bytes)
}

fn uses_windows(program: &Program) -> bool {
    program
        .library
        .iter()
        .any(|name| Library::of(name) == Some(Library::Gui))
}

fn has(program: &Program, is_wanted: impl Fn(&Instruction) -> bool) -> bool {
    program
        .functions
        .iter()
        .flat_map(|function| &function.code)
        .any(is_wanted)
}

fn show_created(path: &Path, size: usize, program: &Program) {
    let style = Style::output();
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let system = if cfg!(windows) { "Windows" } else { "Linux" };

    println!(
        "{}",
        style.success(&format!("Se creó {} ({}).", short(path), size_text(size)))
    );
    println!("  Funciona en {system} de 64 bits sin instalar nada.");
    if cfg!(windows)
        && uses_windows(program)
        && has(program, |instruction| {
            matches!(instruction, Instruction::Write { .. })
        })
        && !has(program, |instruction| {
            matches!(instruction, Instruction::Read { .. })
        })
    {
        println!("  Lo que muestra con «escribir» sólo se ve si se abre desde una terminal.");
    }
    println!(
        "{}",
        style.soft(&format!(
            "  Lleva dentro las licencias de lo que usa: {name} --licencias"
        ))
    );
}
