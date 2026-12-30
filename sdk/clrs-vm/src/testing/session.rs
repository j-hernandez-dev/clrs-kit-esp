//! Ejecuta las pruebas de un archivo.
//!
//! Cada caso empieza de cero: se ejecuta el código de fuera de las funciones, se piden los datos a la función `Casos…` y se
//! llama a la prueba con su fila. Si uno no termina a tiempo, o se queda sin memoria, sólo se pierde ése.

use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use std::{io, thread};

use bytecode::{Place, PointId, Program, Test, TextId};
use catalogo::number_text;
use catalogo::testing::title_of;
use catalogo::values::Kind;

use super::watch::{Closing, Watch};
use crate::console::Console;
use crate::error::{ErrorKind, Limit, RuntimeError};
use crate::following::{DebugControl, Following, TEST_STEPS, TraceEvent, TraceStep};
use crate::gui::Screen;
use crate::library::texts::trimmed;
use crate::machine::{Environment, Linked, Machine, Stop};
use crate::show::value_text;
use crate::value::{ArrayRef, Value};

/// Cuánto se conserva de lo que escribe una prueba, en unidades de UTF-16.
const KEPT_OUTPUT: usize = 65_536;

/// Cuántos pasos se guardan de un archivo completo. La mitad se reserva para las pruebas que no pasan, que son las que se
/// quieren revisar.
const KEPT_STEPS: usize = 500_000;
const RESERVED_STEPS: usize = KEPT_STEPS / 2;

/// La semilla de los números al azar: una prueba da siempre lo mismo.
const SEED: u32 = 0;

/// Qué pruebas se ejecutan y con qué límites.
pub struct TestSettings<'a> {
    /// La carpeta de donde parten los archivos que usa el programa. Nada, si es la del proceso.
    pub folder: Option<PathBuf>,
    /// Las pruebas elegidas. Nada, si son todas.
    pub selection: Option<Vec<SelectedTest>>,
    /// Lo que puede tardar cada paso: cargar el programa, pedir los casos o ejecutar uno.
    pub step_limit: Duration,
    /// Lo que pueden tardar todas.
    pub file_limit: Duration,
    /// Quien lo cambie a verdadero, desde otro hilo, detiene las pruebas.
    pub cancelled: Option<&'a AtomicBool>,
    /// Si se guardan los pasos de cada una. Hace falta que el programa se compilara para eso.
    pub records_steps: bool,
    /// Con qué se detienen, si se depuran. Entonces no hay límite de tiempo: una pausa dura lo que quiera quien depura.
    pub control: Option<&'a DebugControl>,
    /// Quien muestra las ventanas de un programa que las usa. Sin nadie, las pruebas las usan sin verlas.
    pub screen: Option<&'a dyn Screen>,
    /// La fecha de hoy: año, mes y día.
    pub today: [i32; 3],
}

impl Default for TestSettings<'_> {
    fn default() -> Self {
        Self {
            folder: None,
            selection: None,
            step_limit: Duration::from_secs(5),
            file_limit: Duration::from_mins(5),
            cancelled: None,
            records_steps: false,
            control: None,
            screen: None,
            today: [2000, 1, 1],
        }
    }
}

/// Una prueba elegida.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelectedTest {
    /// El nombre de su función.
    pub name: String,
    /// Sus casos elegidos, por su posición. Nada, si son todos.
    pub cases: Option<Vec<usize>>,
}

/// Un caso de una prueba que recibe datos.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TestCase {
    /// Su posición en lo que da la función `Casos…`.
    pub index: usize,
    /// Su primer valor. Si se repite, dice cuál es.
    pub name: String,
}

/// Cómo terminó una prueba.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TestStatus {
    /// Se cumplió todo lo que afirma.
    Passed,
    /// No se cumplió algo.
    Failed,
    /// El programa se detuvo por algo que no es una afirmación.
    Errored,
    /// No terminó a tiempo.
    TimedOut,
    /// Llamó a `OmitirPrueba`.
    Skipped,
}

