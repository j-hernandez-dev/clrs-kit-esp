//! `clrs dap`, con un editor de mentira al otro lado: los ensayos del depurador de la 3.0.0.
//!
//! Los de programas con ventanas están en `pruebas/tests/debugging_windows.rs`, porque aquí se abrirían de verdad.

mod support;

use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use clrs::json::{Object, Value, parse, quote};
use support::{Folder, Server};

/// Lo que se espera para dar por hecho que no ocurre algo.
const QUIET: Duration = Duration::from_millis(250);

/// Lo que hay en una ruta de un mensaje, como `body.stackFrames.0.name`.
fn at<'a>(value: &'a Value<'a>, path: &str) -> &'a Value<'a> {
    path.split('.').fold(value, |value, name| {
        name.parse::<usize>()
            .map_or_else(|_| value.get(name), |index| value.items().get(index))
            .unwrap_or_else(|| panic!("no hay «{path}» en {}", value.raw))
    })
}

fn text_at(message: &str, path: &str) -> String {
    let message = parse(message).unwrap();
    let value = at(&message, path);

    value.as_text().unwrap_or(value.raw).to_owned()
}

fn is_event(message: &Value<'_>, name: &str) -> bool {
    message.get("event").and_then(Value::as_text) == Some(name)
}

/// Un punto de interrupción, como lo escribe la persona.
#[derive(Default, Clone, Copy)]
struct Point<'a> {
    line: u32,
    condition: &'a str,
    hits: &'a str,
    message: &'a str,
}

fn line(line: u32) -> Point<'static> {
    Point {
        line,
        ..Point::default()
    }
}

/// Dónde se detuvo un programa.
#[derive(Debug)]
struct Stopped {
    reason: String,
    /// El aviso entero.
    event: String,
    /// `Función archivo:línea`, de la última llamada a la primera.
    stack: Vec<String>,
}

struct Editor {
    server: Server,
    folder: Folder,
    last: u32,
    /// Lo que se ejecuta en la terminal que abrió.
    terminal: Option<Child>,
}

