//! Compara el SDK con CLRS 3.0.0.
//!
//! `casos/` guarda programas y lo que hizo con ellos la 3.0.0: el árbol, los errores y el resultado
//! de ejecutarlos. El formato se explica en `docs/sdk/programas-de-referencia.md`.

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fmt::{self, Display};
use std::fs;
use std::io;
use std::panic;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

pub mod components;
mod errors;
mod execution;
mod following;
mod measuring;
mod testing;
mod windows;

use clrs::json::{Kind, Value};
use clrs::{json, tree};
use clrsc::Sources;
pub use execution::show_steps;
use following::Session;
pub use measuring::measure;
pub use windows::{Person, Played, follow_script, play, play_in};

/// Un programa, con todo lo que hace falta para analizarlo y ejecutarlo.
#[derive(Debug)]
pub struct Program<'a> {
    /// Ruta y texto de cada archivo. El primero es el que se analiza y se ejecuta.
    pub files: Vec<(Cow<'a, str>, Cow<'a, str>)>,
    /// Si son unas líneas de un programa, con la sangría que tenían en él.
    pub is_fragment: bool,
    /// Lo que recibe por su entrada, que después se cierra.
    pub input: Cow<'a, str>,
    /// Lo que pide quien lo depura.
    pub session: Option<Session>,
}

/// Cada resultado que se compara.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Aspect {
    /// El árbol del programa.
    Tree,
    /// Los errores que se encuentran antes de ejecutarlo.
    Errors,
    /// Lo que escribe, el error con el que se detiene y su código de salida.
    Run,
    /// Por dónde pasa al ejecutarse.
    Steps,
    /// Dónde se detiene al depurarlo, y qué se ve entonces.
    Stops,
    /// Cómo termina cada una de sus pruebas y por dónde pasa, si su archivo es de pruebas.
    Tests,
}

impl Aspect {
    /// Todos, en el orden en que se obtienen.
    pub const ALL: [Self; 6] = [
        Self::Tree,
        Self::Errors,
        Self::Run,
        Self::Steps,
        Self::Stops,
        Self::Tests,
    ];

    /// Su clave en un caso y en la respuesta del SDK.
    pub const fn key(self) -> &'static str {
        match self {
            Self::Tree => "tree",
            Self::Errors => "errors",
            Self::Run => "run",
            Self::Steps => "steps",
            Self::Stops => "stops",
            Self::Tests => "tests",
        }
    }

    /// Si ocupa mucho más que su programa. Entonces, de lo que dio la 3.0.0 sólo se guarda la huella.
    const fn is_long(self) -> bool {
        matches!(self, Self::Tree | Self::Steps | Self::Stops)
    }
}

impl Display for Aspect {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.pad(match self {
            Self::Tree => "árbol",
            Self::Errors => "errores",
            Self::Run => "ejecución",
            Self::Steps => "pasos",
            Self::Stops => "paradas",
            Self::Tests => "pruebas",
        })
    }
}

/// Lo que ya debe coincidir en todos los casos de un grupo. Crece con cada bloque del plan.
const FINISHED: &[(Aspect, &[&str])] = &[
    (
        Aspect::Tree,
        &[
            "gui", "incluir", "lenguaje", "mem", "sintaxis", "std", "tst",
        ],
    ),
    (
        Aspect::Errors,
        &[
            "gui", "incluir", "lenguaje", "mem", "sintaxis", "std", "tst",
        ],
    ),
    (Aspect::Run, &["incluir", "lenguaje", "mem", "std", "tst"]),
    (Aspect::Steps, &["incluir", "lenguaje", "mem", "std", "tst"]),
    (Aspect::Stops, &["incluir", "lenguaje", "mem", "std", "tst"]),
    (Aspect::Tests, &["incluir", "tst"]),
];

/// Lo que da el SDK con un programa: el JSON de cada resultado, o nada si todavía no sabe obtenerlo.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Results(BTreeMap<Aspect, String>);

impl Results {
    /// Añade un resultado, ya en JSON.
    pub fn set(&mut self, aspect: Aspect, json: String) {
        self.0.insert(aspect, json);
    }

    /// Los resultados que hay, en un objeto de JSON. Cada uno va como texto, para compararlo tal cual.
    pub fn to_json(&self) -> String {
        let entries: Vec<_> = self
            .0
            .iter()
            .map(|(aspect, json)| format!("\"{}\":{}", aspect.key(), json::quote(json)))
            .collect();

        format!("{{{}}}", entries.join(","))
    }
}

/// Los archivos de un caso, por su ruta.
struct Files<'a>(&'a [(Cow<'a, str>, Cow<'a, str>)]);

impl Sources for Files<'_> {
    fn find(&self, path: &str) -> Option<String> {
        self.0
            .iter()
            .any(|(known, _)| known == path)
            .then(|| path.to_owned())
    }

    fn read(&self, path: &str) -> io::Result<String> {
        self.0
            .iter()
            .find(|(known, _)| known == path)
            .map(|(_, source)| source.to_string())
            .ok_or_else(|| io::ErrorKind::NotFound.into())
    }
}