/// Cuántas veces se pasó por un punto del programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PointCount {
    /// Cuál es, en los puntos del programa.
    pub point: PointId,
    /// Las veces que se pasó. En una condición, las que se cumplió.
    pub count: u64,
    /// En una condición, las que no se cumplió.
    pub unmet: u64,
}

/// Los pasos de un caso.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct TestSteps {
    /// Cada uno, en orden.
    pub steps: Vec<TraceStep>,
    /// Si dio más de los que se guardan.
    pub is_truncated: bool,
}

/// Lo que se sabe de un caso cuando termina.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TestResult {
    /// El nombre de su función.
    pub name: String,
    /// El mismo, como se lee.
    pub title: String,
    /// Qué caso es. Nada, si la prueba no recibe datos o no se pudo ejecutar ninguno.
    pub case: Option<TestCase>,
    /// Cómo terminó.
    pub status: TestStatus,
    /// Por qué no pasó. Puede tener varias líneas.
    pub message: Option<String>,
    /// Dónde ocurrió. Si no se sabe, dónde está la prueba. Nada, si pasó.
    pub place: Option<Place>,
    /// Lo que escribió.
    pub output: String,
    /// Lo que tardó.
    pub duration: Duration,
    /// Los puntos por los que pasó. Nada, si no llegó a terminar.
    pub coverage: Option<Vec<PointCount>>,
    /// Sus pasos, si se pidieron. Nada tampoco si las anteriores ya dieron demasiados.
    pub steps: Option<TestSteps>,
}

/// Lo que va pasando.
#[derive(Debug)]
pub enum TestEvent<'a> {
    /// Empieza un caso.
    Started {
        /// El nombre de su función.
        name: &'a str,
        /// Qué caso es, si la prueba recibe datos.
        case: Option<&'a TestCase>,
    },
    /// Terminó uno.
    Finished(TestResult),
    /// El caso se detuvo, siguió o escribió algo. Sólo al depurar.
    Debug(TraceEvent),
}

/// Cómo terminaron todas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TestRun {
    /// Si alguien las canceló antes de la última.
    pub is_cancelled: bool,
    /// Lo que tardaron.
    pub duration: Duration,
}

/// Ejecuta las pruebas de un programa compilado para probarlo, y avisa de cada una en cuanto termina. Sólo falla si el
/// programa está dañado.
pub fn run_tests(
    program: &Program,
    settings: &TestSettings<'_>,
    listen: &mut dyn FnMut(TestEvent<'_>),
) -> Result<TestRun, RuntimeError> {
    let program = Linked::new(program)?;
    let watch = Watch::default();

    Ok(thread::scope(|scope| {
        let closing = Closing(&watch);

        scope.spawn(|| watch.run());

        let run = Session {
            program,
            settings,
            watch: &watch,
            started: Instant::now(),
            listen: RefCell::new(listen),
            available_steps: Cell::new(KEPT_STEPS),
            is_terminated: Cell::new(false),
        }
        .run();

        drop(closing);
        run
    }))
}

/// Nadie ve lo que escribe una prueba, ni le puede dar datos.
struct NoConsole;

impl Console for NoConsole {
    fn write_line(&mut self, _: &str) -> io::Result<()> {
        Ok(())
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(None)
    }
}

struct Session<'a, 'p> {
    program: Linked<'p>,
    settings: &'a TestSettings<'a>,
    watch: &'a Watch,
    started: Instant,
    listen: RefCell<&'a mut dyn FnMut(TestEvent<'_>)>,
    /// Cuántos pasos se pueden guardar todavía.
    available_steps: Cell<usize>,
    /// Si quien depura pidió terminar.
    is_terminated: Cell<bool>,
}

/// Una prueba que falta.
struct Pending<'p> {
    /// Cuál es.
    index: usize,
    test: &'p Test,
    name: &'p str,
    /// Sus casos elegidos. Nada, si son todos.
    cases: Option<Vec<usize>>,
}

/// Cómo terminó un caso.
struct Outcome {
    status: TestStatus,
    message: Option<String>,
    /// Nada, si no se sabe.
    place: Option<Place>,
    output: String,
    duration: Duration,
    coverage: Option<Vec<PointCount>>,
    /// Si hubo que detenerlo.
    is_interrupted: bool,
    steps: Option<TestSteps>,
}

