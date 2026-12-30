//! La sesión de un programa: lo que pide el editor y lo que va pasando.

use std::io::{self, BufRead, Write};
use std::sync::Arc;
use std::sync::mpsc::{RecvTimeoutError, SyncSender, TryRecvError, sync_channel};
use std::time::{Duration, Instant};

use bytecode::{Place as CodePlace, Program};
use clrs_vm::{DebugControl, DebugOrder, Stop, StopReason, TraceEvent};

use super::breakpoints::Breakpoints;
use super::client::{Client, Request};
use super::launch::{Abilities, Launch, Prepared, Problems};
use super::reports::{self, Steps};
use super::running::{Ending, News, Plan, Running};
use super::sources::{Sources, shown};
use super::view::View;
use super::{listen, not_available};
use crate::faults::Purpose;
use crate::json::{Object, list, parse, quote};
use crate::stage::Stage;
use crate::style::{Status, Style};
use crate::system::on_interrupt;

/// Un programa CLRS hace una sola cosa a la vez.
const THREAD: &str = "1";

/// Lo que se espera a que un programa termine cuando se le pide. Puede estar ocupado, o esperando una línea.
const FAREWELL: Duration = Duration::from_millis(300);
/// Lo que se junta antes de enviarlo: los pasos seguidos, y cuánto de lo que escribe un programa.
const PAUSE: Duration = Duration::from_millis(40);
const MOST_WRITTEN: usize = 1 << 16;
/// Cuántas cosas pueden esperar a que se atiendan. Un programa que da más espera también.
const QUEUE: usize = 1024;

/// Dónde se ejecuta el programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    /// Junto a este proceso, que abrió el editor. Escribe y lee en la consola de depuración.
    Editor,
    /// En la terminal de este proceso.
    Terminal,
}

/// Lo que puede ocurrir.
enum Event {
    /// Un mensaje del editor. Nada, si ya no hay más.
    Message(Option<String>),
    Program(News),
}

pub struct Session<W> {
    client: Client<W>,
    launch: Launch,
    abilities: Abilities,
    place: Place,
    name: String,
    is_test: bool,
    sources: Sources,
    program: Result<Arc<Program>, Problems>,
    breakpoints: Breakpoints,
    view: View,
    /// El programa, mientras se ejecuta.
    running: Option<Running>,
    is_stopped: bool,
    /// Si el editor pidió que termine, y si además se despidió.
    is_leaving: bool,
    is_closing: bool,
    /// Cuándo se deja de esperar a que termine.
    limit: Option<Instant>,
    /// Cómo terminó.
    ended: Option<Status>,
    /// Lo que escribió y falta enviar.
    written: String,
    steps: Steps,
    /// Cuándo hay que enviar los pasos.
    due: Option<Instant>,
    /// Si ya se explicó cómo darle una línea.
    has_asked: bool,
}

impl<W: Write> Session<W> {
    pub fn new(client: Client<W>, launch: Launch, abilities: Abilities, place: Place) -> Self {
        let Prepared {
            name,
            is_test,
            sources,
            program,
        } = match place {
            Place::Editor => launch.prepare(Style::plain(), Purpose::Build),
            Place::Terminal => launch.prepare(Style::errors(), Purpose::Run),
        };

        Self {
            client,
            launch,
            abilities,
            place,
            name,
            is_test,
            sources,
            program: program.map(Arc::new),
            breakpoints: Breakpoints::default(),
            view: View::default(),
            running: None,
            is_stopped: false,
            is_leaving: false,
            is_closing: false,
            limit: None,
            ended: None,
            written: String::new(),
            steps: Steps::default(),
            due: None,
            has_asked: false,
        }
    }

