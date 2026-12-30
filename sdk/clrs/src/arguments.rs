//! Lo que se escribe después de `clrs`.

use std::ffi::OsString;
use std::path::PathBuf;

use clrs::debugger::Link;

/// Lo que se pide.
#[derive(Debug, PartialEq, Eq)]
pub enum Request {
    Version,
    Help,
    Notices,
    /// Atender a un editor.
    Serve,
    /// Depurar lo que pida un editor. Con a quién conectarse, si se ejecuta en una terminal que pidió otro `clrs dap`.
    Debug(Option<Link>),
    Do(Order),
}

/// Una orden, con su archivo.
#[derive(Debug, PartialEq, Eq)]
pub enum Order {
    Run(PathBuf),
    Test(PathBuf),
    Compile {
        path: PathBuf,
        output: Option<PathBuf>,
    },
    Export {
        path: PathBuf,
        output: Option<PathBuf>,
    },
    Listing(PathBuf),
}

/// Lee una petición, o dice qué está mal en ella.
pub fn read_arguments(arguments: impl IntoIterator<Item = OsString>) -> Result<Request, String> {
    let mut words = Vec::new();
    let mut output = None;
    let mut link = None;
    let mut only_files = false;
    let mut arguments = arguments.into_iter();

    while let Some(word) = arguments.next() {
        let text = word.to_str().unwrap_or_default();

        // Después de `--` todo son archivos, aunque empiecen por un guion.
        if only_files || !text.starts_with('-') || text == "-" {
            words.push(word);
            continue;
        }
        match text {
            "--" => only_files = true,
            "--version" | "-V" => return alone(Request::Version, &words, arguments),
            "--ayuda" | "--help" | "-h" => return Ok(Request::Help),
            "--licencias" => return alone(Request::Notices, &words, arguments),
            "--salida" | "-o" => {
                let path = arguments
                    .next()
                    .ok_or_else(|| format!("Falta la ruta después de «{text}»."))?;

                if output.replace(PathBuf::from(path)).is_some() {
                    return Err("La opción «--salida» está repetida.".to_owned());
                }
            }
            "--conectar" => {
                link = arguments
                    .next()
                    .and_then(|link| link.to_str()?.parse().ok());
                if link.is_none() {
                    return Err("La opción «--conectar» sólo la usa un editor.".to_owned());
                }
            }
            _ => return Err(format!("No existe la opción «{text}».")),
        }
    }

    let mut words = words.into_iter();
    let first = words.next().ok_or("Falta indicar un archivo.")?;
    let name = first.to_str().unwrap_or_default();

    if link.is_some() && name != "dap" {
        return Err("La opción «--conectar» sólo la usa un editor.".to_owned());
    }

    let order = match name {
        "ejecutar" | "probar" | "compilar" | "exportar" | "bytecode" => name.to_owned(),
        "ayuda" => return Ok(Request::Help),
        "lsp" => return alone(Request::Serve, &[], words),
        "dap" => return alone(Request::Debug(link), &[], words),
        _ => String::new(),
    };
    let path = if order.is_empty() {
        first
    } else {
        words
            .next()
            .ok_or_else(|| format!("Falta el archivo que se quiere {}.", verb(&order)))?
    };

    if let Some(extra) = words.next() {
        return Err(if order.is_empty() {
            format!("No existe la orden «{}».", path.display())
        } else {
            format!("Sobra «{}»: sólo se admite un archivo.", extra.display())
        });
    }

    let path = PathBuf::from(path);
    let creates = matches!(order.as_str(), "compilar" | "exportar");

    if output.is_some() && !creates {
        return Err("La opción «--salida» sólo sirve para compilar y exportar.".to_owned());
    }
    Ok(Request::Do(match order.as_str() {
        "probar" => Order::Test(path),
        "compilar" => Order::Compile { path, output },
        "exportar" => Order::Export { path, output },
        "bytecode" => Order::Listing(path),
        _ => Order::Run(path),
    }))
}