/// Qué hacer después de un caso.
enum Next {
    /// Sigue con el siguiente de la misma prueba, si tiene esa cantidad.
    Case(usize),
    /// No se puede ejecutar ninguno de los que faltan de esta prueba.
    Test,
    /// No se puede cargar el programa: ninguna de las que faltan se puede ejecutar.
    Nothing(Outcome),
}

impl Outcome {
    /// Uno que no pasó, sin nada más que decir.
    fn problem(status: TestStatus, message: String) -> Self {
        Self {
            status,
            message: Some(message),
            place: None,
            output: String::new(),
            duration: Duration::ZERO,
            coverage: None,
            is_interrupted: false,
            steps: None,
        }
    }

    fn errored(message: String) -> Self {
        Self::problem(TestStatus::Errored, message)
    }
}

impl<'p> Session<'_, 'p> {
    fn run(self) -> TestRun {
        let mut pending = self.select();
        let mut is_cancelled = false;

        pending.reverse();
        'tests: while let Some(test) = pending.last() {
            let mut position = 0;
            let mut total = 1;

            while position < total {
                if self.is_cancelled() {
                    is_cancelled = true;
                    break 'tests;
                }
                if self.settings.control.is_none()
                    && self.started.elapsed() > self.settings.file_limit
                {
                    let message = format!(
                        "No se ejecutó: las pruebas de este archivo superaron {} minutos.",
                        number_text(self.settings.file_limit.as_secs_f64() / 60.0)
                    );

                    self.fail_all(&mut pending, &Outcome::errored(message));
                    break 'tests;
                }
                match self.run_case(test, position) {
                    Next::Case(count) => total = count,
                    Next::Test => break,
                    // Lo que falla porque alguien lo canceló no es un resultado.
                    Next::Nothing(_) if self.is_cancelled() => {}
                    Next::Nothing(outcome) => {
                        self.fail_all(&mut pending, &outcome);
                        break 'tests;
                    }
                }
                if !self.is_cancelled() {
                    position += 1;
                }
            }
            pending.pop();
        }

        TestRun {
            is_cancelled,
            duration: self.started.elapsed(),
        }
    }

    fn select(&self) -> Vec<Pending<'p>> {
        let program = self.program.program();

        program
            .tests
            .iter()
            .enumerate()
            .filter_map(|(index, test)| {
                let name = &*program.texts[test.name.0 as usize];
                let mut cases = None;

                if let Some(selection) = &self.settings.selection {
                    let chosen = selection.iter().rfind(|chosen| chosen.name == name)?;

                    // Elegir los casos sólo tiene sentido si la prueba los recibe.
                    if test.cases.is_some() {
                        cases.clone_from(&chosen.cases);
                    }
                }
                if let Some(cases) = &mut cases {
                    cases.sort_unstable();
                    if cases.is_empty() {
                        return None;
                    }
                }
                Some(Pending {
                    index,
                    test,
                    name,
                    cases,
                })
            })
            .collect()
    }

    fn is_cancelled(&self) -> bool {
        self.is_terminated.get()
            || self
                .settings
                .cancelled
                .is_some_and(|cancelled| cancelled.load(Ordering::Relaxed))
    }

    // ---- Un caso

    fn run_case(&self, pending: &Pending<'p>, position: usize) -> Next {
        let log = RefCell::new(TestSteps::default());
        let next = self.follow_case(pending, position, &log);

        match next {
            Next::Nothing(outcome) => {
                let steps = self.take_steps(&log, outcome.status);

                Next::Nothing(Outcome { steps, ..outcome })
            }
            next => next,
        }
    }

    /// Los pasos de lo que acaba de terminar. Nada, si no se piden o ya son demasiados.
    fn take_steps(&self, log: &RefCell<TestSteps>, status: TestStatus) -> Option<TestSteps> {
        let steps = log.take();
        let is_correct = matches!(status, TestStatus::Passed | TestStatus::Skipped);
        let count = steps.steps.len();
        let reserved = if is_correct { RESERVED_STEPS } else { 0 };

        let available = self.available_steps.get();

        if !self.settings.records_steps || count + reserved > available {
            return None;
        }
        self.available_steps.set(available - count);
        Some(steps)
    }

    /// Lo que pasa mientras se ejecuta un caso.
    fn hear(&self, event: TraceEvent, log: &RefCell<TestSteps>) {
        match event {
            TraceEvent::Step(step) => log.borrow_mut().steps.push(step),
            TraceEvent::Truncated => log.borrow_mut().is_truncated = true,
            event => (self.listen.borrow_mut())(TestEvent::Debug(event)),
        }
    }

    /// Empieza el plazo de un paso.
    fn start_watch(&self) {
        if self.settings.control.is_none() {
            self.watch.start(self.settings.step_limit);
        }
    }

    fn follow_case(
        &self,
        pending: &Pending<'p>,
        position: usize,
        log: &RefCell<TestSteps>,
    ) -> Next {
        let mut console = NoConsole;
        let mut listen = |event| self.hear(event, log);
        let is_followed = self.settings.records_steps || self.settings.control.is_some();
        let machine = Machine::new(
            &self.program,
            Environment {
                console: &mut console,
                folder: self.settings.folder.clone(),
                seed: Some(SEED),
                following: is_followed.then_some(Following {
                    listen: &mut listen,
                    limit: TEST_STEPS,
                    control: self.settings.control,
                }),
                screen: self.settings.screen,
                today: self.settings.today,
            },
            Stop {
                expired: Some(self.watch.expired()),
                cancelled: self.settings.cancelled,
            },
        );

        let mut machine = match machine {
            Ok(machine) => machine,
            Err(error) => return Next::Nothing(self.explain_load(error)),
        };

        self.start_watch();

        let functions = match machine.run_main() {
            Ok(value) => value,
            Err(error) => return Next::Nothing(self.explain_load(error)),
        };
        let function = |machine: &Machine<'_>, place: usize| match functions {
            Value::Array(functions) => machine
                .heap
                .array(functions)
                .get(pending.index * 2 + place)
                .or_null()
                .value(),
            _ => Value::Null,
        };
        let target = function(&machine, 0);
        let source = function(&machine, 1);

        // Hacen falta hasta el final, y ya no las guarda ninguna variable.
        machine.keep(functions);

        let mut arguments = Vec::new();
        let mut case = None;
        let mut total = 1;
        let mut problem = None;

        if let Some(cases) = pending.test.cases {
            let rows = match self.read_rows(&mut machine, pending, cases, source) {
                Ok(rows) => rows,
                Err(outcome) => {
                    let steps = self.take_steps(log, outcome.status);

                    self.publish(pending.index, None, Outcome { steps, ..*outcome });
                    return Next::Test;
                }
            };
            let count = machine.heap.array(rows).len();
            let index = pending
                .cases
                .as_ref()
                .map_or(position, |cases| cases[position]);

            total = pending.cases.as_ref().map_or(count, Vec::len);
            case = Some(TestCase {
                index,
                name: if index < count {
                    name_row(&mut machine, rows, index)
                } else {
                    format!("posición {index}")
                },
            });
            match self.read_row(&mut machine, pending, self.program.text(cases), rows, index) {
                Ok(row) => arguments = row,
                Err(message) => problem = Some(Outcome::errored(message)),
            }
        }

        (self.listen.borrow_mut())(TestEvent::Started {
            name: pending.name,
            case: case.as_ref(),
        });
        machine.testing.start();
        if let Some(follower) = &mut machine.follower {
            *log.borrow_mut() = TestSteps::default();
            follower.restart();
        }
        machine.testing.echoes = self.settings.control.is_some();

        let started = Instant::now();
        let outcome =
            problem.unwrap_or_else(|| self.call_test(&mut machine, pending, target, &arguments));
        let duration = started.elapsed();
        let mut outcome = Outcome {
            duration,
            ..outcome
        };

        // De una que hubo que detener no se sabe hasta dónde llegó.
        if !outcome.is_interrupted {
            outcome.output = machine.testing.output_text(KEPT_OUTPUT, &mut machine.heap);
            outcome.coverage = Some(machine.coverage());
        }
        outcome.steps = self.take_steps(log, outcome.status);
        self.publish(pending.index, case, outcome);
        Next::Case(total)
    }

    /// Llama a la función de una prueba con los datos de un caso.
    fn call_test(
        &self,
        machine: &mut Machine<'_>,
        pending: &Pending<'_>,
        target: Value,
        arguments: &[Value],
    ) -> Outcome {
        self.start_watch();

        let result = machine.call(pending.test.name, target, arguments);

        self.watch.finish();
        match result {
            Ok(_) => Outcome {
                message: None,
                ..Outcome::problem(TestStatus::Passed, String::new())
            },
            Err(error) => match self.explain_interruption(&error) {
                Some((status, reason)) => Outcome {
                    is_interrupted: true,
                    ..Outcome::problem(status, format!("La prueba {reason}"))
                },
                None => Outcome {
                    place: error.place,
                    ..Outcome::problem(status_of(error.kind), error.message)
                },
            },
        }
    }

    /// Las filas con los datos de una prueba, o por qué no se pueden usar.
    fn read_rows(
        &self,
        machine: &mut Machine<'_>,
        pending: &Pending<'_>,
        function: TextId,
        source: Value,
    ) -> Result<ArrayRef, Box<Outcome>> {
        let cases = self.program.text(function);

        if source == Value::Null {
            return Err(Box::new(Outcome::errored(format!(
                "«{}» tiene parámetros, y falta la función «{cases}» que retorna sus casos.",
                pending.name
            ))));
        }

        self.start_watch();

        let rows = machine.call(function, source, &[]).map_err(|error| {
            if let Some((status, reason)) = self.explain_interruption(&error) {
                return Box::new(Outcome::problem(
                    status,
                    format!("«{cases}», que da los casos, {reason}"),
                ));
            }
            Box::new(Outcome {
                place: error.place,
                ..Outcome::errored(introduce(
                    &format!("«{cases}» no pudo dar los casos."),
                    &error.message,
                ))
            })
        })?;
        let Value::Array(rows) = rows else {
            return Err(Box::new(Outcome::errored(format!(
                "«{cases}» debe retornar un arreglo con una fila por cada caso, y retornó {}.",
                rows.kind().describe()
            ))));
        };

        if machine.heap.array(rows).len() == 0 {
            return Err(Box::new(Outcome::errored(format!(
                "«{cases}» no retornó ningún caso para «{}».",
                pending.name
            ))));
        }
        Ok(rows)
    }

    /// Los datos de un caso, o por qué no se puede ejecutar.
    fn read_row(
        &self,
        machine: &mut Machine<'_>,
        pending: &Pending<'_>,
        cases: &str,
        rows: ArrayRef,
        index: usize,
    ) -> Result<Vec<Value>, String> {
        let count = machine.heap.array(rows).len();

        if index >= count {
            return Err(format!(
                "«{cases}» ya no retorna este caso: ahora son {count}."
            ));
        }

        let row = machine.values().item(rows, index);
        let Value::Array(items) = row else {
            return Err(format!(
                "La posición {index} de «{cases}» debe ser una fila con los valores de un caso, y es {}.",
                row.kind().describe()
            ));
        };
        let expected = pending.test.parameters as usize;
        let received = machine.heap.array(items).len();

        if received != expected {
            return Err(format!(
                "«{}» recibe {expected} {}, y la fila de la posición {index} de «{cases}» tiene {received}: {}.",
                pending.name,
                if expected == 1 { "valor" } else { "valores" },
                machine.values().describe(row)
            ));
        }

        let values = machine.values();

        Ok((0..received)
            .map(|index| values.item(items, index))
            .collect())
    }

    // ---- Resultados

    /// Por qué no se puede cargar el programa.
    fn explain_load(&self, error: RuntimeError) -> Outcome {
        if let Some((status, reason)) = self.explain_interruption(&error) {
            return Outcome::problem(
                status,
                format!(
                    "El código escrito fuera de las funciones, que se ejecuta al cargar el archivo, {reason}"
                ),
            );
        }
        Outcome {
            place: error.place,
            ..Outcome::errored(introduce("No se pudo cargar el programa.", &error.message))
        }
    }

    /// Qué pasó, si hubo que detener el programa.
    fn explain_interruption(&self, error: &RuntimeError) -> Option<(TestStatus, String)> {
        match error.kind {
            ErrorKind::Exhausted(Limit::Time) => {
                let seconds = self.settings.step_limit.as_secs_f64();

                Some((
                    TestStatus::TimedOut,
                    format!(
                        "superó {} {} y se detuvo. Revisa si hay un ciclo que no termina.",
                        number_text(seconds),
                        if self.settings.step_limit == Duration::from_secs(1) {
                            "segundo"
                        } else {
                            "segundos"
                        }
                    ),
                ))
            }
            ErrorKind::Exhausted(Limit::Memory) => Some((
                TestStatus::Errored,
                "agotó la memoria. Revisa si hay un arreglo que crece sin parar.".to_owned(),
            )),
            ErrorKind::Cancelled => {
                self.is_terminated.set(true);
                Some((TestStatus::Errored, "se canceló.".to_owned()))
            }
            _ => None,
        }
    }

    /// Ninguna de las que faltan se puede ejecutar, y por lo mismo.
    fn fail_all(&self, pending: &mut Vec<Pending<'p>>, outcome: &Outcome) {
        while let Some(test) = pending.pop() {
            self.publish(
                test.index,
                None,
                Outcome {
                    place: outcome.place,
                    steps: outcome.steps.clone(),
                    ..Outcome::problem(outcome.status, outcome.message.clone().unwrap_or_default())
                },
            );
        }
    }

    fn publish(&self, index: usize, case: Option<TestCase>, outcome: Outcome) {
        if self.is_cancelled() {
            return;
        }

        let test = &self.program.program().tests[index];
        let name = self.program.text(test.name);

        (self.listen.borrow_mut())(TestEvent::Finished(TestResult {
            name: name.to_owned(),
            title: title_of(name),
            case,
            status: outcome.status,
            message: outcome.message,
            place: (outcome.status != TestStatus::Passed)
                .then(|| outcome.place.unwrap_or(test.place)),
            output: outcome.output,
            duration: outcome.duration,
            coverage: outcome.coverage,
            steps: outcome.steps,
        }));
    }
}

