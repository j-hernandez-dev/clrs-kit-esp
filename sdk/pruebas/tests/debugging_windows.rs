//! Depurar un programa con ventanas: los ensayos del depurador de la 3.0.0, con una persona de mentira que las usa.

use std::io;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use clrs_vm::gui::{Datum, Model, Screen, Shared};
use clrs_vm::{
    Breakpoint, Console, DebugControl, DebugOrder, Environment, ErrorKind, Following, RuntimeError,
    StepKind, Stop, StopReason, TraceEvent, run,
};
use clrsc::{CompileOptions, Sources, WatchSource, compile, read_watch};

/// Lo más que se espera a que se detenga. Un equipo cargado tarda más.
const PATIENCE: Duration = Duration::from_secs(20);
/// Lo que se espera para dar por hecho que no se detiene.
const QUIET: Duration = Duration::from_millis(120);

struct NoFiles;

impl Sources for NoFiles {
    fn find(&self, _path: &str) -> Option<String> {
        None
    }

    fn read(&self, _path: &str) -> io::Result<String> {
        Err(io::ErrorKind::NotFound.into())
    }
}

#[derive(Default)]
struct Written(Mutex<String>);

impl Written {
    fn text(&self) -> String {
        self.0.lock().unwrap().clone()
    }
}

impl Console for &Written {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        *self.0.lock().unwrap() += &format!("{line}\n");
        Ok(())
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(None)
    }
}

/// Una pantalla que sólo recuerda los componentes, para usarlos como lo haría una persona.
#[derive(Default)]
struct Watched(OnceLock<Arc<Shared>>);

impl Screen for Watched {
    fn open(&self, shared: &Arc<Shared>) -> Result<(), String> {
        self.0.get_or_init(|| Arc::clone(shared));
        Ok(())
    }

    fn refresh(&self) {}

    fn close(&self) {}
}

/// Quien depura un programa y además usa sus ventanas.
struct Person<'a> {
    control: &'a DebugControl,
    events: Receiver<TraceEvent>,
    screen: &'a Watched,
    written: &'a Written,
}

impl Person<'_> {
    fn order(&self, order: DebugOrder) {
        self.control.send(order);
    }

    /// Espera a que se detenga.
    fn stop(&self) -> Stop {
        loop {
            if let TraceEvent::Stopped(stop) =
                self.events.recv_timeout(PATIENCE).expect("se detiene")
            {
                return *stop;
            }
        }
    }

    /// Los pasos que da hasta que no tiene nada que hacer. Cada uno, con la parte del programa a la que pertenece.
    fn steps_until(&self, is_last: impl Fn(StepKind) -> bool) -> Vec<String> {
        let mut steps = Vec::new();

        loop {
            let TraceEvent::Step(step) = self.events.recv_timeout(PATIENCE).expect("sigue") else {
                continue;
            };
            let line = step.place.map_or(0, |place| place.start_line);
            let kind = match step.kind {
                StepKind::Statement => String::new(),
                StepKind::Enter(_) => "entra ".to_owned(),
                StepKind::Leave(_) => "sale ".to_owned(),
                StepKind::Dialog(function) => format!("espera {function} "),
                StepKind::Idle => "nada ".to_owned(),
            };

            steps.push(format!("{kind}{line}@{}", step.activity));
            if is_last(step.kind) {
                return steps;
            }
        }
    }

    /// Avanza, y espera a que se detenga.
    fn advance(&self, order: DebugOrder) -> Stop {
        self.order(order);
        self.stop()
    }

    /// Comprueba que sigue sin detenerse.
    fn keeps_going(&self) {
        thread::sleep(QUIET);
        while let Ok(event) = self.events.try_recv() {
            assert!(!matches!(event, TraceEvent::Stopped(_)), "{event:?}");
        }
    }

    /// Usa las ventanas, cuando ya está todo listo para eso.
    fn act(&self, is_ready: impl Fn(&Model) -> bool, act: impl FnOnce(&mut Model)) {
        let shared = loop {
            if let Some(shared) = self.screen.0.get()
                && is_ready(&shared.lock())
            {
                break shared;
            }
            thread::sleep(Duration::from_millis(2));
        };

        act(&mut shared.lock());
        shared.wake();
    }

    fn write(&self, text: &str) {
        self.act(
            |model| model.find("e").is_some() && is_shown(model),
            |model| model.type_text(model.find("e").unwrap(), text),
        );
    }

    fn close_window(&self) {
        self.act(is_shown, |model| {
            model.ask_to_close(model.find("v").unwrap());
        });
    }

    /// Contesta al diálogo que ocupa ese lugar entre los abiertos.
    fn answer(&self, place: usize, path: &str) {
        self.act(
            |model| model.dialogs().len() > place,
            |model| {
                let operation = model.dialogs()[place].operation;

                model.answer_dialog(operation, Some(Datum::Text(path.to_owned())));
            },
        );
    }

    fn wait_for_dialogs(&self, count: usize) {
        self.act(|model| model.dialogs().len() == count, |_| {});
    }

    fn wait_for_text(&self, text: &str) {
        while !self.written.text().contains(text) {
            thread::sleep(Duration::from_millis(2));
        }
    }
}

