//! El programa en marcha, en otro hilo.

use std::collections::VecDeque;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::SyncSender;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;

use bytecode::{Place, Program};
use clrs_vm::{
    Console, DebugControl, DebugOrder, Environment, ErrorKind, Following, Line, PROGRAM_STEPS,
    SelectedTest, TestCase, TestEvent, TestResult, TestSettings, TraceEvent, Waker, run_tests,
};
use ventanas::SystemScreen;

use super::launch::Reports;
use crate::results::Results;
use crate::stage::{Stage, Unseen};
use crate::style::Status;

/// Lo que va pasando con el programa.
pub enum News {
    /// Escribió algo en la consola de depuración.
    Written(String),
    /// Espera que se escriba una línea en ella.
    Asked,
    Trace(TraceEvent),
    /// Empieza una prueba.
    TestStarted(String, Option<TestCase>),
    TestFinished(Box<TestResult>),
    Ended(Ending),
}

/// Cómo terminó.
#[derive(Debug, Default)]
pub struct Ending {
    /// Nada, si falló por dentro.
    pub status: Option<Status>,
    /// Lo que hay que explicar, si no se vio en la terminal.
    pub message: Option<String>,
    pub place: Option<Place>,
}

/// Qué se ejecuta y cómo.
pub struct Plan {
    pub name: String,
    pub program: Arc<Program>,
    pub is_test: bool,
    pub folder: Option<PathBuf>,
    pub tests: Option<Vec<SelectedTest>>,
    pub reports: Reports,
    /// Con qué se detiene. Nada, si no se depura.
    pub control: Option<Arc<DebugControl>>,
    /// Lo que se ve en la terminal. Nada, si se usa la consola de depuración.
    pub stage: Option<Stage>,
    /// Si se ejecuta en una terminal.
    pub in_terminal: bool,
}

/// Cómo se habla con un programa en marcha.
#[derive(Clone)]
pub struct Running {
    pub control: Option<Arc<DebugControl>>,
    /// Lo que se escribe para él en la consola de depuración.
    pub input: Arc<Input>,
    stage: Option<Stage>,
    cancelled: Arc<AtomicBool>,
}

impl Running {
    /// Empieza a ejecutarlo.
    pub fn start<E: Send + 'static>(
        plan: Plan,
        events: SyncSender<E>,
        wrap: fn(News) -> E,
    ) -> io::Result<Self> {
        let running = Self {
            control: plan.control.clone(),
            input: Arc::default(),
            stage: plan.stage.clone(),
            cancelled: Arc::default(),
        };
        let (input, cancelled) = (Arc::clone(&running.input), Arc::clone(&running.cancelled));

        thread::Builder::new()
            .name("programa".to_owned())
            .spawn(move || {
                // Si ya nadie escucha, no importa lo que pase.
                let tell = |news| events.send(wrap(news)).is_ok();
                let mut ending = Ended {
                    tell: &tell,
                    ending: Ending::default(),
                };

                // Lo mismo que al ejecutarlo sin depurar.
                ending.ending = clrsc::with_deep_stack(|| plan.run(&tell, &input, &cancelled));
            })?;
        Ok(running)
    }

    /// Pide que termine. Dice si es posible que lo haga pronto: si no, hay que dejarlo.
    pub fn stop(&self) -> bool {
        self.cancelled.store(true, Ordering::Relaxed);
        self.input.close();
        if let Some(control) = &self.control {
            control.send(DebugOrder::Terminate);
        }
        self.control.is_some()
    }

    /// La persona lo interrumpe en su terminal. Unas pruebas pueden terminar solas; si no, basta pedirlo otra vez.
    pub fn interrupt(&self) {
        self.abandon();
        if self.cancelled.load(Ordering::Relaxed) {
            std::process::exit(1);
        }
        self.stop();
    }

    /// Lo deja a medias. En una terminal, termina también el comando.
    pub fn abandon(&self) {
        if let Some(stage) = &self.stage {
            stage.cancel();
        }
    }
}

/// Avisa de que el programa terminó, aunque falle por dentro.
struct Ended<'a, F: Fn(News) -> bool> {
    tell: &'a F,
    ending: Ending,
}

impl<F: Fn(News) -> bool> Drop for Ended<'_, F> {
    fn drop(&mut self) {
        (self.tell)(News::Ended(std::mem::take(&mut self.ending)));
    }
}

impl Plan {
    fn run(
        &self,
        tell: &(impl Fn(News) -> bool + Sync),
        input: &Arc<Input>,
        cancelled: &AtomicBool,
    ) -> Ending {
        if self.is_test {
            return self.run_tests(tell, cancelled);
        }

        let mut listen = |event| {
            tell(News::Trace(event));
        };
        let following = (self.control.is_some() || self.reports.steps).then_some(Following {
            listen: &mut listen,
            limit: if self.reports.steps { PROGRAM_STEPS } else { 0 },
            control: self.control.as_deref(),
        });

        if let Some(stage) = &self.stage {
            return Ending {
                status: Some(stage.run(&self.program, self.folder.clone(), following)),
                ..Ending::default()
            };
        }

        let screen = SystemScreen::default();
        let mut console = DebugConsole {
            tell,
            input: Arc::clone(input),
        };
        let result = clrs_vm::run(
            &self.program,
            Environment {
                folder: self.folder.clone(),
                following: following.map(Following::shortened),
                screen: Some(&screen),
                today: ventanas::today(),
                ..Environment::new(&mut console)
            },
        );

        match result {
            Ok(message) => Ending {
                status: Some(Status::Correct),
                message,
                place: None,
            },
            Err(error) if error.kind == ErrorKind::Cancelled => Ending {
                status: Some(Status::Cancelled),
                ..Ending::default()
            },
            Err(error) => Ending {
                status: Some(if error.exit_code() == 0 {
                    Status::Correct
                } else {
                    Status::Error
                }),
                message: Some(error.report(&self.program)),
                place: error.place,
            },
        }
    }