/// Lo que se le hace al archivo de una orden.
fn verb(order: &str) -> &str {
    if order == "bytecode" { "ver" } else { order }
}

/// Lo que no admite nada más.
fn alone(
    request: Request,
    words: &[OsString],
    mut rest: impl Iterator<Item = OsString>,
) -> Result<Request, String> {
    match words.first().cloned().or_else(|| rest.next()) {
        Some(extra) => Err(format!("Sobra «{}».", extra.display())),
        None => Ok(request),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str) -> Result<Request, String> {
        read_arguments(line.split_whitespace().map(OsString::from))
    }

    #[test]
    fn a_file_alone_is_run() {
        let run = Ok(Request::Do(Order::Run("a.clrs".into())));

        for line in [
            "a.clrs",
            "ejecutar a.clrs",
            "-- a.clrs",
            "ejecutar -- a.clrs",
        ] {
            assert_eq!(read(line), run, "{line}");
        }
        assert_eq!(read("-- -a"), Ok(Request::Do(Order::Run("-a".into()))));
        // Un archivo que se llama como una orden.
        assert_eq!(
            read("./probar"),
            Ok(Request::Do(Order::Run("./probar".into())))
        );
    }

    #[test]
    fn each_order_has_its_file() {
        assert_eq!(
            read("probar a.prueba.clrs"),
            Ok(Request::Do(Order::Test("a.prueba.clrs".into())))
        );
        assert_eq!(
            read("bytecode a.clrs"),
            Ok(Request::Do(Order::Listing("a.clrs".into())))
        );
        for line in [
            "exportar a.clrs --salida b",
            "exportar -o b a.clrs",
            "-o b exportar a.clrs",
        ] {
            assert_eq!(
                read(line),
                Ok(Request::Do(Order::Export {
                    path: "a.clrs".into(),
                    output: Some("b".into())
                })),
                "{line}"
            );
        }
        assert_eq!(
            read("compilar a.clrs"),
            Ok(Request::Do(Order::Compile {
                path: "a.clrs".into(),
                output: None
            }))
        );
    }

    #[test]
    fn what_is_not_an_order_is_explained() {
        for (line, problem) in [
            ("", "Falta indicar un archivo."),
            ("exportar", "Falta el archivo que se quiere exportar."),
            ("bytecode", "Falta el archivo que se quiere ver."),
            ("ejecuta a.clrs", "No existe la orden «ejecuta»."),
            (
                "ejecutar a.clrs b.clrs",
                "Sobra «b.clrs»: sólo se admite un archivo.",
            ),
            ("--otra", "No existe la opción «--otra»."),
            ("a.clrs --salida", "Falta la ruta después de «--salida»."),
            (
                "a.clrs -o b",
                "La opción «--salida» sólo sirve para compilar y exportar.",
            ),
            (
                "compilar a.clrs -o b -o c",
                "La opción «--salida» está repetida.",
            ),
            ("--version sobra", "Sobra «sobra»."),
            ("sobra --licencias", "Sobra «sobra»."),
        ] {
            assert_eq!(read(line), Err(problem.to_owned()), "{line}");
        }
    }

    #[test]
    fn an_editor_needs_no_file() {
        assert_eq!(read("lsp"), Ok(Request::Serve));
        assert_eq!(read("dap"), Ok(Request::Debug(None)));
        assert_eq!(
            read("dap --conectar 40000:abc"),
            Ok(Request::Debug("40000:abc".parse().ok()))
        );
        for line in ["dap --conectar", "dap --conectar abc", "a --conectar 1:a"] {
            assert_eq!(
                read(line),
                Err("La opción «--conectar» sólo la usa un editor.".to_owned()),
                "{line}"
            );
        }
        assert_eq!(read("lsp a.clrs"), Err("Sobra «a.clrs».".to_owned()));
    }

    #[test]
    fn help_is_always_given() {
        for line in ["--ayuda", "-h", "--help", "ayuda", "exportar --ayuda"] {
            assert_eq!(read(line), Ok(Request::Help), "{line}");
        }
    }
}