fn is_shown(model: &Model) -> bool {
    model
        .find("v")
        .is_some_and(|window| model.at(window).look.is_visible)
}

/// Un punto en una línea, con su condición o su mensaje.
fn at(line: u32, source: WatchSource<'_>) -> Breakpoint {
    Breakpoint {
        id: line,
        file: 0,
        line,
        watch: read_watch(source, &|_| false).unwrap(),
    }
}

fn plain(lines: &[u32]) -> Vec<Breakpoint> {
    lines
        .iter()
        .map(|&line| at(line, WatchSource::default()))
        .collect()
}

/// Depura un programa mientras alguien lo usa. Da cómo terminó y lo que escribió.
fn debug(
    source: &str,
    control: &DebugControl,
    act: impl FnOnce(&Person<'_>),
) -> (Result<Option<String>, RuntimeError>, String) {
    let options = CompileOptions {
        steps: true,
        ..CompileOptions::default()
    };
    let program = compile("/p/a.clrs", source, &NoFiles, options).expect("no tiene errores");
    let (written, screen) = (Written::default(), Watched::default());
    let (sender, events): (Sender<TraceEvent>, _) = channel();
    let result = thread::scope(|scope| {
        let running = scope.spawn(|| {
            let sender = sender;

            run(
                &program,
                Environment {
                    screen: Some(&screen),
                    following: Some(Following {
                        listen: &mut |event| {
                            let _ = sender.send(event);
                        },
                        limit: 1000,
                        control: Some(control),
                    }),
                    ..Environment::new(&mut &written)
                },
            )
        });

        act(&Person {
            control,
            events,
            screen: &screen,
            written: &written,
        });
        running.join().expect("el programa no falla por dentro")
    });

    (result, written.text())
}

/// Las llamadas que se ven, de la última a la primera.
fn stack(stop: &Stop) -> Vec<String> {
    stop.state
        .frames
        .iter()
        .rev()
        .map(|frame| format!("{}:{}", frame.name, frame.place.start_line))
        .collect()
}

/// Una variable de la última llamada.
fn value(stop: &Stop, name: &str) -> String {
    let frame = stop.state.frames.last().expect("está en una función");

    frame
        .parameters
        .iter()
        .chain(&frame.locals)
        .find(|variable| variable.name == name)
        .map_or_else(|| "no se ve".to_owned(), |variable| variable.value.clone())
}

fn is_waiting(stop: &Stop) -> bool {
    stop.message
        .as_deref()
        .is_some_and(|message| message.contains("Esperando eventos"))
}

/// Un programa con una ventana y un campo. `before` va antes de `Principal`, y `after`, al final.
fn program(before: &str, after: &[&str]) -> String {
    let mut lines = vec!["incluir \"clrs.lib.gui\"".to_owned()];

    lines.extend(before.lines().map(str::to_owned));
    lines.push("Principal()".to_owned());
    lines.extend(
        [
            "VentanaAplicacion(\"v\", \"Depurar\")",
            "CampoEntrada(\"e\")",
            "Contener(\"v\", \"e\")",
            "Mostrar(\"v\")",
        ]
        .iter()
        .chain(after)
        .map(|line| format!("    {line}")),
    );
    lines.join("\n")
}

const CLOSING: &str = "AL_CERRAR(id)
    permitir = VERDAD
    retornar no permitir";
const CHANGING: &str = "AL_CAMBIO(id, texto)
    copia = texto
    ruta = AbrirArchivo(\"f\", NULO)
    escribir copia, ruta";
const FILES: [&str; 2] = [
    "DialogoArchivo(\"f\")",
    "Conectar(\"e\", \"cambio\", AL_CAMBIO)",
];

#[test]
fn it_stops_at_the_start_and_in_a_line() {
    let source = program(
        "",
        &[
            "id = \"e\"",
            "Establecer(id, \"texto\", \"hola\")",
            "Cerrar(\"v\")",
        ],
    );
    let control = DebugControl::new(Vec::new(), true);
    let (result, _) = debug(&source, &control, |person| {
        assert_eq!(person.stop().place.start_line, 3);
        control.set_breakpoints(plain(&[8]));

        let stop = person.advance(DebugOrder::Continue);

        assert_eq!(
            (stop.reason, stop.place.start_line),
            (StopReason::Breakpoint, 8)
        );
        assert_eq!(value(&stop, "id"), "\"e\"");
        assert_eq!(person.advance(DebugOrder::StepIn).place.start_line, 9);
        person.order(DebugOrder::Continue);
    });

    assert_eq!(result, Ok(None));
}

#[test]
fn the_answer_to_a_question_is_called_by_who_asked() {
    let source = program(
        CLOSING,
        &[
            "propia = 7",
            "Conectar(\"v\", \"cerrar\", AL_CERRAR)",
            "Cerrar(\"v\")",
            "escribir \"FIN\"",
        ],
    );
    let control = DebugControl::new(plain(&[12]), false);
    let (result, written) = debug(&source, &control, |person| {
        assert_eq!(stack(&person.stop()), ["Principal:12"]);

        let inside = person.advance(DebugOrder::StepIn);

        assert_eq!(stack(&inside), ["AL_CERRAR:3", "Principal:12"]);
        // De quien espera la respuesta también se ven sus variables.
        assert_eq!(inside.state.frames[0].locals[0].value, "7");
        assert_eq!(value(&inside, "id"), "\"v\"");
        assert_eq!(
            stack(&person.advance(DebugOrder::StepOut)),
            ["Principal:13"]
        );
        person.order(DebugOrder::Continue);
    });

    assert_eq!((result, written.as_str()), (Ok(None), "FIN\n"));

    // Pasar por encima no entra en ella.
    let control = DebugControl::new(plain(&[12]), false);
    let (result, _) = debug(&source, &control, |person| {
        person.stop();
        assert_eq!(person.advance(DebugOrder::StepOver).place.start_line, 13);
        person.order(DebugOrder::Continue);
    });

    assert_eq!(result, Ok(None));
}

#[test]
fn what_the_person_does_has_no_caller() {
    let source = program(
        "AL_CERRAR(id)\n    impedir = VERDAD\n    retornar impedir",
        &[
            "DialogoArchivo(\"f\")",
            "Conectar(\"v\", \"cerrar\", AL_CERRAR)",
            "ruta = AbrirArchivo(\"f\", \"v\")",
        ],
    );
    let control = DebugControl::new(plain(&[3]), false);
    let (result, _) = debug(&source, &control, |person| {
        person.wait_for_dialogs(1);
        person.close_window();
        assert_eq!(stack(&person.stop()), ["AL_CERRAR:3"]);

        let idle = person.advance(DebugOrder::StepOut);

        assert!(stack(&idle).is_empty() && is_waiting(&idle));
        person.order(DebugOrder::Continue);
        person.keeps_going();
        person.order(DebugOrder::Terminate);
    });

    assert_eq!(result.unwrap_err().kind, ErrorKind::Cancelled);
}

#[test]
fn each_answer_keeps_its_own_variables() {
    let source = program(CHANGING, &FILES);
    let control = DebugControl::new(plain(&[4, 5]), false);
    let (result, written) = debug(&source, &control, |person| {
        person.write("primero");
        assert_eq!(value(&person.stop(), "texto"), "\"primero\"");
        person.order(DebugOrder::Continue);
        person.wait_for_dialogs(1);

        person.write("segundo");

        let second = person.stop();

        assert_eq!(stack(&second), ["AL_CAMBIO:4"]);
        assert_eq!(value(&second, "texto"), "\"segundo\"");
        person.order(DebugOrder::Continue);
        person.wait_for_dialogs(2);

        person.answer(0, "/primero.clrs");

        let first = person.stop();

        assert_eq!(stack(&first), ["AL_CAMBIO:5"]);
        assert_eq!(value(&first, "copia"), "\"primero\"");
        assert_eq!(value(&first, "ruta"), "\"/primero.clrs\"");
        person.order(DebugOrder::Continue);
        person.answer(0, "/segundo.clrs");
        assert_eq!(value(&person.stop(), "copia"), "\"segundo\"");
        person.order(DebugOrder::Continue);
        person.close_window();
    });

    assert_eq!(result, Ok(None));
    assert_eq!(written, "primero /primero.clrs\nsegundo /segundo.clrs\n");
}

#[test]
fn the_steps_of_each_answer_are_its_own() {
    let source = program(CHANGING, &FILES);
    let control = DebugControl::new(Vec::new(), false);
    let is_idle = |kind| kind == StepKind::Idle;
    let is_dialog = |kind| matches!(kind, StepKind::Dialog(_));
    let (result, _) = debug(&source, &control, |person| {
        let first = person.steps_until(is_idle);

        // Lo que se espera se dice una vez, y no es de ninguna línea.
        assert_eq!(first.last().unwrap(), "nada 0@0");
        assert!(first.iter().all(|step| step.ends_with("@0")), "{first:?}");

        person.write("primero");
        assert_eq!(
            person.steps_until(is_dialog),
            ["entra 2@1", "3@1", "4@1", "espera AbrirArchivo 4@1"]
        );
        person.write("segundo");
        assert_eq!(
            person.steps_until(is_dialog),
            ["entra 2@2", "3@2", "4@2", "espera AbrirArchivo 4@2"]
        );

        // Al terminar una, se vuelve a esperar a la otra.
        person.answer(1, "/segundo.clrs");
        assert_eq!(
            person.steps_until(is_dialog),
            ["5@2", "sale 5@2", "espera AbrirArchivo 4@1"]
        );
        person.answer(0, "/primero.clrs");
        assert_eq!(person.steps_until(is_idle), ["5@1", "sale 5@1", "nada 0@0"]);
        person.close_window();
    });

    assert_eq!(result, Ok(None));
}

#[test]
fn a_program_that_waits_can_be_paused() {
    let source = program(
        "",
        &[
            "propia = 3",
            "DialogoArchivo(\"f\")",
            "ruta = AbrirArchivo(\"f\", \"v\")",
            "escribir \"NO\"",
        ],
    );
    let control = DebugControl::new(Vec::new(), false);
    let (result, written) = debug(&source, &control, |person| {
        person.wait_for_dialogs(1);

        // La parte principal quedó a medias: se ve dónde y con qué variables.
        let stop = person.advance(DebugOrder::Pause);

        assert_eq!(stop.reason, StopReason::Pause);
        assert_eq!(stack(&stop), ["Principal:9"]);
        assert_eq!(value(&stop, "propia"), "3");
        assert!(is_waiting(&stop));

        // Avanzar es esperar su resultado, aunque ocurran otras cosas.
        person.order(DebugOrder::StepOver);
        person.write("algo");
        person.keeps_going();
        person.answer(0, "/a.clrs");

        let next = person.stop();

        assert_eq!(stack(&next), ["Principal:10"]);
        assert_eq!(value(&next, "ruta"), "\"/a.clrs\"");
        person.order(DebugOrder::Terminate);
    });

    assert_eq!(result.unwrap_err().kind, ErrorKind::Cancelled);
    assert_eq!(written, "");
}

#[test]
fn an_event_can_be_counted_registered_and_fail() {
    let source = program(
        "AL_CAMBIO(id, texto)\n    escribir texto\n    Establecer(id, \"propiedad_inexistente\", 1)",
        &["Conectar(\"e\", \"cambio\", AL_CAMBIO)"],
    );
    let breakpoints = vec![
        at(
            3,
            WatchSource {
                message: Some("Evento {texto}"),
                ..WatchSource::default()
            },
        ),
        at(
            4,
            WatchSource {
                condition: Some("texto == \"fallo\""),
                ..WatchSource::default()
            },
        ),
    ];
    let control = DebugControl::new(breakpoints, false);
    let (result, _) = debug(&source, &control, |person| {
        person.write("fallo");

        let message = person
            .events
            .iter()
            .find_map(|event| match event {
                TraceEvent::Message { text, .. } => Some(text),
                _ => None,
            })
            .unwrap();

        assert_eq!(message, "Evento fallo");
        assert_eq!(person.stop().place.start_line, 4);
        person.order(DebugOrder::Continue);
    });

    assert_eq!(result.unwrap_err().place.unwrap().start_line, 4);
}

#[test]
fn stepping_over_a_dialog_does_not_enter_other_answers() {
    let source = program(CHANGING, &FILES);
    let control = DebugControl::new(plain(&[4]), false);
    let (result, _) = debug(&source, &control, |person| {
        person.write("primero");
        person.stop();
        control.set_breakpoints(Vec::new());
        person.order(DebugOrder::StepOver);
        person.wait_for_dialogs(1);
        person.write("segundo");
        person.wait_for_dialogs(2);
        person.answer(1, "/segundo");
        person.keeps_going();
        person.answer(0, "/primero");

        let stop = person.stop();

        assert_eq!(stop.place.start_line, 5);
        assert_eq!(value(&stop, "copia"), "\"primero\"");

        let idle = person.advance(DebugOrder::StepOut);

        assert!(stack(&idle).is_empty() && is_waiting(&idle));
        // Desde ahí, lo siguiente es lo primero que responda a otro evento.
        person.order(DebugOrder::StepIn);
        person.keeps_going();
        person.write("tercero");
        assert_eq!(person.stop().place.start_line, 3);
        person.order(DebugOrder::Terminate);
    });

    assert_eq!(result.unwrap_err().kind, ErrorKind::Cancelled);
}

#[test]
fn a_paused_program_leaves_its_events_for_later() {
    let source = program(
        "AL_CAMBIO(id, texto)\n    escribir texto",
        &["Conectar(\"e\", \"cambio\", AL_CAMBIO)"],
    );
    let second = WatchSource {
        hits: Some("2"),
        ..WatchSource::default()
    };
    let control = DebugControl::new(vec![at(3, second)], false);
    let (result, written) = debug(&source, &control, |person| {
        person.write("primero");
        person.wait_for_text("primero");
        person.write("segundo");
        assert_eq!(person.stop().reason, StopReason::Breakpoint);
        person.write("tercero");
        person.keeps_going();
        assert_eq!(person.written.text(), "primero\n");
        person.order(DebugOrder::Continue);
        person.wait_for_text("tercero");
        person.close_window();
    });

    assert_eq!(result, Ok(None));
    assert_eq!(written, "primero\nsegundo\ntercero\n");
}

#[test]
fn the_program_keeps_its_variables_while_it_answers() {
    // La parte principal sigue a medias cuando termina la primera respuesta.
    let source = [
        "incluir \"clrs.lib.gui\"",
        "AL_CAMBIO(id, texto)",
        "    escribir texto",
        "base = 5",
        "VentanaAplicacion(\"v\", \"Depurar\")",
        "CampoEntrada(\"e\")",
        "Contener(\"v\", \"e\")",
        "Conectar(\"e\", \"cambio\", AL_CAMBIO)",
        "DialogoArchivo(\"f\")",
        "Mostrar(\"v\")",
        "ruta = AbrirArchivo(\"f\", \"v\")",
        "Cerrar(\"v\")",
    ]
    .join("\n");
    let globals = |stop: &Stop| {
        stop.state
            .variables
            .iter()
            .map(|variable| format!("{} = {}", variable.name, variable.value))
            .collect::<Vec<_>>()
    };
    let control = DebugControl::new(plain(&[3]), false);
    let (result, _) = debug(&source, &control, |person| {
        person.wait_for_dialogs(1);
        for text in ["uno", "dos"] {
            person.write(text);
            assert_eq!(globals(&person.stop()), ["base = 5"]);
            person.order(DebugOrder::Continue);
        }
        person.wait_for_text("dos");

        let stop = person.advance(DebugOrder::Pause);

        assert_eq!(
            (globals(&stop), stop.place.start_line),
            (vec!["base = 5".to_owned()], 11)
        );
        person.answer(0, "/a");
        assert_eq!(person.advance(DebugOrder::StepOver).place.start_line, 12);
        person.order(DebugOrder::Continue);
    });

    assert_eq!(result, Ok(None));
}

#[test]
fn each_instruction_outside_every_function_is_a_step() {
    let source = [
        "incluir \"clrs.lib.gui\"",
        "Doble(n)",
        "    retornar n * 2",
        "x = 1",
        "w = Doble(x)",
        "z = 3",
    ]
    .join("\n");
    let control = DebugControl::new(Vec::new(), true);
    let (result, _) = debug(&source, &control, |person| {
        assert_eq!(person.stop().place.start_line, 4);
        assert_eq!(person.advance(DebugOrder::StepOver).place.start_line, 5);
        assert_eq!(person.advance(DebugOrder::StepOver).place.start_line, 6);
        // No queda ninguna ventana que esperar.
        person.order(DebugOrder::StepOver);
    });

    assert_eq!(result, Ok(None));
}

#[test]
fn a_program_that_leaves_its_main_part_waits() {
    let control = DebugControl::new(plain(&[6]), false);
    let (result, _) = debug(&program("", &[]), &control, |person| {
        person.stop();

        let idle = person.advance(DebugOrder::StepOver);

        assert!(stack(&idle).is_empty() && is_waiting(&idle));
        assert_eq!(idle.reason, StopReason::Step);
        person.order(DebugOrder::Continue);
        person.close_window();
    });

    assert_eq!(result, Ok(None));
}