const fn status_of(kind: ErrorKind) -> TestStatus {
    match kind {
        ErrorKind::Failed(_) => TestStatus::Failed,
        ErrorKind::Skipped => TestStatus::Skipped,
        ErrorKind::Exhausted(Limit::Time) => TestStatus::TimedOut,
        ErrorKind::Error | ErrorKind::Exhausted(_) | ErrorKind::Cancelled => TestStatus::Errored,
    }
}

/// Lo que va antes de un mensaje. Si tiene varias líneas, empieza en la suya para no perder la alineación.
fn introduce(start: &str, message: &str) -> String {
    let separator = if message.contains('\n') { '\n' } else { ' ' };

    format!("{start}{separator}{message}")
}

/// El nombre de una fila: su primer valor, y si se repite, cuál es.
fn name_row(machine: &mut Machine<'_>, rows: ArrayRef, index: usize) -> String {
    let mut name_of = |position: usize| {
        let mut values = machine.values();
        let first = match values.item(rows, position) {
            Value::Array(row) if values.heap.array(row).len() > 0 => Some(values.item(row, 0)),
            _ => None,
        };
        let text = match first {
            Some(Value::Text(text)) => {
                let mut content = String::new();

                trimmed(values.heap.units(text)).push_to(&mut content);
                content
            }
            // De un puntero basta su dirección.
            Some(first) if first.kind() == Kind::Pointer => {
                value_text(values.heap, values.program, first)
            }
            Some(first) => values.describe(first),
            None => String::new(),
        };

        if text.is_empty() {
            format!("posición {position}")
        } else {
            text
        }
    };
    let name = name_of(index);
    let repeated = (0..index)
        .filter(|&previous| name_of(previous) == name)
        .count()
        + 1;

    if repeated == 1 {
        name
    } else {
        format!("{name} ({repeated})")
    }
}
