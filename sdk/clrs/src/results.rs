//! Los resultados de unas pruebas, según terminan, y al final un resumen. De las que pasan sólo se ve el nombre.

use std::io::{self, IsTerminal, Write};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use bytecode::{Place, Program};
use catalogo::testing::title_of;
use clrs_vm::{TestCase, TestResult, TestRun, TestStatus};

use crate::style::Style;

/// Cuántas líneas se ven de lo que escribió una prueba que no pasa.
const OUTPUT_LINES: usize = 20;

/// Cómo se cuenta cada resultado en el resumen, y en qué orden.
const COUNTS: [(TestStatus, &str, &str); 5] = [
    (TestStatus::Failed, "falló", "fallaron"),
    (TestStatus::Errored, "tuvo un error", "tuvieron errores"),
    (
        TestStatus::TimedOut,
        "agotó el tiempo",
        "agotaron el tiempo",
    ),
    (TestStatus::Passed, "pasó", "pasaron"),
    (TestStatus::Skipped, "omitida", "omitidas"),
];

/// Lo que se va viendo de unas pruebas.
pub struct Results<'p> {
    program: &'p Program,
    style: Style,
    /// Quien enseña cada línea.
    show: Box<dyn FnMut(&str) + 'p>,
    /// Lo que se ve de la prueba en marcha. Nada, si no es en una terminal.
    activity: Option<Activity>,
    statuses: Vec<TestStatus>,
    /// El mensaje y el lugar de la última.
    previous: (Option<String>, Option<Place>),
}

impl<'p> Results<'p> {
    /// En la terminal. Empieza por decir de qué archivo son.
    pub fn in_terminal(file: &str, program: &'p Program) -> Self {
        let style = Style::output();

        println!("\n{}\n", style.header("Pruebas CLRS", file));
        Self {
            style,
            activity: Some(Activity::default()),
            ..Self::elsewhere(program, |line| println!("{line}"))
        }
    }

    /// En otro sitio, sin colores.
    pub fn elsewhere(program: &'p Program, show: impl FnMut(&str) + 'p) -> Self {
        Self {
            program,
            style: Style::plain(),
            show: Box::new(show),
            activity: None,
            statuses: Vec::new(),
            previous: (None, None),
        }
    }

    /// Empieza una prueba.
    pub fn begin(&mut self, name: &str, case: Option<&TestCase>) {
        if let Some(activity) = &mut self.activity {
            activity.begin(name_of(&title_of(name), case));
        }
    }

    /// Terminó una prueba.
    pub fn add(&mut self, result: &TestResult) {
        let name = name_of(&result.title, result.case.as_ref());
        let message = result.message.as_deref().unwrap_or_default();
        let text = match result.status {
            TestStatus::Passed => self.style.success(&name),
            TestStatus::Skipped if message.is_empty() => {
                self.style.skipped(&format!("{name} — omitida"))
            }
            TestStatus::Skipped => self.style.skipped(&format!("{name} — omitida: {message}")),
            status => {
                // El símbolo no basta para distinguirlas.
                let suffix = match status {
                    TestStatus::Errored => " — error",
                    TestStatus::TimedOut => " — tiempo agotado",
                    _ => "",
                };
                let lines: Vec<_> = std::iter::once(self.style.error(&format!("{name}{suffix}")))
                    .chain(
                        self.describe_failure(result)
                            .iter()
                            .map(|line| format!("    {line}").trim_end().to_owned()),
                    )
                    .collect();

                lines.join("\n")
            }
        };

        self.end_activity();
        (self.show)(&text);
        self.statuses.push(result.status);
        self.previous = (result.message.clone(), result.place);
    }

    /// Enseña el resumen. Dice si todo salió bien; un archivo sin pruebas no cuenta como tal.
    pub fn end(&mut self, run: TestRun) -> bool {
        self.end_activity();

        let summary = summarize(&self.statuses);
        let is_correct = !run.is_cancelled
            && !self.statuses.is_empty()
            && self
                .statuses
                .iter()
                .all(|status| matches!(status, TestStatus::Passed | TestStatus::Skipped));
        let conclusion = if run.is_cancelled && summary.is_empty() {
            self.style.cancellation("Cancelado")
        } else if run.is_cancelled {
            self.style.cancellation(&format!("Cancelado: {summary}"))
        } else if self.statuses.is_empty() {
            self.style.warning(catalogo::testing::NO_TESTS)
        } else if is_correct {
            self.style.success(&summary)
        } else {
            self.style.error(&summary)
        };

        let text = format!(
            "\n{}\n{conclusion}\n{}\n",
            self.style.separator(),
            self.style.time(run.duration)
        );

        (self.show)(&text);
        is_correct
    }

    fn end_activity(&self) {
        if let Some(activity) = &self.activity {
            activity.end();
        }
    }