    fn run_tests(&self, tell: &impl Fn(News) -> bool, cancelled: &AtomicBool) -> Ending {
        let settings = TestSettings {
            folder: self.folder.clone(),
            selection: self.tests.clone(),
            cancelled: Some(cancelled),
            records_steps: self.reports.steps,
            control: self.control.as_deref(),
            screen: Some(&Unseen),
            today: ventanas::today(),
            ..TestSettings::default()
        };
        let mut results = if self.in_terminal {
            Results::in_terminal(&self.name, &self.program)
        } else {
            Results::elsewhere(&self.program, |text| {
                tell(News::Written(format!("{text}\n")));
            })
        };
        let run = run_tests(&self.program, &settings, &mut |event| {
            let news = match event {
                TestEvent::Started { name, case } => {
                    results.begin(name, case);
                    News::TestStarted(name.to_owned(), case.cloned())
                }
                TestEvent::Finished(result) => {
                    results.add(&result);
                    News::TestFinished(Box::new(result))
                }
                TestEvent::Debug(event) => News::Trace(event),
            };

            tell(news);
        });

        match run {
            Ok(run) => {
                let is_correct = results.end(run);

                Ending {
                    status: Some(if run.is_cancelled {
                        Status::Cancelled
                    } else if is_correct {
                        Status::Correct
                    } else {
                        Status::Error
                    }),
                    ..Ending::default()
                }
            }
            Err(error) => Ending {
                status: Some(Status::Error),
                message: Some(error.report(&self.program)),
                place: None,
            },
        }
    }
}

/// La consola de depuración, para un programa que no tiene terminal.
struct DebugConsole<'a, F> {
    tell: &'a F,
    input: Arc<Input>,
}

impl<F: Fn(News) -> bool> DebugConsole<'_, F> {
    fn tell(&self, news: News) -> io::Result<()> {
        if (self.tell)(news) {
            Ok(())
        } else {
            Err(io::ErrorKind::BrokenPipe.into())
        }
    }
}

impl<F: Fn(News) -> bool> Console for DebugConsole<'_, F> {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        self.tell(News::Written(format!("{line}\n")))
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        if self.input.expect(None) {
            self.tell(News::Asked)?;
        }
        Ok(self.input.wait())
    }

    fn poll_line(&mut self, wake: &Waker) -> io::Result<Line> {
        if self.input.expect(Some(wake)) {
            self.tell(News::Asked)?;
        }
        Ok(self.input.take())
    }
}

/// Las líneas que escribe la persona en la consola de depuración.
#[derive(Default)]
pub struct Input {
    state: Mutex<Lines>,
    changed: Condvar,
}

#[derive(Default)]
struct Lines {
    ready: VecDeque<String>,
    /// Si el programa espera alguna.
    is_expected: bool,
    /// Si ya no habrá más.
    is_closed: bool,
    /// Lo que despierta a un programa con ventanas, que mientras tanto las atiende.
    wake: Option<Waker>,
}

impl Input {
    fn lock(&self) -> MutexGuard<'_, Lines> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Si el programa espera una línea.
    pub fn is_expected(&self) -> bool {
        self.lock().is_expected
    }

    /// Le da una línea.
    pub fn give(&self, line: &str) {
        self.change(|lines| {
            lines.ready.push_back(line.to_owned());
            lines.is_expected = false;
        });
    }

    fn close(&self) {
        self.change(|lines| lines.is_closed = true);
    }

    fn change(&self, change: impl FnOnce(&mut Lines)) {
        let mut lines = self.lock();

        change(&mut lines);

        let wake = lines.wake.clone();

        drop(lines);
        self.changed.notify_all();
        if let Some(wake) = wake {
            wake();
        }
    }

    /// El programa empieza a esperar una línea. Dice si no la esperaba ya.
    fn expect(&self, wake: Option<&Waker>) -> bool {
        let mut lines = self.lock();

        lines.wake = wake.cloned();
        lines.ready.is_empty() && !std::mem::replace(&mut lines.is_expected, true)
    }

    fn take(&self) -> Line {
        let mut lines = self.lock();

        match lines.ready.pop_front() {
            Some(line) => Line::Read(Some(line)),
            None if lines.is_closed => Line::Read(None),
            None => Line::Waiting,
        }
    }

    /// Espera una línea. Nada, si ya no habrá más.
    fn wait(&self) -> Option<String> {
        let mut lines = self
            .changed
            .wait_while(self.lock(), |lines| {
                lines.ready.is_empty() && !lines.is_closed
            })
            .unwrap_or_else(PoisonError::into_inner);
        lines.ready.pop_front()
    }
}