impl Editor {
    /// Se presenta. Con `has_terminal`, sabe abrir una.
    fn open(files: &[(&str, &str)], has_terminal: bool) -> Self {
        let folder = Folder::new();

        for (name, text) in files {
            folder.write(name, text);
        }

        let mut editor = Self {
            server: Server::open(&["dap"]),
            folder,
            last: 0,
            terminal: None,
        };
        let abilities =
            format!(r#"{{"adapterID":"clrs","supportsRunInTerminalRequest":{has_terminal}}}"#);
        let answer = editor.ask("initialize", &abilities);

        for ability in [
            "supportsConfigurationDoneRequest",
            "supportsTerminateRequest",
            "supportTerminateDebuggee",
            "supportsConditionalBreakpoints",
            "supportsHitConditionalBreakpoints",
            "supportsLogPoints",
        ] {
            assert_eq!(text_at(&answer, &format!("body.{ability}")), "true");
        }
        editor
    }

    /// Empieza a depurar el primer archivo, con esos puntos en cada uno. Da lo que se contestó de los puntos.
    fn launch(
        files: &[(&str, &str)],
        options: &str,
        points: &[(&str, &[Point<'_>])],
        has_terminal: bool,
    ) -> (Self, Vec<String>) {
        let mut editor = Self::open(files, has_terminal);

        editor.order_launch(files[0].0, options);
        if has_terminal {
            editor.open_terminal();
        }
        editor.wait_event("initialized");

        let answers = points
            .iter()
            .map(|(name, points)| editor.set_points(name, points))
            .collect();

        editor.expect("configurationDone", "{}");
        (editor, answers)
    }

    /// Depura un solo archivo sin terminal, y no se detiene al empezar.
    fn debug(source: &str, points: &[Point<'_>]) -> Self {
        Self::launch(
            &[("a.clrs", source)],
            r#""stopOnEntry":false"#,
            &[("a.clrs", points)],
            false,
        )
        .0
    }

    fn path(&self, name: &str) -> String {
        self.folder
            .path()
            .join(name)
            .to_str()
            .expect("se puede escribir")
            .to_owned()
    }

    fn send(&mut self, command: &str, arguments: &str) -> u32 {
        self.last += 1;
        self.server.send(
            &Object::new()
                .field("seq", self.last.to_string())
                .text("type", "request")
                .text("command", command)
                .field("arguments", arguments)
                .end(),
        );
        self.last
    }

    fn answer(&mut self, number: u32) -> String {
        self.server
            .wait(|message| message.get("request_seq").and_then(Value::as_index) == Some(number))
    }

    /// Pide algo, y espera la respuesta.
    fn ask(&mut self, command: &str, arguments: &str) -> String {
        let number = self.send(command, arguments);

        self.answer(number)
    }

    /// Lo mismo, si tiene que salir bien.
    fn expect(&mut self, command: &str, arguments: &str) -> String {
        let answer = self.ask(command, arguments);

        assert_eq!(text_at(&answer, "success"), "true", "{answer}");
        answer
    }

    fn order_launch(&mut self, name: &str, options: &str) -> u32 {
        let program = quote(&self.path(name));
        let separator = if options.is_empty() { "" } else { "," };

        self.send(
            "launch",
            &format!(r#"{{"program":{program}{separator}{options}}}"#),
        )
    }

    /// Abre la terminal que pide el servidor, y ejecuta en ella lo que dice.
    fn open_terminal(&mut self) {
        let request = self.server.wait(|message| {
            message.get("command").and_then(Value::as_text) == Some("runInTerminal")
                && message.get("type").and_then(Value::as_text) == Some("request")
        });
        let message = parse(&request).unwrap();
        let arguments: Vec<_> = at(&message, "arguments.args")
            .items()
            .iter()
            .map(|argument| argument.as_text().unwrap().to_owned())
            .collect();
        let child = Command::new(&arguments[0])
            .args(&arguments[1..])
            .current_dir(text_at(&request, "arguments.cwd"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("se puede ejecutar");

        self.terminal = Some(child);
        self.server.send(&format!(
            r#"{{"seq":1000,"type":"response","request_seq":{},"success":true,"command":"runInTerminal","body":{{}}}}"#,
            text_at(&request, "seq")
        ));
    }

    /// Lo que se ve en la terminal cuando termina: lo normal, los errores y su código de salida.
    fn close_terminal(&mut self) -> (String, String, Option<i32>) {
        let output = self
            .terminal
            .take()
            .expect("abrió una terminal")
            .wait_with_output()
            .unwrap();

        (
            support::text(&output.stdout),
            support::text(&output.stderr),
            output.status.code(),
        )
    }

    fn wait_event(&mut self, name: &str) -> String {
        self.server.wait(|message| is_event(message, name))
    }

    /// Comprueba que no se detiene.
    fn keeps_going(&mut self) {
        let stopped = self
            .server
            .wait_for(QUIET, |message| is_event(message, "stopped"));

        assert_eq!(stopped, None);
    }

    /// Pone los puntos de un archivo. Da la respuesta.
    fn set_points(&mut self, name: &str, points: &[Point<'_>]) -> String {
        let points = points.iter().map(|point| {
            let optional = |text: &str| (!text.is_empty()).then(|| quote(text));

            Object::new()
                .field("line", point.line.to_string())
                .optional("condition", optional(point.condition))
                .optional("hitCondition", optional(point.hits))
                .optional("logMessage", optional(point.message))
                .end()
        });
        let source = Object::new().text("path", &self.path(name)).end();
        let arguments = Object::new()
            .field("source", source)
            .list("breakpoints", points)
            .end();

        self.expect("setBreakpoints", &arguments)
    }

    /// Espera a que el programa se detenga, y mira dónde.
    fn stop(&mut self) -> Stopped {
        let event = self.wait_event("stopped");
        let stack = self.expect("stackTrace", r#"{"threadId":1}"#);
        let stack = parse(&stack).unwrap();

        Stopped {
            reason: text_at(&event, "body.reason"),
            stack: at(&stack, "body.stackFrames")
                .items()
                .iter()
                .map(|frame| {
                    format!(
                        "{} {}:{}",
                        at(frame, "name").as_text().unwrap(),
                        at(frame, "source.name").as_text().unwrap(),
                        at(frame, "line").raw
                    )
                })
                .collect(),
            event,
        }
    }

    /// Avanza, y espera a que se detenga. Da la primera línea de la pila.
    fn advance(&mut self, order: &str) -> String {
        self.expect(order, r#"{"threadId":1}"#);
        self.stop().stack.remove(0)
    }

    /// Los apartados de una llamada: su nombre y su grupo.
    fn scopes(&mut self, frame: usize) -> Vec<(String, String)> {
        let answer = self.expect("scopes", &format!(r#"{{"frameId":{}}}"#, frame + 1));
        let answer = parse(&answer).unwrap();

        at(&answer, "body.scopes")
            .items()
            .iter()
            .map(|scope| {
                (
                    at(scope, "name").as_text().unwrap().to_owned(),
                    at(scope, "variablesReference").raw.to_owned(),
                )
            })
            .collect()
    }

    /// Las variables de un grupo, en JSON.
    fn group(&mut self, reference: &str, part: &str) -> Vec<String> {
        let answer = self.expect(
            "variables",
            &format!(r#"{{"variablesReference":{reference}{part}}}"#),
        );
        let answer = parse(&answer).unwrap();

        at(&answer, "body.variables")
            .items()
            .iter()
            .map(|variable| variable.raw.to_owned())
            .collect()
    }

    /// Un apartado de una llamada, como `nombre = valor`.
    fn variables(&mut self, frame: usize, scope: &str) -> Vec<String> {
        let reference = self
            .scopes(frame)
            .into_iter()
            .find(|(name, _)| name == scope)
            .unwrap_or_else(|| panic!("no hay «{scope}»"))
            .1;

        self.group(&reference, "")
            .iter()
            .map(|variable| {
                format!(
                    "{} = {}",
                    text_at(variable, "name"),
                    text_at(variable, "value")
                )
            })
            .collect()
    }

    /// Una variable por su ruta: `matriz.0.1`.
    fn find(&mut self, frame: usize, scope: &str, path: &str) -> String {
        let mut reference = self
            .scopes(frame)
            .into_iter()
            .find(|(name, _)| name == scope)
            .unwrap()
            .1;
        let mut found = String::new();

        for name in path.split('.') {
            found = self
                .group(&reference, "")
                .into_iter()
                .find(|variable| text_at(variable, "name") == name)
                .unwrap_or_else(|| panic!("no hay «{path}»"));
            reference = text_at(&found, "variablesReference");
        }
        found
    }

    /// Espera a que el programa termine. Da lo que salió en la consola de depuración, con su clase.
    fn finish(&mut self) -> Vec<(String, String)> {
        self.wait_event("terminated");

        let mut output = Vec::new();

        while let Some(event) = self
            .server
            .wait_for(Duration::ZERO, |message| is_event(message, "output"))
        {
            output.push((
                text_at(&event, "body.category"),
                text_at(&event, "body.output"),
            ));
        }
        self.expect("disconnect", "{}");
        assert_eq!(self.server.exit_code(), Some(0));
        output
    }

    /// Sigue hasta el final. Da lo que escribió el programa.
    fn run_to_the_end(&mut self) -> String {
        self.expect("continue", r#"{"threadId":1}"#);
        written(&self.finish())
    }

    /// Pide que termine, y comprueba que lo hace.
    fn terminate(&mut self) {
        self.expect("terminate", "{}");

        let said = self.finish();

        assert!(says(&said, "La ejecución CLRS fue detenida."), "{said:?}");
    }
}

fn written(output: &[(String, String)]) -> String {
    output
        .iter()
        .filter(|(category, _)| category == "stdout")
        .map(|(_, text)| text.as_str())
        .collect()
}

fn says(output: &[(String, String)], text: &str) -> bool {
    output.iter().any(|(_, said)| said.contains(text))
}

const TWICE: &str = "Principal()\n    dato = 1\n    dato = 2\n    escribir dato\n";

#[test]
fn a_program_runs_in_the_terminal_of_the_editor() {
    let (mut editor, _) = Editor::launch(
        &[("a.clrs", TWICE)],
        r#""stopOnEntry":false"#,
        &[("a.clrs", &[line(3)])],
        true,
    );
    let stopped = editor.stop();

    assert_eq!(stopped.reason, "breakpoint");
    assert_eq!(
        stopped.stack,
        ["Principal a.clrs:3", "Programa CLRS a.clrs:1"]
    );
    assert_eq!(text_at(&stopped.event, "body.hitBreakpointIds"), "[1]");
    assert_eq!(
        text_at(&stopped.event, "body.description"),
        "Detenido en un punto de interrupción."
    );
    assert_eq!(editor.variables(0, "Variables locales"), ["dato = 1"]);

    assert_eq!(editor.advance("next"), "Principal a.clrs:4");
    assert_eq!(editor.variables(0, "Variables locales"), ["dato = 2"]);
    editor.expect("continue", r#"{"threadId":1}"#);

    // Lo que escribe se ve en la terminal, y no en la consola de depuración.
    let (output, error, code) = editor.close_terminal();

    assert!(output.contains("CLRS Runtime") && output.contains("\n2\n"));
    assert!(output.contains("Estado: Correcto"), "{output}");
    assert_eq!((error.as_str(), code), ("", Some(0)));

    let said = editor.finish();

    assert_eq!(written(&said), "");
    assert!(says(&said, "permanecen en la terminal integrada"));
    assert!(says(&said, "terminó correctamente"));
}

#[test]
fn every_message_has_its_number() {
    let (mut editor, _) = Editor::launch(&[("a.clrs", TWICE)], "", &[], true);

    editor.stop();
    editor.expect("continue", "{}");
    editor.wait_event("terminated");

    let answer = editor.expect("disconnect", "{}");
    let mut numbers = vec![text_at(&answer, "seq").parse::<u32>().unwrap()];

    // Los que se leyeron ya no están: los demás no se repiten y son menores.
    while let Some(message) = editor.server.wait_for(Duration::ZERO, |_| true) {
        numbers.push(text_at(&message, "seq").parse().unwrap());
    }
    numbers.sort_unstable();

    let count = numbers.len();

    numbers.dedup();
    assert_eq!(numbers.len(), count);
    assert_eq!(numbers.last().unwrap().to_string(), text_at(&answer, "seq"));
}

#[test]
fn a_program_without_a_terminal_uses_the_debug_console() {
    let source = "dato = 0\nleer dato\nescribir \"Hola,\", dato\nleer dato\nescribir dato\n";
    let mut editor = Editor::debug(source, &[]);
    let is_hint = |message: &Value<'_>| {
        is_event(message, "output") && message.raw.contains("El programa espera un dato")
    };

    editor.server.wait(is_hint);
    editor.expect("evaluate", r#"{"expression":"Ana","context":"repl"}"#);
    assert!(
        text_at(
            &editor
                .server
                .wait(|message| is_event(message, "output") && message.raw.contains("Ana")),
            "body.output"
        )
        .contains("Hola, Ana\n")
    );
    editor.expect("evaluate", r#"{"expression":"dos","context":"repl"}"#);

    let said = editor.finish();

    assert_eq!(written(&said), "dos\n");
    // Sólo se explica la primera vez.
    assert!(!says(&said, "espera un dato"));

    // Lo demás no se calcula: es lo que hacía la 3.0.0.
    let mut editor = Editor::debug("x = 1\nx = 2\n", &[line(2)]);

    editor.stop();
    for context in ["repl", "watch", "hover"] {
        let answer = editor.ask(
            "evaluate",
            &format!(r#"{{"expression":"x","context":"{context}"}}"#),
        );

        assert_eq!(
            text_at(&answer, "message"),
            "La operación «evaluate» todavía no está disponible en el depurador CLRS."
        );
    }
    editor.terminate();
}

#[test]
fn a_program_reads_in_its_terminal() {
    let (mut editor, _) = Editor::launch(
        &[("a.clrs", "n = 0\nleer n\nescribir n * 2\n")],
        r#""stopOnEntry":false"#,
        &[("a.clrs", &[line(3)])],
        true,
    );
    let input = editor.terminal.as_mut().unwrap().stdin.as_mut().unwrap();

    input.write_all(b"21\n").unwrap();
    editor.stop();
    assert_eq!(editor.variables(0, "Variables globales"), ["n = 21"]);
    editor.run_to_the_end();
    assert!(editor.close_terminal().0.contains("> 42\n"));
}

#[test]
fn a_point_moves_to_the_next_statement() {
    let source = [
        "// comentario",
        "",
        "datos = [",
        "    1,",
        "    2",
        "]",
        "si datos[0] == 1",
        "    escribir 1",
        "sino",
        "    escribir 2",
        "",
        "F()",
        "    escribir 3",
        "// final",
    ]
    .join("\n");
    let points: Vec<_> = [1, 2, 5, 7, 9, 12, 14].map(line).to_vec();
    let (mut editor, answers) =
        Editor::launch(&[("a.clrs", &source)], "", &[("a.clrs", &points)], false);
    let answer = parse(&answers[0]).unwrap();
    let found: Vec<_> = at(&answer, "body.breakpoints")
        .items()
        .iter()
        .map(|point| format!("{} {}", at(point, "line").raw, at(point, "verified").raw))
        .collect();

    assert_eq!(
        found,
        [
            "3 true", "3 true", "3 true", "7 true", "10 true", "13 true", "14 false"
        ]
    );
    assert_eq!(
        at(&answer, "body.breakpoints.6.message").as_text(),
        Some("Desde esta línea no hay ninguna instrucción en la que detenerse.")
    );

    // El mismo punto conserva su número.
    let again = editor.set_points("a.clrs", &[line(7), line(8)]);

    assert_eq!(text_at(&again, "body.breakpoints.0.id"), "4");
    assert_eq!(text_at(&again, "body.breakpoints.1.id"), "8");
    editor.stop();
    editor.terminate();
}

#[test]
fn a_stop_names_each_of_its_points_once() {
    // Los tres van a la misma instrucción, y el primero y el último son el mismo.
    let mut editor = Editor::debug("\n\nx = 1\nx = 2\n", &[line(1), line(2), line(1)]);

    assert_eq!(
        text_at(&editor.stop().event, "body.hitBreakpointIds"),
        "[1,2]"
    );
    editor.terminate();
}

#[test]
fn conditions_and_counts_decide_where_to_stop() {
    let source =
        "Principal()\n    para i = 1 hasta 4\n        valor = i * 10\n        escribir valor\n";
    let mut editor = Editor::debug(
        source,
        &[Point {
            condition: "i >= 2",
            hits: "2",
            ..line(3)
        }],
    );

    assert_eq!(editor.stop().stack[0], "Principal a.clrs:3");
    // «valor» es de cada vuelta: todavía no existe.
    assert_eq!(editor.variables(0, "Variables locales"), ["i = 3"]);
    assert_eq!(editor.run_to_the_end(), "10\n20\n30\n40\n");

    let mut editor = Editor::debug(
        source,
        &[Point {
            condition: "Contiene([2, 4], i)",
            ..line(3)
        }],
    );

    editor.stop();
    assert_eq!(editor.variables(0, "Variables locales"), ["i = 2"]);
    editor.terminate();

    // En un ciclo descendente con paso: 10, 7, 4.
    let mut editor = Editor::debug(
        "Principal()\n    salto = 3\n    para i = 10 bajahasta 0 paso salto\n        escribir i\n",
        &[Point {
            hits: "3",
            ..line(4)
        }],
    );

    editor.stop();
    assert_eq!(
        editor.variables(0, "Variables locales"),
        ["salto = 3", "i = 4"]
    );
    editor.terminate();
}

#[test]
fn a_message_does_not_stop_the_program() {
    let source = "Principal()\n    A = [5]\n    A[1] = 8\n    para i = 0 hasta 1\n        valor = A[i]\n        escribir valor\n";
    let mut editor = Editor::debug(
        source,
        &[Point {
            message: "Iteración {i}: {valor}; tamaño={Longitud(A)} {{}}",
            ..line(6)
        }],
    );
    let event = editor
        .server
        .wait(|message| is_event(message, "output") && message.raw.contains("Iteración"));

    assert_eq!(
        text_at(&event, "body.output"),
        "Iteración 0: 5; tamaño=2 {}\n"
    );
    assert_eq!(text_at(&event, "body.category"), "console");
    assert_eq!(text_at(&event, "body.source.name"), "a.clrs");
    assert_eq!(text_at(&event, "body.line"), "6");

    let said = editor.finish();

    assert!(says(&said, "Iteración 1: 8; tamaño=2 {}"));
    assert_eq!(written(&said).lines().last(), Some("8"));
}

#[test]
fn a_point_can_depend_on_another() {
    let source = "Principal()\n    para i = 1 hasta 3\n        si i == 2\n            activador = i\n        objetivo = i\n        escribir objetivo\n";
    let mut editor = Editor::debug(source, &[line(4)]);

    assert_eq!(editor.stop().stack[0], "Principal a.clrs:4");
    // El editor envía el segundo cuando se alcanza el primero.
    editor.set_points("a.clrs", &[line(4), line(5)]);
    assert_eq!(editor.advance("continue"), "Principal a.clrs:5");
    assert_eq!(editor.variables(0, "Variables locales"), ["i = 2"]);
    editor.set_points("a.clrs", &[]);
    assert_eq!(editor.run_to_the_end(), "1\n2\n3\n");
}

#[test]
fn a_condition_cannot_change_the_program() {
    let included = "Longitud(x)\n    retornar 99\n";
    let source = "incluir \"./util.clrs\"\nescribir Longitud([1])\nescribir 2\n";
    let point = |condition| Point {
        condition,
        ..line(2)
    };
    let (mut editor, answers) = Editor::launch(
        &[("a.clrs", source), ("util.clrs", included)],
        "",
        &[(
            "a.clrs",
            &[
                point("Longitud([1]) == 1"),
                point("1 == 1\nescribir 2"),
                point("Ordenar(x)"),
                Point {
                    hits: "cada 3",
                    ..line(2)
                },
            ],
        )],
        false,
    );

    for (index, part) in [
        "«Longitud», porque es una función de tu programa",
        "una sola expresión",
        "«Ordenar» no está permitida",
        "conteo de impactos",
    ]
    .into_iter()
    .enumerate()
    {
        let message = text_at(&answers[0], &format!("body.breakpoints.{index}.message"));

        assert!(message.contains(part), "{message}");
    }
    editor.stop();
    editor.terminate();

    // En un archivo que no la incluye es la de la biblioteca.
    let (mut editor, answers) = Editor::launch(
        &[("a.clrs", "x = 1\n")],
        "",
        &[(
            "a.clrs",
            &[Point {
                condition: "Longitud([1]) == 1",
                ..line(1)
            }],
        )],
        false,
    );

    assert_eq!(text_at(&answers[0], "body.breakpoints.0.verified"), "true");
    editor.stop();
    editor.terminate();
}

const ENDLESS: &str = "n = 0\nmientras VERDAD\n    n = n + 1\n    si n > 10\n        n = 0\n";

#[test]
fn a_program_can_be_paused_and_ended() {
    for has_terminal in [false, true] {
        let (mut editor, _) = Editor::launch(
            &[("a.clrs", ENDLESS)],
            r#""stopOnEntry":false"#,
            &[],
            has_terminal,
        );

        editor.expect("pause", r#"{"threadId":1}"#);

        let stopped = editor.stop();

        assert_eq!(stopped.reason, "pause");
        assert_eq!(
            text_at(&stopped.event, "body.description"),
            "Ejecución pausada."
        );
        editor.expect("continue", "{}");
        editor.keeps_going();
        editor.terminate();
        if has_terminal {
            let (output, _, code) = editor.close_terminal();

            assert!(output.contains("Estado: Cancelado"), "{output}");
            assert_eq!(code, Some(0));
        }
    }
}

#[test]
fn a_program_that_waits_for_the_person_can_be_ended() {
    for has_terminal in [false, true] {
        let (mut editor, _) = Editor::launch(
            &[("a.clrs", "x = 0\nleer x\nescribir x\n")],
            r#""stopOnEntry":false"#,
            &[],
            has_terminal,
        );
        // En la terminal no se puede saber cuándo empieza a esperar.
        let keyboard = editor
            .terminal
            .as_mut()
            .and_then(|terminal| terminal.stdin.take());

        editor.keeps_going();
        editor.terminate();
        if has_terminal {
            assert!(editor.close_terminal().0.contains("Estado: Cancelado"));
        }
        drop(keyboard);
    }
}

#[test]
fn only_a_stopped_program_advances() {
    let source = (1..=6)
        .map(|number| format!("x = {number}\n"))
        .collect::<String>();
    let mut editor = Editor::debug(&source, &[line(1)]);

    editor.stop();
    // Tres pulsaciones seguidas valen por las que encuentren el programa detenido.
    let numbers: Vec<_> = (0..3).map(|_| editor.send("next", "{}")).collect();

    for number in numbers {
        assert_eq!(text_at(&editor.answer(number), "success"), "true");
    }

    let first = editor.stop().stack.remove(0);

    assert!(first.starts_with("Programa CLRS a.clrs:"), "{first}");
    editor.expect("continue", "{}");
    editor.finish();
}

#[test]
fn it_stops_at_the_start_unless_it_is_not_debugged() {
    // «Principal» se llama sola: la primera parada es ya dentro.
    let (mut editor, _) = Editor::launch(&[("a.clrs", TWICE)], "", &[], false);
    let stopped = editor.stop();

    assert_eq!(
        (stopped.reason.as_str(), stopped.stack[0].as_str()),
        ("entry", "Principal a.clrs:2")
    );
    assert_eq!(
        text_at(&stopped.event, "body.description"),
        "Detenido al entrar al programa."
    );
    editor.terminate();

    let (mut editor, answers) = Editor::launch(
        &[("a.clrs", TWICE)],
        r#""noDebug":true,"stopOnEntry":true"#,
        &[("a.clrs", &[line(3)])],
        false,
    );

    assert!(answers[0].contains("breakpoints"));

    let said = editor.finish();

    assert!(says(&said, "iniciado sin depurar"));
    assert_eq!(written(&said), "2\n");
}

#[test]
fn the_state_shows_each_call_and_what_it_can_see() {
    let mut editor = Editor::debug(
        "base = 10\nA = [5]\nCALCULA(x)\n    local = x + base\n    retornar local\nPrincipal()\n    resultado = CALCULA(A[0])\n    escribir resultado\n",
        &[line(5)],
    );

    assert_eq!(
        editor.stop().stack,
        [
            "CALCULA a.clrs:5",
            "Principal a.clrs:7",
            "Programa CLRS a.clrs:6"
        ]
    );
    assert_eq!(editor.variables(0, "Parámetros"), ["x = 5"]);
    assert_eq!(editor.variables(0, "Variables locales"), ["local = 15"]);
    assert_eq!(
        editor.variables(0, "Variables globales"),
        ["base = 10", "A = Arreglo(1)"]
    );
    // «resultado» se está calculando: todavía no existe.
    assert!(editor.variables(1, "Variables locales").is_empty());
    assert_eq!(
        editor
            .scopes(2)
            .into_iter()
            .map(|own| own.0)
            .collect::<Vec<_>>(),
        ["Variables globales"]
    );

    let array = editor.find(0, "Variables globales", "A");

    assert_eq!(text_at(&array, "type"), "arreglo");
    assert_eq!(text_at(&array, "indexedVariables"), "1");
    assert_eq!(
        text_at(&editor.find(0, "Variables globales", "A.0"), "value"),
        "5"
    );
    editor.terminate();

    // Cada llamada recursiva tiene su parámetro.
    let mut editor = Editor::debug(
        "CUENTA(n)\n    si n > 0\n        retornar CUENTA(n - 1)\n    retornar n\nPrincipal()\n    resultado = CUENTA(3)\n",
        &[line(4)],
    );

    editor.stop();

    let found: Vec<_> = (0..4)
        .flat_map(|frame| editor.variables(frame, "Parámetros"))
        .collect();

    assert_eq!(found, ["n = 0", "n = 1", "n = 2", "n = 3"]);
    editor.terminate();
}

#[test]
fn only_what_is_visible_is_shown() {
    let mut editor = Editor::debug(
        "Principal()\n    total = 1\n    si total > 0\n        extra = 2\n        escribir extra\n    escribir total\n",
        &[line(5), line(6)],
    );

    editor.stop();
    assert_eq!(
        editor.variables(0, "Variables locales"),
        ["total = 1", "extra = 2"]
    );
    editor.advance("continue");
    assert_eq!(editor.variables(0, "Variables locales"), ["total = 1"]);
    editor.run_to_the_end();

    // Lo que declara un bloque del programa no se ve desde una función.
    let mut editor = Editor::debug(
        "base = 1\nVer()\n    retornar base\nsi base > 0\n    interno = 5\n    escribir Ver() + interno\n",
        &[line(3), line(6)],
    );

    editor.stop();
    assert_eq!(
        editor.variables(0, "Variables globales"),
        ["base = 1", "interno = 5"]
    );
    editor.advance("continue");
    assert_eq!(editor.variables(0, "Variables globales"), ["base = 1"]);
    assert_eq!(editor.run_to_the_end(), "6\n");
}

#[test]
fn a_big_array_is_read_in_parts() {
    let source = "A = []\npara i = 0 hasta 249\n    A[i] = i\nB = [10, [\"x\", [A]]]\nescribir 1\n";
    let mut editor = Editor::debug(source, &[line(5)]);

    editor.stop();

    let array = editor.find(0, "Variables globales", "A");
    let reference = text_at(&array, "variablesReference");

    assert_eq!(text_at(&array, "value"), "Arreglo(250)");
    assert_eq!(text_at(&array, "indexedVariables"), "100");
    assert_eq!(text_at(&array, "namedVariables"), "1");

    let named = editor.group(&reference, r#","filter":"named""#);

    assert_eq!(named.len(), 1);
    assert_eq!(text_at(&named[0], "value"), "150 elementos más");

    let last = editor.group(&reference, r#","filter":"indexed","start":98,"count":5"#);
    let names: Vec<_> = last.iter().map(|own| text_at(own, "name")).collect();

    assert_eq!(names, ["98", "99"]);
    assert_eq!(
        text_at(&editor.find(0, "Variables globales", "B.1.1.0.7"), "value"),
        "7"
    );
    editor.terminate();
}

#[test]
fn a_pointer_is_opened_where_it_points() {
    let source = "incluir \"clrs.lib.mem\"\nNodo\n    clave: Entero32\n    siguiente: Puntero\nPrincipal()\n    n = Reservar(Nodo)\n    n.clave = 1\n    n.siguiente = n\n    A = Reservar(Entero32, 5)\n    p = A + 2\n    escribir n.clave\n    Liberar(A)\n    Liberar(n)\n";
    let mut editor = Editor::debug(source, &[line(11)]);

    editor.stop();

    let names: Vec<_> = editor.scopes(0).into_iter().map(|scope| scope.0).collect();

    assert_eq!(
        names,
        ["Variables locales", "Variables globales", "Memoria"]
    );

    // Uno que apunta a sí mismo se abre las veces que haga falta, y siempre es el mismo grupo.
    let node = editor.find(0, "Variables locales", "n");
    let itself = editor.find(0, "Variables locales", "n.siguiente.siguiente");

    assert_eq!(text_at(&node, "namedVariables"), "2");
    assert_eq!(
        text_at(&node, "variablesReference"),
        text_at(&itself, "variablesReference")
    );
    assert_eq!(
        text_at(
            &editor.find(0, "Variables locales", "n.siguiente.clave"),
            "value"
        ),
        "1"
    );
    assert_eq!(
        text_at(
            &editor.find(0, "Variables locales", "p"),
            "indexedVariables"
        ),
        "3"
    );
    editor.terminate();
}

const LIBRARY: &str = "Doble(x)\n    temporal = x * 2\n    retornar temporal\n";
const USER: &str =
    "incluir \"./lib/util.clrs\"\ndato = 3\nresultado = Doble(dato)\nescribir resultado\n";

#[test]
fn each_file_has_its_own_points() {
    let files = [("a.clrs", USER), ("lib/util.clrs", LIBRARY)];
    let quiet = r#""stopOnEntry":false"#;
    // La línea 2 existe en los dos.
    let (mut editor, answers) = Editor::launch(
        &files,
        quiet,
        &[
            ("lib/util.clrs", &[line(2)]),
            ("lib/util.clrs", &[line(2)]),
            ("ajeno.clrs", &[line(1)]),
        ],
        false,
    );

    assert_eq!(
        text_at(&answers[2], "body.breakpoints.0.message"),
        "El archivo no forma parte del programa iniciado."
    );

    let stopped = editor.stop();

    assert_eq!(
        stopped.stack,
        ["Doble util.clrs:2", "Programa CLRS a.clrs:3"]
    );
    assert_eq!(editor.run_to_the_end(), "6\n");

    // Se entra en la función incluida y se vuelve.
    let (mut editor, _) = Editor::launch(&files, quiet, &[("a.clrs", &[line(3)])], false);

    assert_eq!(editor.stop().stack, ["Programa CLRS a.clrs:3"]);
    assert_eq!(editor.advance("stepIn"), "Doble util.clrs:2");
    assert_eq!(editor.advance("stepOut"), "Programa CLRS a.clrs:4");
    editor.run_to_the_end();

    // Una condición y un mensaje, dentro del incluido.
    let user = "incluir \"./lib/util.clrs\"\npara i = 1 hasta 4\n    escribir Doble(i)\n";
    let (mut editor, _) = Editor::launch(
        &[("a.clrs", user), files[1]],
        quiet,
        &[(
            "lib/util.clrs",
            &[
                Point {
                    condition: "x >= 3",
                    ..line(2)
                },
                Point {
                    message: "x = {x}",
                    ..line(3)
                },
            ],
        )],
        false,
    );
    let event = editor
        .server
        .wait(|message| is_event(message, "output") && message.raw.contains("x = 1"));

    assert_eq!(text_at(&event, "body.source.name"), "util.clrs");
    editor.stop();
    assert_eq!(editor.variables(0, "Parámetros"), ["x = 3"]);
    editor.advance("continue");
    assert_eq!(editor.variables(0, "Parámetros"), ["x = 4"]);
    editor.run_to_the_end();
}

#[test]
fn two_sessions_do_not_disturb_each_other() {
    let mut first = Editor::debug(TWICE, &[line(3)]);
    let mut second = Editor::debug(TWICE, &[line(4)]);

    assert_eq!(first.stop().stack[0], "Principal a.clrs:3");
    assert_eq!(second.stop().stack[0], "Principal a.clrs:4");
    first.terminate();
    assert_eq!(second.run_to_the_end(), "2\n");
}

#[test]
fn a_program_with_errors_is_explained_where_it_would_run() {
    let source = "x = 1\nescribir falta\n";
    let (mut editor, answers) =
        Editor::launch(&[("a.clrs", source)], "", &[("a.clrs", &[line(40)])], false);

    // No hay nada que corregir: no llegará a ejecutarse.
    assert_eq!(text_at(&answers[0], "body.breakpoints.0.line"), "40");

    let said = editor.finish();

    assert!(says(&said, "El identificador «falta» no está definido."));
    assert!(says(&said, "La ejecución CLRS terminó con errores."));

    let (mut editor, _) = Editor::launch(&[("a.clrs", source)], "", &[], true);
    let (_, error, code) = editor.close_terminal();

    assert!(error.contains("CLRS Runtime") && error.contains("Estado: No ejecutado"));
    assert_eq!(code, Some(1));
    assert!(says(&editor.finish(), "Consulta la terminal"));

    // Un error al ejecutar, con su lugar.
    let mut editor = Editor::debug("x = [1]\ni = 0 - 1\nescribir x[i]\n", &[]);
    let event = editor
        .server
        .wait(|message| is_event(message, "output") && message.raw.contains("stderr"));

    assert!(event.contains("Error de ejecución"), "{event}");
    assert_eq!(text_at(&event, "body.line"), "3");
    editor.finish();

    // Un archivo que no existe.
    let mut editor = Editor::open(&[], false);

    editor.order_launch("nada.clrs", "");
    editor.wait_event("initialized");
    editor.expect("configurationDone", "{}");
    assert!(says(&editor.finish(), "No existe un archivo en la ruta"));
}

#[test]
fn a_terminal_can_fail() {
    // El editor no la puede abrir.
    let mut editor = Editor::open(&[("a.clrs", TWICE)], true);
    let number = editor.order_launch("a.clrs", "");
    let request = editor
        .server
        .wait(|message| message.raw.contains("\"runInTerminal\""));

    editor.server.send(&format!(
        r#"{{"seq":1000,"type":"response","request_seq":{},"success":false,"command":"runInTerminal","message":"No hay sitio."}}"#,
        text_at(&request, "seq")
    ));
    assert_eq!(
        text_at(&editor.answer(number), "message"),
        "No se pudo abrir la terminal: No hay sitio."
    );
    assert_eq!(editor.server.exit_code(), Some(0));

    // La persona se cansa de esperarla.
    let mut editor = Editor::open(&[("a.clrs", TWICE)], true);

    editor.order_launch("a.clrs", "");
    editor.expect("disconnect", "{}");
    editor.wait_event("terminated");
    assert_eq!(editor.server.exit_code(), Some(0));

    // La cierra con el programa en marcha.
    let (mut editor, _) = Editor::launch(&[("a.clrs", TWICE)], "", &[], true);

    editor.stop();
    editor.terminal.as_mut().unwrap().kill().unwrap();
    assert!(says(&editor.finish(), "La ejecución CLRS fue cancelada."));
}

#[test]
fn closing_the_editor_ends_the_program() {
    let (mut editor, _) =
        Editor::launch(&[("a.clrs", ENDLESS)], r#""stopOnEntry":false"#, &[], true);

    editor.expect("pause", "{}");
    editor.stop();
    drop(editor.server.input.take());
    assert_eq!(editor.server.exit_code(), Some(0));
    assert!(editor.close_terminal().0.contains("Estado: Cancelado"));

    let mut editor = Editor::debug(ENDLESS, &[]);

    drop(editor.server.input.take());
    assert_eq!(editor.server.exit_code(), Some(0));
}

#[test]
fn nobody_else_can_take_the_place_of_the_program() {
    let mut editor = Editor::open(&[("a.clrs", TWICE)], true);
    let number = editor.order_launch("a.clrs", "");
    let request = editor
        .server
        .wait(|message| message.raw.contains("\"runInTerminal\""));
    let link = text_at(&request, "arguments.args.3");
    let (port, key) = link.split_once(':').unwrap();
    let port: u16 = port.parse().unwrap();

    // Con otra clave no se le hace caso.
    let mut stranger = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();

    writeln!(stranger, "{}", "0".repeat(key.len())).unwrap();
    assert_eq!(stranger.read(&mut [0; 16]).unwrap_or(0), 0);

    let mut program = Command::new(env!("CARGO_BIN_EXE_clrs"))
        .args(["dap", "--conectar", &link])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .spawn()
        .unwrap();

    assert_eq!(text_at(&editor.answer(number), "success"), "true");
    editor.terminate_without_start();
    program.wait().unwrap();
}

impl Editor {
    /// Se despide antes de decir todo lo que tenía que decir.
    fn terminate_without_start(&mut self) {
        self.expect("disconnect", "{}");
        self.wait_event("terminated");
        assert_eq!(self.server.exit_code(), Some(0));
    }
}

const TESTS: &str = "incluir \"clrs.lib.tst\"
incluir \"./cuenta.clrs\"
base = 10

CasosDoble()
    filas = [[\"dos\", 2, 4], [\"tres\", 3, 7]]
    retornar filas

ProbarDoble(caso, n, esperado)
    escribir \"probando\", caso
    AfirmarIgual(esperado, Doble(n))

ProbarBase()
    total = base + 1
    AfirmarIgual(11, total)
";
const COUNTED: &str = "Doble(n)\n    r = n * 2\n    retornar r\n";
const FILES: [(&str, &str); 2] = [("orden.prueba.clrs", TESTS), ("cuenta.clrs", COUNTED)];
const DOUBLE: &str = r#""tests":[{"name":"ProbarDoble"}]"#;

#[test]
fn a_test_stops_like_a_program() {
    let (mut editor, _) = Editor::launch(
        &FILES,
        DOUBLE,
        &[
            ("orden.prueba.clrs", &[line(11)]),
            ("cuenta.clrs", &[line(3)]),
        ],
        false,
    );

    assert_eq!(editor.stop().stack[0], "ProbarDoble orden.prueba.clrs:11");
    assert_eq!(
        editor.variables(0, "Parámetros"),
        ["caso = \"dos\"", "n = 2", "esperado = 4"]
    );
    editor.expect("continue", "{}");

    let inside = editor.stop();

    assert_eq!(
        inside.stack[..2],
        ["Doble cuenta.clrs:3", "ProbarDoble orden.prueba.clrs:11"]
    );
    assert_eq!(
        editor.advance("continue"),
        "ProbarDoble orden.prueba.clrs:11"
    );
    assert_eq!(editor.advance("continue"), "Doble cuenta.clrs:3");
    assert_eq!(editor.variables(0, "Variables locales"), ["r = 6"]);
    editor.expect("continue", "{}");

    let said = editor.finish();

    assert!(says(&said, "Depurando las pruebas"));
    // Lo que escribe cada prueba, y su resultado.
    assert!(says(&said, "probando dos\n") && says(&said, "probando tres\n"));
    assert!(says(&said, "✓ Doble · dos") && says(&said, "✕ Doble · tres"));
    assert!(says(&said, "Alguna prueba no pasó."));
}

#[test]
fn a_test_without_points_stops_at_its_start() {
    let registering = Point {
        message: "hola",
        ..line(10)
    };

    for points in [&[][..], &[registering]] {
        let (mut editor, _) = Editor::launch(&FILES, "", &[("orden.prueba.clrs", points)], false);
        let mut found = Vec::new();

        for _ in 0..3 {
            let stopped = editor.stop();

            assert_eq!(
                text_at(&stopped.event, "body.description"),
                "Detenido al empezar la prueba."
            );
            found.push(stopped.stack[0].clone());
            editor.expect("continue", "{}");
        }
        assert_eq!(
            found,
            [
                "ProbarDoble orden.prueba.clrs:10",
                "ProbarDoble orden.prueba.clrs:10",
                "ProbarBase orden.prueba.clrs:14"
            ]
        );
        editor.finish();
    }
}

#[test]
fn the_last_step_of_a_test_ends_with_it() {
    let (mut editor, _) =
        Editor::launch(&FILES, DOUBLE, &[("orden.prueba.clrs", &[line(10)])], false);
    let first = editor.stop();
    let mut found = vec![format!("{} {}", first.reason, first.stack[0])];

    for order in ["next", "stepIn", "stepOut", "next"] {
        editor.expect(order, "{}");

        let stopped = editor.stop();

        found.push(format!("{} {}", stopped.reason, stopped.stack[0]));
    }
    assert_eq!(
        found,
        [
            "breakpoint ProbarDoble orden.prueba.clrs:10",
            "step ProbarDoble orden.prueba.clrs:11",
            "step Doble cuenta.clrs:2",
            // Salir de «Doble» termina la prueba: ya no quedan líneas en ella.
            "breakpoint ProbarDoble orden.prueba.clrs:10",
            "step ProbarDoble orden.prueba.clrs:11"
        ]
    );
    editor.terminate();

    // Un solo caso. El código que da los casos también se puede pausar.
    let (mut editor, _) = Editor::launch(
        &FILES,
        r#""tests":[{"name":"ProbarDoble","cases":[1]}]"#,
        &[("orden.prueba.clrs", &[line(3), line(6), line(14)])],
        false,
    );

    assert!(editor.stop().stack[0].ends_with(":3"));
    assert!(editor.advance("continue").ends_with(":6"));
    editor.expect("continue", "{}");
    assert!(!says(&editor.finish(), "Doble · dos"));
}

#[test]
fn tests_are_told_to_who_asks() {
    let options = format!(
        r#""noDebug":true,"reports":["results","coverage","steps"],{DOUBLE},"unsaved":[{{"path":{{}},"text":{}}}]"#,
        quote(&COUNTED.replace("n * 2", "n * 2 + 1"))
    );
    let mut editor = Editor::open(&FILES, false);
    // Un archivo con cambios sin guardar vale como se ve.
    let options = options.replace("{}", &quote(&editor.path("cuenta.clrs")));

    editor.order_launch(FILES[0].0, &options);
    editor.wait_event("initialized");
    editor.expect("configurationDone", "{}");

    let started = editor.wait_event("clrs/started");

    assert!(text_at(&started, "body.files.0").ends_with("orden.prueba.clrs"));
    assert!(text_at(&started, "body.files.1").ends_with("cuenta.clrs"));
    assert_eq!(
        text_at(&started, "body.points.0"),
        r#"["function","Doble",[1,1,1,3,14]]"#
    );
    assert_eq!(
        text_at(&editor.wait_event("clrs/testStarted"), "body"),
        r#"{"name":"ProbarDoble","case":{"index":0,"name":"dos"}}"#
    );

    let first = editor.wait_event("clrs/testFinished");
    let second = editor.wait_event("clrs/testFinished");

    assert_eq!(text_at(&first, "body.status"), "failed");
    assert_eq!(text_at(&first, "body.title"), "Doble");
    assert_eq!(text_at(&first, "body.output"), "probando dos");
    assert_eq!(text_at(&first, "body.place"), "[0,11,5,11,36]");
    // Con el cambio sin guardar, el doble de dos es cinco.
    assert!(text_at(&first, "body.message").contains('5'), "{first}");
    assert_eq!(text_at(&second, "body.status"), "passed");
    assert_eq!(text_at(&second, "body.place"), "null");
    // Por dónde pasó cada una, y cuántas veces.
    assert!(text_at(&second, "body.coverage").contains(",1,0]"));

    let message = parse(&second).unwrap();
    let steps = at(&message, "body.steps");
    let places = at(steps, "places").items();
    let lines: Vec<_> = at(steps, "steps")
        .items()
        .iter()
        .map(|step| {
            let place = step.as_index().or_else(|| at(step, "0").as_index());

            at(&places[place.unwrap() as usize], "1").raw
        })
        .collect();

    // Si nadie las depura, se vuelve a la declaración de quien llamó.
    assert_eq!(lines, ["9", "10", "11", "1", "2", "3", "9", "9"]);
    editor.finish();

    // Con errores, dice cuáles.
    let broken = TESTS.replace("base + 1", "noExiste");
    let (mut editor, _) = Editor::launch(
        &[(FILES[0].0, &broken), FILES[1]],
        r#""reports":["results"]"#,
        &[],
        false,
    );
    let problems = editor.wait_event("clrs/notRun");

    assert_eq!(
        text_at(&problems, "body.problems.0.message"),
        "El identificador «noExiste» no está definido."
    );
    assert_eq!(text_at(&problems, "body.problems.0.place.1"), "14");
    editor.finish();
}

#[test]
fn tests_run_in_a_terminal_too() {
    let (mut editor, _) = Editor::launch(&FILES, r#""noDebug":true"#, &[], true);
    let (output, _, code) = editor.close_terminal();

    assert!(output.contains("Pruebas CLRS") && output.contains("1 falló y 2 pasaron"));
    assert_eq!(code, Some(1));
    assert!(says(&editor.finish(), "Alguna prueba no pasó."));
}

#[test]
fn the_steps_of_a_program_are_told_while_it_runs() {
    let (mut editor, _) = Editor::launch(
        &[("a.clrs", USER), ("lib/util.clrs", LIBRARY)],
        r#""noDebug":true,"reports":["steps"]"#,
        &[],
        false,
    );
    let steps = editor.wait_event("clrs/steps");

    assert_eq!(
        text_at(&steps, "body.places"),
        "[[0,2,1,2,8],[0,3,1,3,23],[1,1,1,3,21],[1,2,5,2,20],[1,3,5,3,21],[0,4,1,4,18]]"
    );
    assert_eq!(
        text_at(&steps, "body.steps"),
        r#"[0,1,[2,"enter",0,"Doble",1,null],3,4,[2,"return",0,"Doble",1,null],5]"#
    );
    assert_eq!(text_at(&steps, "body.isTruncated"), "false");
    assert_eq!(
        text_at(&editor.wait_event("clrs/finished"), "body.status"),
        "correct"
    );
    editor.finish();
}

#[test]
fn the_steps_of_an_event_are_not_those_of_who_provoked_it() {
    let source = "incluir \"clrs.lib.gui\"\nincluir \"clrs.lib.tst\"\n\nCambiar(id, texto)\n    copia = texto\n\nProbarCambio()\n    Ventana(\"v\", \"V\")\n    CampoEntrada(\"e\")\n    Conectar(\"e\", \"cambio\", Cambiar)\n    Establecer(\"e\", \"texto\", \"hola\")\n    AfirmarIgual(1, 1)\n";
    let (mut editor, _) = Editor::launch(
        &[("a.prueba.clrs", source)],
        r#""noDebug":true,"reports":["results","steps"]"#,
        &[],
        false,
    );
    let finished = editor.wait_event("clrs/testFinished");

    assert_eq!(text_at(&finished, "body.status"), "passed");
    assert_eq!(
        text_at(&finished, "body.steps.steps"),
        r#"[[0,"enter",0,"ProbarCambio",1,null],1,2,3,4,[5,"enter",1,"Cambiar",2,null],6,[5,"return",1,"Cambiar",2,null],[7,"statement",0],[0,"return",0,"ProbarCambio",1,null]]"#
    );
    editor.finish();
}

#[test]
fn how_a_program_ends_is_told_to_who_asks() {
    let options = r#""noDebug":true,"reports":["steps"]"#;
    let ends = [
        "escribir 1\n",
        "Falla(n)\n    retornar n[1]\n\nescribir Falla(NULO)\n",
        "escribir noExiste\n",
    ]
    .map(|source| {
        let (mut editor, _) = Editor::launch(&[("a.clrs", source)], options, &[], true);
        let end = text_at(&editor.wait_event("clrs/finished"), "body.status");

        editor.close_terminal();
        editor.finish();
        end
    });

    assert_eq!(ends, ["correct", "error", "error"]);

    // Uno que se detiene mientras calcula se corta: en la terminal ya no queda quien lo cuente.
    let endless = "mientras VERDAD\n    x = 1\n";
    let (mut editor, _) = Editor::launch(&[("a.clrs", endless)], options, &[], true);

    // Que ya no se anotan más pasos se sabe sin esperar a que termine.
    editor.server.wait(|message| {
        is_event(message, "clrs/steps") && at(message, "body.isTruncated").is_true()
    });
    editor.terminate();
    assert_eq!(
        editor
            .server
            .wait_for(Duration::ZERO, |message| is_event(message, "clrs/finished")),
        None
    );
}

#[test]
fn the_order_of_the_editor_works_only_once() {
    // Un puerto en el que ya no hay nadie.
    let port = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .and_then(|listener| listener.local_addr())
        .unwrap()
        .port();
    let output = support::run(
        &mut support::clrs(&["dap", "--conectar", &format!("{port}:clave")]),
        "",
    );

    assert_eq!(output.status.code(), Some(1));
    assert!(support::text(&output.stderr).contains("sólo sirve una vez"));
}

#[test]
fn a_program_is_found_from_its_folder() {
    let source = "incluir \"clrs.lib.std\"\nescribir ExisteArchivo(\"dato.txt\")\n";
    let mut editor = Editor::open(&[("lib/a.clrs", source), ("dato.txt", "")], false);
    let folder = quote(&editor.path(""));

    editor.expect(
        "launch",
        &format!(r#"{{"program":"lib/a.clrs","cwd":{folder},"stopOnEntry":false}}"#),
    );
    editor.expect("configurationDone", "{}");
    assert_eq!(written(&editor.finish()), "VERDAD\n");
}

#[test]
#[ignore = "abre una ventana de verdad"]
fn a_program_with_windows_waits_while_it_is_debugged() {
    let source = "incluir \"clrs.lib.gui\"\nPrincipal()\n    Ventana(\"v\", \"Depurar\")\n    Mostrar(\"v\")\n    escribir \"lista\"\n";
    let (mut editor, _) =
        Editor::launch(&[("a.clrs", source)], "", &[("a.clrs", &[line(5)])], true);

    assert_eq!(editor.stop().stack[0], "Principal a.clrs:3");
    assert_eq!(editor.advance("continue"), "Principal a.clrs:5");
    editor.expect("continue", "{}");
    editor.keeps_going();
    editor.expect("pause", "{}");

    let stopped = editor.stop();

    assert_eq!(stopped.stack, ["Programa CLRS a.clrs:2"]);
    assert!(text_at(&stopped.event, "body.text").contains("Esperando eventos"));
    editor.expect("continue", "{}");
    editor.terminate();
    assert!(editor.close_terminal().0.contains("lista\n"));
}

#[test]
fn an_editor_can_count_from_zero() {
    let folder = Folder::new();

    folder.write("a.clrs", TWICE);

    let mut editor = Editor {
        server: Server::open(&["dap"]),
        folder,
        last: 0,
        terminal: None,
    };

    editor.ask(
        "initialize",
        r#"{"linesStartAt1":false,"columnsStartAt1":false}"#,
    );
    editor.order_launch("a.clrs", r#""stopOnEntry":false"#);
    editor.wait_event("initialized");

    let answer = editor.set_points("a.clrs", &[line(2)]);

    assert_eq!(text_at(&answer, "body.breakpoints.0.line"), "2");
    editor.expect("configurationDone", "{}");
    editor.wait_event("stopped");

    let stack = editor.expect("stackTrace", r#"{"startFrame":0,"levels":1}"#);

    assert_eq!(text_at(&stack, "body.totalFrames"), "2");
    assert_eq!(text_at(&stack, "body.stackFrames.0.line"), "2");
    assert_eq!(text_at(&stack, "body.stackFrames.0.column"), "4");
    editor.terminate();
}
