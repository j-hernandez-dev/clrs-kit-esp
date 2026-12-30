//! El comando `clrs`, ejecutado como lo haría una terminal.

mod support;

use support::{Folder, clrs, run, text};

#[test]
fn version_names_the_command_and_the_bytecode() {
    let output = run(&mut clrs(&["--version"]), "");
    let expected = format!(
        "clrs {} (bytecode {})\n",
        env!("CARGO_PKG_VERSION"),
        bytecode::FORMAT_VERSION
    );

    assert!(output.status.success());
    assert_eq!(text(&output.stdout), expected);
    assert!(output.stderr.is_empty());
}

#[test]
fn an_unknown_order_explains_how_to_use_it() {
    for arguments in [&[][..], &["--otra"], &["--version", "sobra"], &["exportar"]] {
        let output = run(&mut clrs(arguments), "");

        assert_eq!(output.status.code(), Some(2), "{arguments:?}");
        assert!(output.stdout.is_empty(), "{arguments:?}");
        assert!(
            text(&output.stderr).contains("Uso: clrs <archivo>"),
            "{arguments:?}"
        );
    }
}

#[test]
fn help_lists_every_order() {
    let output = run(&mut clrs(&["--ayuda"]), "");
    let help = text(&output.stdout);

    assert!(output.status.success());
    for order in ["ejecutar", "probar", "compilar", "exportar", "bytecode"] {
        assert!(help.contains(&format!("\n  {order} ")), "falta {order}");
    }
}

/// Un caso guardado de la 3.0.0.
#[derive(Default)]
struct Case {
    name: String,
    files: Vec<(String, String)>,
    input: String,
    status: i32,
    output: String,
    error: String,
}

fn saved_cases() -> Vec<Case> {
    let document = include_str!("terminal.txt").replace("\r\n", "\n");
    let document = document.strip_suffix('\n').unwrap_or(&document);
    let mut cases = Vec::new();

    for part in document.split("\n#### ").skip(1) {
        let mut sections = part.split("\n## ");
        let mut case = Case {
            name: sections.next().unwrap_or_default().to_owned(),
            ..Case::default()
        };

        for section in sections {
            // Al separarlas, cada una perdió su último salto.
            let (heading, content) = match section.split_once('\n') {
                Some((heading, content)) => (heading, format!("{content}\n")),
                None => (section, String::new()),
            };

            match heading.split_once(' ') {
                Some(("archivo", path)) => case.files.push((path.to_owned(), content)),
                Some(("salida", status)) => {
                    case.status = status.parse().expect("es un número");
                    case.output = content;
                }
                _ if heading == "entrada" => case.input = content,
                _ => case.error = content,
            }
        }
        cases.push(case);
    }
    cases
}

/// El tiempo nunca es el mismo.
fn without_time(text: &str) -> String {
    text.lines()
        .map(|line| match line.split_once("Tiempo: ") {
            Some((before, _)) => format!("{before}Tiempo: N ms\n"),
            None => format!("{line}\n"),
        })
        .collect()
}

#[test]
fn the_terminal_shows_the_same_as_before() {
    let cases = saved_cases();

    assert!(cases.len() > 20);
    for case in cases {
        let folder = Folder::new();

        for (path, content) in &case.files {
            folder.write(path, content);
        }

        let mut command = clrs(&[&case.files[0].0]);
        let output = run(command.current_dir(folder.path()), &case.input);
        let name = &case.name;

        assert_eq!(without_time(&text(&output.stdout)), case.output, "{name}");
        assert_eq!(text(&output.stderr), case.error, "{name}");
        assert_eq!(output.status.code(), Some(case.status), "{name}");
    }
}

#[test]
fn a_compiled_program_does_the_same() {
    let folder = Folder::new();

    folder.write(
        "programa.clrs",
        "incluir \"./lib/útil.clrs\"\nx = 0\nleer x\nescribir Doble(x)\n",
    );
    folder.write("lib/útil.clrs", "Doble(n)\n    retornar n * 2\n");

    let output = run(
        clrs(&["compilar", "programa.clrs"]).current_dir(folder.path()),
        "",
    );

    assert!(output.status.success(), "{}", text(&output.stderr));
    assert!(
        text(&output.stdout).starts_with("✓ Se creó programa.clrsb ("),
        "{}",
        text(&output.stdout)
    );

    let compiled = folder.read("programa.clrsb");
    let own_path = folder.path().to_string_lossy().into_owned();

    // No dice en qué carpeta estaba el código.
    assert!(!text(&compiled).contains(&own_path));

    // Ya no necesita el código.
    folder.remove("programa.clrs");
    folder.remove("lib/útil.clrs");

    let output = run(
        clrs(&["ejecutar", "programa.clrsb"]).current_dir(folder.path()),
        "21\n",
    );

    assert!(output.status.success());
    assert!(text(&output.stdout).contains("\n> 42\n"));

    // Uno dañado o de otra versión se explica.
    let mut damaged = compiled.clone();

    damaged.truncate(compiled.len() / 2);
    folder.write_bytes("cortado.clrsb", &damaged);
    damaged.clone_from(&compiled);
    damaged[5] = 0xFF;
    folder.write_bytes("viejo.clrsb", &damaged);
    for (name, reason) in [
        ("cortado", "está dañado"),
        ("viejo", "otra versión de CLRS"),
    ] {
        let output = run(
            clrs(&[&format!("{name}.clrsb")]).current_dir(folder.path()),
            "",
        );

        assert_eq!(output.status.code(), Some(1));
        assert!(text(&output.stderr).contains(reason), "{name}");
    }
}

