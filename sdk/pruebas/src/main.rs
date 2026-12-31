//! Compara el SDK con los casos guardados de la 3.0.0, o evalúa los programas que recibe.
//!
//! - `pruebas` compara todos los casos y muestra cuántos coinciden.
//! - `pruebas evaluar` lee un caso por línea y escribe, en otra línea, lo que da el SDK con él. Lo
//!   usan las pruebas de la extensión.
//! - `pruebas medir` lee en cada línea una llamada y escribe, en otra, cuántos pasos da y cuánto trabajan las bibliotecas.
//!   Lo usan las pruebas del analizador de complejidad.
//! - `pruebas pasos archivo` muestra en qué se compila un programa para seguirlo paso a paso. Sin los pasos lo hace
//!   `clrs bytecode`.
//! - `pruebas ventanas archivo guion carpeta` usa las ventanas de un programa siguiendo un guion, sin abrirlas, y guarda
//!   imágenes de ellas.

use std::io::{self, BufRead, Write};
use std::process::ExitCode;

use pruebas::{Case, check_all, follow_script, measure, show_steps};

fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args().skip(1).collect();
    let arguments: Vec<_> = arguments.iter().map(String::as_str).collect();
    let result = match arguments[..] {
        [] => compare_saved_cases(),
        ["evaluar"] => clrsc::with_deep_stack(|| {
            answer_input(|line| Ok(Case::read(line)?.evaluate().to_json()))
        }),
        ["medir"] => clrsc::with_deep_stack(|| answer_input(measure)),
        ["pasos", path] => clrsc::with_deep_stack(|| show_steps(path)),
        ["ventanas", path, script, folder] => {
            clrsc::with_deep_stack(|| follow_script(path, script, folder))
        }
        _ => Err(
            "Uso: pruebas [evaluar | medir | pasos archivo | ventanas archivo guion carpeta]"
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

/// Contesta con una línea a cada una de la entrada.
fn answer_input(answer: impl Fn(&str) -> Result<String, String>) -> Result<ExitCode, String> {
    let mut output = io::stdout().lock();

    for line in io::stdin().lock().lines() {
        let line = line.map_err(|error| format!("no se puede leer la entrada: {error}"))?;

        writeln!(output, "{}", answer(&line)?)
            .map_err(|error| format!("no se puede escribir la salida: {error}"))?;
    }

    Ok(ExitCode::SUCCESS)
}
