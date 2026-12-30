//! Los errores de un programa que no se puede ejecutar.

use clrsc::{Code, Error, FileId, Location, Program, Related};

use crate::style::{Status, Style};

/// Los de los archivos que incluye un programa.
const INCLUDING: &str = "Error de inclusión";

/// De qué parte del análisis es un error.
const fn title_of(code: Code) -> &'static str {
    match code {
        Code::Lexical => "Error léxico",
        Code::Indentation => "Error de indentación",
        Code::Syntax => "Error de sintaxis",
        Code::RepeatedFile
        | Code::FileNotFound
        | Code::UnreadableFile
        | Code::IncludeCycle
        | Code::IncludedFile => INCLUDING,
        _ => "Error semántico",
    }
}

/// Para qué se quería el programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Purpose {
    /// Para ejecutarlo. Se enseña como en la 3.0.0, con un encabezado y su estado al final.
    Run,
    /// Para crear algo con él.
    Build,
}

/// Enseña en la terminal un problema que no es del código: del archivo o de la orden.
pub fn show_problem(purpose: Purpose, file: &str, problem: &str) {
    eprintln!(
        "{}",
        describe_problem(Style::errors(), purpose, file, problem)
    );
}

/// Un problema que no es del código, para leerlo.
pub fn describe_problem(style: Style, purpose: Purpose, file: &str, problem: &str) -> String {
    match purpose {
        Purpose::Run => arrange(
            style,
            purpose,
            file,
            "Error de aplicación",
            &[format!("  {}", problem.replace('\n', "\n  "))],
        ),
        Purpose::Build => style.error(problem),
    }
}

/// Enseña en la terminal los errores de un programa.
pub fn show_errors(purpose: Purpose, file: &str, errors: Vec<Error>, names: Option<&Program>) {
    eprintln!(
        "{}",
        describe_errors(Style::errors(), purpose, file, errors, names)
    );
}

/// Los errores de un programa, para leerlos. Si hay varios, los reúne en uno que dice cuántos son.
pub fn describe_errors(
    style: Style,
    purpose: Purpose,
    file: &str,
    mut errors: Vec<Error>,
    names: Option<&Program>,
) -> String {
    let Some(first) = errors.first() else {
        return String::new();
    };

    if errors.len() > 1 {
        let title = title_of(first.code);
        let kind = if title == INCLUDING {
            "errores al incluir archivos"
        } else {
            "errores semánticos"
        };
        let (code, location) = (first.code, first.location);
        let details: Vec<_> = errors.drain(..).flat_map(|error| error.details).collect();

        errors.push(Error {
            code,
            message: format!("Se encontraron {} {kind}.", details.len()),
            location,
            details,
        });
    }
    describe_error(style, purpose, file, &errors[0], names)
}

/// Un error, con sus lugares.
fn describe_error(
    style: Style,
    purpose: Purpose,
    file: &str,
    error: &Error,
    names: Option<&Program>,
) -> String {
    let place = |location: Location| describe_place(location, names);
    let related = |list: &[Related], indent: &str| -> Vec<String> {
        list.iter()
            .map(|related| {
                style.soft(&match related.location {
                    Some(location) => {
                        format!("{indent}↳ {}: {}", place(location), related.message)
                    }
                    None => format!("{indent}↳ {}", related.message),
                })
            })
            .collect()
    };
    let mut lines: Vec<_> = error
        .message
        .split('\n')
        .map(|line| format!("  {line}"))
        .collect();
    // Con un solo problema, el mensaje ya es el suyo.
    let is_repeated = error
        .details
        .first()
        .is_some_and(|detail| detail.message == error.message);

    if let Some(location) = error.location {
        lines.push(style.soft(&format!("  {}", place(location))));
    }
    if is_repeated {
        lines.extend(related(&error.details[0].related, "    "));
    }
    for detail in error.details.iter().skip(usize::from(is_repeated)) {
        lines.push(String::new());
        lines.push(format!("  • {}", detail.message.replace('\n', "\n    ")));
        lines.push(style.soft(&format!("    {}", place(detail.location))));
        lines.extend(related(&detail.related, "      "));
    }
    arrange(style, purpose, file, title_of(error.code), &lines)
}

fn arrange(style: Style, purpose: Purpose, file: &str, title: &str, lines: &[String]) -> String {
    let body = lines.join("\n");

    match purpose {
        Purpose::Run => format!(
            "{}\n\n{}\n\n{body}\n\n{}\n{}",
            style.header("CLRS Runtime", file),
            style.error(title),
            style.separator(),
            style.status(Status::NotRun)
        ),
        Purpose::Build => format!("{}\n\n{body}", style.error(&format!("{title} en {file}"))),
    }
}

/// El archivo sólo se nombra si no es el que se pidió.
fn describe_place(location: Location, names: Option<&Program>) -> String {
    let position = format!(
        "ínea {}, columna {}",
        location.start_line, location.start_column
    );

    match names {
        Some(names) if location.file != FileId::MAIN => {
            format!("Archivo {}, l{position}", names.name(location.file))
        }
        _ => format!("L{position}"),
    }
}