#[test]
fn bytecode_is_shown_as_text() {
    let folder = Folder::new();

    folder.write("a.clrs", "escribir 1 + 2\n");

    let output = run(clrs(&["bytecode", "a.clrs"]).current_dir(folder.path()), "");

    assert!(output.status.success());
    assert!(text(&output.stdout).starts_with("<programa>  (0 parámetros)\n"));
}

#[test]
fn nothing_is_created_with_errors() {
    let folder = Folder::new();
    let program = "escribir 1\n";

    folder.write("bien.clrs", program);
    folder.write("mal.clrs", "escribir nada\n");
    folder.write("a.prueba.clrs", program);
    folder.write("otro.clrs", "escribir 2\n");
    for (arguments, reason) in [
        (
            &["compilar", "mal.clrs"][..],
            "✕ Error semántico en mal.clrs\n\n  El identificador «nada» no está definido.",
        ),
        (
            &["exportar", "a.prueba.clrs"],
            "es un archivo de pruebas, y no se exporta",
        ),
        (&["compilar", "no.clrs"], "No existe un archivo en la ruta"),
        (
            &["compilar", "bien.clrs", "-o", "no/hay.clrsb"],
            "la carpeta no existe",
        ),
        // Un descuido con el nombre no se lleva otro programa.
        (
            &["compilar", "bien.clrs", "-o", "bien.clrs"],
            "es el nombre de un programa",
        ),
        (
            &["compilar", "bien.clrs", "-o", "otro.clrs"],
            "es el nombre de un programa",
        ),
        (
            &["probar", "bien.clrs"],
            "su nombre tiene que terminar en «.prueba.clrs»",
        ),
    ] {
        let output = run(clrs(arguments).current_dir(folder.path()), "");

        assert_eq!(output.status.code(), Some(1), "{arguments:?}");
        assert!(output.stdout.is_empty(), "{arguments:?}");
        assert!(
            text(&output.stderr).contains(reason),
            "{arguments:?}: {}",
            text(&output.stderr)
        );
    }
    assert_eq!(
        folder.names(),
        ["a.prueba.clrs", "bien.clrs", "mal.clrs", "otro.clrs"]
    );
    assert_eq!(text(&folder.read("bien.clrs")), program);
}

#[cfg(unix)]
#[test]
fn an_interruption_is_told() {
    use std::io::{BufRead, BufReader, Read};
    use std::process::{Command, Stdio};

    let folder = Folder::new();

    folder.write(
        "ciclo.clrs",
        "escribir \"empieza\"\nmientras VERDAD\n    x = 1\n",
    );
    folder.write("espera.clrs", "escribir \"empieza\"\nx = 0\nleer x\n");
    folder.write(
        "a.prueba.clrs",
        "incluir \"clrs.lib.tst\"\nProbarUno()\n    AfirmarIgual(1, 1)\nProbarDos()\n    mientras VERDAD\n        x = 1\n",
    );
    for (name, first, last) in [
        ("ciclo.clrs", "empieza", "■ Estado: Cancelado"),
        ("espera.clrs", "empieza", "■ Estado: Cancelado"),
        ("a.prueba.clrs", "✓ Uno", "■ Cancelado: 1 pasó"),
    ] {
        let mut child = clrs(&[name])
            .current_dir(folder.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("se puede ejecutar");
        let mut output = BufReader::new(child.stdout.take().expect("tiene salida"));
        let mut line = String::new();

        // Se interrumpe cuando ya se ve que empezó.
        while line.trim_end() != first {
            line.clear();
            assert!(
                output.read_line(&mut line).expect("se puede leer") > 0,
                "{name}"
            );
        }
        Command::new("kill")
            .args(["-INT", &child.id().to_string()])
            .status()
            .expect("se puede avisar");

        let mut rest = String::new();

        output.read_to_string(&mut rest).expect("se puede leer");
        assert!(rest.contains(last), "{name}: {rest}");
        assert_eq!(child.wait().expect("termina").code(), Some(1), "{name}");
    }
}