    fn describe_failure(&self, result: &TestResult) -> Vec<String> {
        let start = |place: Place| (place.file, place.start_line, place.start_column);
        let is_same = self.previous.0.is_some()
            && self.previous.0 == result.message
            && self.previous.1.map(start) == result.place.map(start);

        // Si el archivo no se pudo cargar, todas sus pruebas fallan por lo mismo.
        if is_same {
            return vec!["Por la misma causa.".to_owned()];
        }

        let mut lines: Vec<_> = result
            .message
            .iter()
            .flat_map(|message| message.split('\n'))
            .map(str::to_owned)
            .collect();

        lines.extend(
            result
                .place
                .map(|place| self.style.soft(&self.describe_place(place))),
        );
        // Lo que escribió ayuda a entender por qué falló.
        if !result.output.is_empty() {
            let output: Vec<_> = result.output.split('\n').collect();
            let hidden = output.len().saturating_sub(OUTPUT_LINES);
            let shown = if hidden > 1 {
                OUTPUT_LINES
            } else {
                output.len()
            };

            lines.push("Escribió:".to_owned());
            lines.extend(output[..shown].iter().map(|line| format!("  {line}")));
            if hidden > 1 {
                lines.push(format!("  … {hidden} líneas más"));
            }
        }
        lines
    }

    /// El archivo sólo se nombra si es otro.
    fn describe_place(&self, place: Place) -> String {
        let position = format!("ínea {}, columna {}", place.start_line, place.start_column);

        match self.program.files.get(place.file as usize) {
            Some(file) if place.file > 0 => format!("Archivo {file}, l{position}"),
            _ => format!("L{position}"),
        }
    }
}

fn name_of(title: &str, case: Option<&TestCase>) -> String {
    case.map_or_else(
        || title.to_owned(),
        |case| format!("{title} · {}", case.name),
    )
}

/// «1 falló, 4 pasaron y 1 omitida»
fn summarize(statuses: &[TestStatus]) -> String {
    let parts: Vec<_> = COUNTS
        .iter()
        .filter_map(|(status, one, many)| {
            let count = statuses.iter().filter(|own| *own == status).count();

            (count > 0).then(|| format!("{count} {}", if count == 1 { one } else { many }))
        })
        .collect();

    match parts.split_last() {
        Some((last, [])) => last.clone(),
        Some((last, rest)) => format!("{} y {last}", rest.join(", ")),
        None => String::new(),
    }
}

/// Si una prueba tarda, se ve cuál es. Sólo en una terminal, donde se puede borrar después.
#[derive(Default)]
struct Activity(Option<Arc<Watched>>);

#[derive(Default)]
struct Watched {
    current: Mutex<Current>,
    changed: Condvar,
}

#[derive(Default)]
struct Current {
    /// Cuál se está ejecutando.
    name: Option<String>,
    /// Cuántas van. Distingue dos que se llaman igual.
    turn: usize,
    is_shown: bool,
}

/// Borra la línea en la que está el cursor.
const CLEAR_LINE: &str = "\r\x1b[2K";

impl Activity {
    fn begin(&mut self, name: String) {
        if !io::stdout().is_terminal() {
            return;
        }

        let watched = self.0.get_or_insert_with(|| {
            let watched = Arc::<Watched>::default();
            let own = Arc::clone(&watched);

            // Sin este hilo, sólo se deja de ver cuál tarda.
            let _ = thread::Builder::new()
                .name("actividad".to_owned())
                .spawn(move || own.watch());
            watched
        });
        let mut current = watched.lock();

        current.name = Some(name);
        current.turn += 1;
        watched.changed.notify_one();
    }

    /// Terminó, y se va a escribir otra cosa en su línea.
    fn end(&self) {
        if let Some(watched) = &self.0 {
            let mut current = watched.lock();

            current.name = None;
            if std::mem::take(&mut current.is_shown) {
                print!("{CLEAR_LINE}");
            }
        }
    }
}

impl Watched {
    fn lock(&self) -> MutexGuard<'_, Current> {
        self.current.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn watch(&self) {
        // Una prueba rápida no necesita anunciarse.
        const DELAY: Duration = Duration::from_millis(300);
        /// Lo que cabe en una línea de cualquier terminal.
        const WIDTH: usize = 56;

        let mut current = self.lock();

        loop {
            current = self
                .changed
                .wait_while(current, |current| {
                    current.name.is_none() || current.is_shown
                })
                .unwrap_or_else(PoisonError::into_inner);

            let turn = current.turn;

            current = self
                .changed
                .wait_timeout_while(current, DELAY, |current| current.turn == turn)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
            if current.turn == turn
                && let Some(name) = &current.name
            {
                let mut shown: String = name.chars().take(WIDTH).collect();

                if shown.len() < name.len() {
                    shown.push('…');
                }
                print!(
                    "{CLEAR_LINE}{}",
                    Style::output().soft(&format!("… {shown}"))
                );
                let _ = io::stdout().flush();
                current.is_shown = true;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_summary_joins_its_parts() {
        use TestStatus::{Errored, Failed, Passed, Skipped};

        assert_eq!(summarize(&[]), "");
        assert_eq!(summarize(&[Passed]), "1 pasó");
        assert_eq!(summarize(&[Passed, Passed, Failed]), "1 falló y 2 pasaron");
        assert_eq!(
            summarize(&[Passed, Skipped, Failed, Errored, Errored]),
            "1 falló, 2 tuvieron errores, 1 pasó y 1 omitida"
        );
    }
}