/// Lo que hace el SDK con un programa. Cada bloque del plan añade aquí su parte. `is_run`: si también se ejecuta.
pub fn evaluate(program: &Program<'_>, is_run: bool) -> Results {
    let mut results = Results::default();
    let (path, source) = &program.files[0];
    let (tree, errors) = if program.is_fragment {
        // Sus nombres pueden venir de las líneas que faltan.
        match clrsc::read_fragment(source) {
            Ok(file) => (Some(tree::file_json(&file, &[])), Vec::new()),
            Err(error) => (None, vec![error]),
        }
    } else {
        let analysis = clrsc::analyze(path, source, &Files(&program.files));
        let paths = analysis.program.as_ref().map(tree::paths_of);

        let mut results = Results(BTreeMap::from([
            (
                Aspect::Tree,
                analysis
                    .program
                    .as_ref()
                    .map_or_else(|| "null".to_owned(), tree::program_json),
            ),
            (
                Aspect::Errors,
                errors::errors_json(&analysis.errors, &paths.unwrap_or_default()),
            ),
        ]));

        if is_run {
            let stops = program
                .session
                .as_ref()
                .and_then(|session| following::stops_json(program, session));

            for (aspect, json) in [
                (Aspect::Run, execution::run_json(program)),
                (Aspect::Steps, following::steps_json(program)),
                (Aspect::Stops, stops),
            ] {
                if let Some(json) = json {
                    results.set(aspect, json);
                }
            }
        }
        if let Some(tests) = testing::tests_json(program) {
            results.set(Aspect::Tests, tests);
        }
        return results;
    };

    results.set(Aspect::Tree, tree.unwrap_or_else(|| "null".to_owned()));
    results.set(Aspect::Errors, errors::errors_json(&errors, &[]));
    results
}

/// Un programa y lo que hizo con él la 3.0.0.
#[derive(Debug)]
pub struct Case<'a> {
    /// Su nombre, único entre todos los casos.
    pub id: Cow<'a, str>,
    /// El programa.
    pub program: Program<'a>,
    expected: Value<'a>,
}

/// Cómo salió una comparación.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Los dos dan lo mismo.
    Equal,
    /// El SDK todavía no obtiene este resultado.
    Pending,
    /// Lo que dio cada uno, desde poco antes de la primera diferencia.
    Different {
        /// Lo que dio la 3.0.0.
        expected: String,
        /// Lo que dio el SDK.
        actual: String,
    },
}

impl<'a> Case<'a> {
    /// Lee un caso de una línea de JSON.
    pub fn read(line: &'a str) -> Result<Self, String> {
        let value = json::parse(line)?;
        let text = |key: &str| match value.get(key).map(|value| &value.kind) {
            Some(Kind::Text(text)) => Ok(text.clone()),
            Some(_) => Err(format!("«{key}» no es un texto")),
            None => Ok(Cow::Borrowed("")),
        };
        let Some(Kind::Object(files)) = value.get("files").map(|files| &files.kind) else {
            return Err("faltan los archivos del programa".to_owned());
        };
        let files = files
            .iter()
            .map(|(path, source)| match &source.kind {
                Kind::Text(source) => Ok((path.clone(), source.clone())),
                _ => Err(format!("«{path}» no es un texto")),
            })
            .collect::<Result<Vec<_>, _>>()?;

        if files.is_empty() {
            return Err("faltan los archivos del programa".to_owned());
        }

        Ok(Self {
            id: text("id")?,
            program: Program {
                files,
                is_fragment: value.get("fragment").is_some_and(|flag| flag.raw == "true"),
                input: text("input")?,
                session: value.get("debug").map(Session::read).transpose()?,
            },
            expected: value,
        })
    }

    /// Los resultados que se guardaron de la 3.0.0. No todos los programas se ejecutan.
    pub fn aspects(&self) -> impl Iterator<Item = Aspect> {
        Aspect::ALL
            .into_iter()
            .filter(|aspect| self.expected.get(aspect.key()).is_some())
    }

    /// Lo que hace el SDK con el programa. Si la 3.0.0 no guardó qué pasa al ejecutarlo, puede no terminar nunca.
    pub fn evaluate(&self) -> Results {
        let is_new = self.aspects().next().is_none();

        evaluate(
            &self.program,
            is_new || self.aspects().any(|aspect| aspect == Aspect::Run),
        )
    }

    /// Compara un resultado del SDK con el que se guardó.
    pub fn compare(&self, aspect: Aspect, results: &Results) -> Outcome {
        let expected = self.expected.get(aspect.key()).map_or("null", |v| v.raw);
        let Some(json) = results.0.get(&aspect) else {
            return Outcome::Pending;
        };
        let actual = if aspect.is_long() && json != "null" {
            Cow::Owned(json::quote(&fingerprint(json)))
        } else {
            Cow::Borrowed(json.as_str())
        };

        if expected == actual {
            Outcome::Equal
        } else {
            different(expected, &actual)
        }
    }
}

/// Huella de un texto: FNV-1a de 64 bits, en hexadecimal.
pub fn fingerprint(text: &str) -> String {
    let hash = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    });

    format!("{hash:016x}")
}