    /// Atiende al editor hasta que se despide o, en una terminal, hasta que termina el programa. Da cómo terminó. `request` es la que
    /// pidió ejecutarlo.
    pub fn run(
        mut self,
        request: &Request<'_>,
        input: impl BufRead + Send + 'static,
    ) -> io::Result<Option<Status>> {
        let (sender, events) = sync_channel(QUEUE);

        self.client.respond(request, None)?;
        self.client.tell("initialized", None)?;
        listen(input, sender.clone(), Event::Message);

        while !self.is_over() {
            let event = match events.try_recv() {
                Ok(event) => Ok(event),
                Err(TryRecvError::Disconnected) => Err(RecvTimeoutError::Disconnected),
                Err(TryRecvError::Empty) => {
                    self.send_written()?;
                    match self.limit.into_iter().chain(self.due).min() {
                        None => events.recv().map_err(|_| RecvTimeoutError::Disconnected),
                        Some(limit) => {
                            events.recv_timeout(limit.saturating_duration_since(Instant::now()))
                        }
                    }
                }
            };

            match event {
                Ok(Event::Message(Some(message))) => self.receive(&message, &sender)?,
                Ok(Event::Program(news)) => self.hear(news)?,
                Err(RecvTimeoutError::Timeout) => {}
                // El editor se cerró.
                Ok(Event::Message(None)) | Err(RecvTimeoutError::Disconnected) => {
                    if let Some(running) = &self.running {
                        running.abandon();
                    }
                    break;
                }
            }
            self.look_at_the_clock()?;
        }
        Ok(self.ended)
    }

    const fn is_over(&self) -> bool {
        self.ended.is_some() && (self.is_closing || matches!(self.place, Place::Terminal))
    }

    fn look_at_the_clock(&mut self) -> io::Result<()> {
        let now = Instant::now();

        if self.due.is_some_and(|due| due <= now) {
            self.send_steps()?;
        }
        if self.limit.is_some_and(|limit| limit <= now) {
            if let Some(running) = &self.running {
                running.abandon();
            }
            self.end(Ending {
                status: Some(Status::Cancelled),
                ..Ending::default()
            })?;
        }
        Ok(())
    }

    // ---- Lo que pide el editor

