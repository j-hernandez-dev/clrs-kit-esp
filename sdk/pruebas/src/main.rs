//! Compara el SDK con los casos guardados de la 3.0.0, o evalúa los programas que recibe.
//!
//! - `pruebas` compara todos los casos y muestra cuántos coinciden.
//! - `pruebas evaluar` lee un caso por línea y escribe, en otra línea, lo que da el SDK con él. Lo
//!   usa `scripts/sdk/compare.mjs`.
//! - `pruebas ejecutar archivo` ejecuta un programa en la terminal y `pruebas bytecode archivo` muestra en qué se
//!   compila. Con `--pasos`, para seguirlo, y con `--sin-ventanas`, sin abrir las suyas. Los dos son provisionales: serán órdenes de `clrs`.
//! - `pruebas ventanas archivo guion carpeta` usa las ventanas de un programa siguiendo un guion, sin abrirlas, y guarda
//!   imágenes de ellas.

use std::io::{self, BufRead, Write};
use std::process::ExitCode;

use pruebas::{Case, check_all, follow_script, run_file, show_bytecode};

fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args().skip(1).collect();
    let arguments: Vec<_> = arguments.iter().map(String::as_str).collect();
    let result = match arguments[..] {
        [] => compare_saved_cases(),
        ["evaluar"] => clrsc::with_deep_stack(evaluate_input),
        ["ejecutar", path] => clrsc::with_deep_stack(|| run_file(path, true)),
        ["ejecutar", path, "--sin-ventanas"] => clrsc::with_deep_stack(|| run_file(path, false)),
        ["bytecode", path] => clrsc::with_deep_stack(|| show_bytecode(path, false)),
        ["bytecode", path, "--pasos"] => clrsc::with_deep_stack(|| show_bytecode(path, true)),
        ["componentes", path] => compare_components(path),
        ["ventanas", path, script, folder] => {
            clrsc::with_deep_stack(|| follow_script(path, script, folder))
        }
        _ => Err(
            "Uso: pruebas [evaluar | ejecutar archivo [--sin-ventanas] | bytecode archivo [--pasos] | componentes archivo | ventanas archivo guion carpeta]"
                .to_owned(),
        ),
    };

    match result {
        Ok(code) => code,
        Err(problem) => {
            eprintln!("{problem}");
            ExitCode::from(2)
        }
    }
}

fn compare_saved_cases() -> Result<ExitCode, String> {
    let report = check_all()?;

    print!("{report}");
    for problem in &report.problems {
        println!("\n{problem}");
    }

    Ok(if report.problems.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

fn evaluate_input() -> Result<ExitCode, String> {
    let mut output = io::stdout().lock();

    for line in io::stdin().lock().lines() {
        let line = line.map_err(|error| format!("no se puede leer la entrada: {error}"))?;
        let case = Case::read(&line)?;

        writeln!(output, "{}", case.evaluate().to_json())
            .map_err(|error| format!("no se puede escribir la salida: {error}"))?;
    }

    Ok(ExitCode::SUCCESS)
}

/// Repite unas operaciones de la biblioteca gráfica que ya se hicieron con la 3.0.0.
fn compare_components(path: &str) -> Result<ExitCode, String> {
    let text = std::fs::read_to_string(path).map_err(|error| format!("{path}: {error}"))?;
    let mut count = 0;
    let mut different = 0;

    for (line, session) in text.lines().enumerate() {
        match pruebas::components::compare(session) {
            Ok(operations) => count += operations,
            Err(difference) => {
                different += 1;
                println!("Sesión {}, {difference}\n", line + 1);
            }
        }
    }
    println!("{count} operaciones iguales; {different} sesiones distintas.");
    Ok(ExitCode::from(u8::from(different > 0)))
}