/// Muestra cada texto alrededor de su primera diferencia.
fn different(expected: &str, actual: &str) -> Outcome {
    const BEFORE: usize = 40;
    const LENGTH: usize = 200;

    let same = expected
        .chars()
        .zip(actual.chars())
        .take_while(|(left, right)| left == right)
        .count();
    let excerpt = |text: &str| -> String {
        text.chars()
            .skip(same.saturating_sub(BEFORE))
            .take(LENGTH)
            .collect()
    };

    Outcome::Different {
        expected: excerpt(expected),
        actual: excerpt(actual),
    }
}

/// Cuántos resultados de un grupo salieron de cada forma.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Count {
    /// Los que dan lo mismo.
    pub equal: usize,
    /// Los que el SDK todavía no obtiene.
    pub pending: usize,
    /// Los que dan algo distinto.
    pub different: usize,
}

/// El resultado de comparar todos los casos guardados.
#[derive(Debug, Default)]
pub struct Report {
    /// Lo que hay de cada grupo y resultado.
    pub counts: BTreeMap<(String, Aspect), Count>,
    /// Lo que no coincide, o falta en algo que ya se dio por terminado.
    pub problems: Vec<String>,
}

impl Report {
    /// Compara un caso y lo añade.
    pub fn add(&mut self, group: &str, case: &Case<'_>, results: &Results, finished: Finished<'_>) {
        for aspect in case.aspects() {
            let count = self.counts.entry((group.to_owned(), aspect)).or_default();

            match case.compare(aspect, results) {
                Outcome::Equal => count.equal += 1,
                Outcome::Pending => {
                    count.pending += 1;
                    if is_finished(finished, group, aspect) {
                        self.problems
                            .push(format!("{}: falta su resultado de {aspect}", case.id));
                    }
                }
                Outcome::Different { expected, actual } => {
                    count.different += 1;
                    self.problems.push(format!(
                        "{}, {aspect}:\n  3.0.0: {expected}\n  SDK:   {actual}",
                        case.id
                    ));
                }
            }
        }
    }
}

impl Display for Report {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        writeln!(
            formatter,
            "{:<10} {:<10} {:>8} {:>11} {:>10}",
            "Grupo", "Resultado", "Iguales", "Pendientes", "Distintos"
        )?;
        for ((group, aspect), count) in &self.counts {
            writeln!(
                formatter,
                "{group:<10} {aspect:<10} {:>8} {:>11} {:>10}",
                count.equal, count.pending, count.different
            )?;
        }
        Ok(())
    }
}

/// Lo que ya debe coincidir: cada resultado, y en qué grupos.
pub type Finished<'a> = &'a [(Aspect, &'a [&'a str])];

fn is_finished(finished: Finished<'_>, group: &str, aspect: Aspect) -> bool {
    finished
        .iter()
        .any(|(done, groups)| *done == aspect && groups.contains(&group))
}

/// La carpeta de los casos guardados.
pub fn cases_directory() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("casos")
}

/// Compara todos los casos guardados. Cada archivo es un grupo, con un caso por línea.
pub fn check_all() -> Result<Report, String> {
    let mut report = Report::default();
    let mut files: Vec<_> = fs::read_dir(cases_directory())
        .map_err(|error| format!("no se pueden leer los casos: {error}"))?
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(|path| path.extension().is_some_and(|kind| kind == "jsonl"))
        .collect();

    files.sort();
    for file in files {
        let group = file.file_stem().unwrap_or_default().to_string_lossy();
        let text = fs::read_to_string(&file)
            .map_err(|error| format!("no se puede leer {}: {error}", file.display()))?;
        let cases = text
            .lines()
            .enumerate()
            .map(|(index, line)| {
                Case::read(line).map_err(|error| format!("{group}, línea {}: {error}", index + 1))
            })
            .collect::<Result<Vec<_>, _>>()?;

        for (case, results) in cases.iter().zip(evaluate_all(&cases)) {
            report.add(&group, case, &results, FINISHED);
        }
    }

    Ok(report)
}

/// Lo que hace el SDK con unos casos, varios a la vez. Los resultados van en el mismo orden.
fn evaluate_all(cases: &[Case<'_>]) -> Vec<Results> {
    let next = AtomicUsize::new(0);
    let work = || {
        let mut done = Vec::new();

        while let index = next.fetch_add(1, Ordering::Relaxed)
            && let Some(case) = cases.get(index)
        {
            done.push((index, case.evaluate()));
        }
        done
    };
    let count = thread::available_parallelism().map_or(1, |count| count.get().max(2) - 1);
    let mut results: Vec<_> = thread::scope(|scope| {
        let threads: Vec<_> = (0..count)
            .map(|_| scope.spawn(|| clrsc::with_deep_stack(work)))
            .collect();

        threads
            .into_iter()
            .flat_map(|thread| {
                thread
                    .join()
                    .unwrap_or_else(|problem| panic::resume_unwind(problem))
            })
            .collect()
    });

    results.sort_unstable_by_key(|&(index, _)| index);
    results.into_iter().map(|(_, results)| results).collect()
}