    fn receive(&mut self, message: &str, sender: &SyncSender<Event>) -> io::Result<()> {
        let Ok(message) = parse(message) else {
            return Ok(());
        };
        let Some(request) = Request::read(&message) else {
            return Ok(());
        };

        match request.command {
            "setBreakpoints" => self.set_breakpoints(&request),
            "setExceptionBreakpoints" => self
                .client
                .respond(&request, Some(r#"{"breakpoints":[]}"#.to_owned())),
            "configurationDone" => self.start(&request, sender),
            "threads" => {
                let thread = Object::new()
                    .field("id", THREAD)
                    .text("name", "Programa CLRS")
                    .end();
                let threads = self.ended.is_none().then_some(thread);

                self.client
                    .respond(&request, Some(Object::new().list("threads", threads).end()))
            }
            "stackTrace" => {
                let stack = self.view.stack(&request, &self.sources, self.abilities);

                self.client.respond(&request, Some(stack))
            }
            "scopes" => {
                let scopes = self.view.scopes(&request);

                self.client.respond(&request, Some(scopes))
            }
            "variables" => {
                let variables = self.view.variables(&request);

                self.client.respond(&request, Some(variables))
            }
            "continue" => self.advance(&request, DebugOrder::Continue),
            "next" => self.advance(&request, DebugOrder::StepOver),
            "stepIn" => self.advance(&request, DebugOrder::StepIn),
            "stepOut" => self.advance(&request, DebugOrder::StepOut),
            "pause" => self.pause(&request),
            "evaluate" => self.evaluate(&request),
            "terminate" | "disconnect" => self.leave(&request),
            command => self.client.refuse(&request, &not_available(command)),
        }
    }

    fn set_breakpoints(&mut self, request: &Request<'_>) -> io::Result<()> {
        let (answer, has_changed) =
            self.breakpoints
                .replace(request, &self.sources, self.abilities);

        if has_changed && let Some(control) = self.control() {
            control.set_breakpoints(self.breakpoints.active());
        }
        self.client.respond(request, Some(answer))
    }

    fn control(&self) -> Option<&Arc<DebugControl>> {
        self.running.as_ref()?.control.as_ref()
    }

    /// El editor ya dijo todo lo que tenía que decir: empieza el programa.
    fn start(&mut self, request: &Request<'_>, sender: &SyncSender<Event>) -> io::Result<()> {
        if self.running.is_some() || self.ended.is_some() {
            return self.client.refuse(request, "El programa ya se inició.");
        }

        self.client.respond(request, None)?;
        self.client.say(self.describe_start(), false)?;

        let program = match &self.program {
            Ok(program) => Arc::clone(program),
            Err(_) => return self.explain_problems(),
        };
        let reports = self.launch.reports;

        if reports.any() {
            let body = reports::started(&self.sources, &program, reports);

            self.client.tell("clrs/started", Some(body))?;
        }

        let in_terminal = self.place == Place::Terminal;
        let control = self.launch.is_debugging.then(|| {
            // Una prueba se detiene al empezar sólo si no lo haría en ninguna otra parte.
            let stops_on_entry = if self.is_test {
                !self.breakpoints.can_stop()
            } else {
                self.launch.stops_on_entry
            };

            Arc::new(DebugControl::new(self.breakpoints.active(), stops_on_entry))
        });
        let running = Running::start(
            Plan {
                name: self.name.clone(),
                program,
                is_test: self.is_test,
                folder: self.launch.folder.clone(),
                tests: self.launch.tests.clone(),
                reports,
                control,
                stage: (in_terminal && !self.is_test).then(|| Stage::open(&self.name)),
                in_terminal,
            },
            sender.clone(),
            Event::Program,
        )?;

        if in_terminal {
            let running = running.clone();

            on_interrupt(move || running.interrupt());
        }
        self.running = Some(running);
        Ok(())
    }

    const fn describe_start(&self) -> &'static str {
        match (self.is_test, self.launch.is_debugging, self.place) {
            (true, true, _) => "Depurando las pruebas. Aquí aparece lo que escriben.",
            (true, false, _) => "Ejecutando las pruebas.",
            (false, true, Place::Terminal) => {
                "Depurador CLRS iniciado. La entrada y salida permanecen en la terminal integrada."
            }
            (false, false, Place::Terminal) => {
                "Programa CLRS iniciado sin depurar. La entrada y salida permanecen en la terminal integrada."
            }
            (false, true, Place::Editor) => {
                "Depurador CLRS iniciado. Aquí aparece lo que escribe el programa."
            }
            (false, false, Place::Editor) => {
                "Programa CLRS iniciado sin depurar. Aquí aparece lo que escribe."
            }
        }
    }

    /// El programa no se puede ejecutar.
    fn explain_problems(&mut self) -> io::Result<()> {
        let Err(problems) = &mut self.program else {
            return Ok(());
        };
        let text = std::mem::take(&mut problems.text);
        let details = reports::problems(&problems.details);

        if self.launch.reports.results {
            self.client.tell("clrs/notRun", Some(details))?;
        }

        let message = match self.place {
            Place::Editor => Some(text),
            Place::Terminal => {
                eprintln!("{text}");
                None
            }
        };

        self.end(Ending {
            status: Some(Status::Error),
            message,
            place: None,
        })
    }

    fn advance(&mut self, request: &Request<'_>, order: DebugOrder) -> io::Result<()> {
        let Some(control) = self.control() else {
            return self.client.refuse(
                request,
                "El proceso CLRS todavía no está disponible para continuar.",
            );
        };

        // Con varias pulsaciones seguidas, el programa puede estar avanzando ya.
        if self.is_stopped {
            control.send(order);
            self.is_stopped = false;
        }

        let continued = r#""allThreadsContinued":true"#;

        self.client.respond(
            request,
            (order == DebugOrder::Continue).then(|| format!("{{{continued}}}")),
        )?;
        self.client.tell(
            "continued",
            Some(format!("{{\"threadId\":{THREAD},{continued}}}")),
        )
    }

    fn pause(&mut self, request: &Request<'_>) -> io::Result<()> {
        if let Some(control) = self.control() {
            control.send(DebugOrder::Pause);
            return self.client.respond(request, None);
        }
        self.client.refuse(
            request,
            if self.running.is_some() {
                "El programa se inició sin depurar, y no se puede pausar."
            } else {
                "El proceso CLRS todavía no está disponible para pausarse."
            },
        )
    }

    /// Lo que se escribe en la consola de depuración es para el programa, si espera una línea.
    fn evaluate(&mut self, request: &Request<'_>) -> io::Result<()> {
        if let Some(running) = &self.running
            && request.text("context") == Some("repl")
            && running.input.is_expected()
        {
            running
                .input
                .give(request.text("expression").unwrap_or_default());
            return self.client.respond(
                request,
                Some(r#"{"result":"","variablesReference":0}"#.to_owned()),
            );
        }
        self.client.refuse(request, &not_available(request.command))
    }

    fn leave(&mut self, request: &Request<'_>) -> io::Result<()> {
        self.is_closing |= request.is_farewell();
        self.client.respond(request, None)?;
        // El editor también se despide cuando el programa ya terminó solo.
        if self.ended.is_some() {
            return Ok(());
        }
        if !self.is_leaving {
            self.client.say("Deteniendo la ejecución CLRS.", false)?;
        }
        self.is_leaving = true;

        let Some(running) = &self.running else {
            return self.end(Ending::default());
        };
        let wait = if running.stop() || self.is_test {
            FAREWELL
        } else {
            Duration::ZERO
        };

        self.limit.get_or_insert(Instant::now() + wait);
        Ok(())
    }

    // ---- Lo que va pasando

    fn hear(&mut self, news: News) -> io::Result<()> {
        if self.ended.is_some() {
            return Ok(());
        }
        match news {
            News::Written(text) => {
                self.written.push_str(&text);
                if self.written.len() > MOST_WRITTEN {
                    self.send_written()?;
                }
                return Ok(());
            }
            News::Trace(TraceEvent::Step(step)) => {
                if self.launch.reports.steps
                    && let Ok(program) = &self.program
                {
                    self.steps.add(program, &step);
                    self.due.get_or_insert_with(|| Instant::now() + PAUSE);
                }
                return Ok(());
            }
            _ => {}
        }

        // Lo demás va después de lo que ya ocurrió.
        self.send_written()?;
        self.send_steps()?;
        match news {
            News::Ended(ending) => self.end(ending),
            // De un programa que se está deteniendo sólo interesa que termine.
            _ if self.is_leaving => Ok(()),
            News::Asked => {
                if std::mem::replace(&mut self.has_asked, true) {
                    return Ok(());
                }
                self.client.say(
                    "El programa espera un dato: escríbelo aquí, en la consola de depuración.",
                    false,
                )
            }
            News::Trace(TraceEvent::Truncated) => {
                if self.launch.reports.steps {
                    self.steps.truncate();
                    // Ya no habrá más pasos con los que enviarlo.
                    self.due.get_or_insert_with(|| Instant::now() + PAUSE);
                }
                Ok(())
            }
            News::Trace(TraceEvent::Message {
                is_error,
                text,
                place,
                ..
            }) => {
                let category = if is_error { "stderr" } else { "console" };

                self.output(category, &format!("{text}\n"), Some(place))
            }
            News::Trace(TraceEvent::Output(text)) => {
                self.output("stdout", &format!("{text}\n"), None)
            }
            News::Trace(TraceEvent::Stopped(stop)) => self.stop(*stop),
            News::TestStarted(name, case) if self.launch.reports.results => {
                let body = reports::test_started(&name, case.as_ref());

                self.client.tell("clrs/testStarted", Some(body))
            }
            News::TestFinished(result) if self.launch.reports.results => {
                let Ok(program) = &self.program else {
                    return Ok(());
                };
                let body = reports::test_finished(program, &result, self.launch.reports);

                self.client.tell("clrs/testFinished", Some(body))
            }
            _ => Ok(()),
        }
    }

    fn stop(&mut self, stop: Stop) -> io::Result<()> {
        let (reason, description) = match stop.reason {
            StopReason::Entry if self.is_test => ("entry", "Detenido al empezar la prueba."),
            StopReason::Entry => ("entry", "Detenido al entrar al programa."),
            StopReason::Breakpoint => ("breakpoint", "Detenido en un punto de interrupción."),
            StopReason::Step => ("step", "Detenido después de avanzar."),
            StopReason::Pause => ("pause", "Ejecución pausada."),
        };
        // Dos puntos en el mismo sitio comparten su número.
        let mut points = Vec::new();

        for point in stop.breakpoints.iter().map(u32::to_string) {
            if !points.contains(&point) {
                points.push(point);
            }
        }

        let points = (!points.is_empty()).then(|| list(points));
        let body = Object::new()
            .text("reason", reason)
            .text("description", description)
            .field("threadId", THREAD)
            .field("allThreadsStopped", "true")
            .optional("hitBreakpointIds", points)
            .optional("text", stop.message.as_deref().map(quote))
            .end();

        self.is_stopped = true;
        self.view = View::new(stop.state, stop.place);
        self.client.tell("stopped", Some(body))
    }

    fn output(&mut self, category: &str, text: &str, place: Option<CodePlace>) -> io::Result<()> {
        let mut body = Object::new()
            .text("category", category)
            .text("output", text);

        if let Some(place) = place {
            body = body
                .field("source", self.sources.describe(place.file))
                .field("line", shown(place.start_line, self.abilities.first_line))
                .field(
                    "column",
                    shown(place.start_column, self.abilities.first_column),
                );
        }
        self.client.tell("output", Some(body.end()))
    }

    fn send_written(&mut self) -> io::Result<()> {
        if self.written.is_empty() {
            return Ok(());
        }

        let text = std::mem::take(&mut self.written);

        self.output("stdout", &text, None)
    }

    fn send_steps(&mut self) -> io::Result<()> {
        self.due = None;
        if self.steps.is_empty() {
            return Ok(());
        }
        self.client.tell("clrs/steps", Some(self.steps.take()))
    }

    fn end(&mut self, ending: Ending) -> io::Result<()> {
        if self.ended.is_some() {
            return Ok(());
        }
        self.send_written()?;
        self.send_steps()?;

        let status = match ending.status {
            _ if self.is_leaving => Status::Cancelled,
            Some(status) => status,
            None => {
                self.client.say(
                    "CLRS falló por dentro al ejecutar el programa. No es un error de tu código.",
                    true,
                )?;
                Status::Error
            }
        };

        if let Some(message) = ending.message.filter(|_| !self.is_leaving) {
            self.output(
                "stderr",
                &format!("{}\n", message.trim_start()),
                ending.place,
            )?;
        }

        let (text, is_error) = match status {
            Status::Error if !self.is_test && self.place == Place::Terminal => (
                "La ejecución CLRS terminó con errores. Consulta la terminal para ver el diagnóstico.",
                true,
            ),
            status => describe_end(status, self.is_test, self.is_leaving),
        };

        self.running = None;
        self.limit = None;
        self.is_stopped = false;
        self.ended = Some(status);
        self.client.say(text, is_error)?;
        if self.launch.reports.any() {
            self.client
                .tell("clrs/finished", Some(reports::finished(status)))?;
        }
        self.client.tell("terminated", None)
    }
}

/// Cómo se dice que un programa terminó, y si es un error.
pub const fn describe_end(
    status: Status,
    is_test: bool,
    was_requested: bool,
) -> (&'static str, bool) {
    match status {
        Status::Correct if is_test => ("Las pruebas pasaron.", false),
        Status::Correct => ("La ejecución CLRS terminó correctamente.", false),
        Status::Cancelled if was_requested => ("La ejecución CLRS fue detenida.", false),
        Status::Cancelled => ("La ejecución CLRS fue cancelada.", false),
        _ if is_test => ("Alguna prueba no pasó.", true),
        _ => ("La ejecución CLRS terminó con errores.", true),
    }
}
