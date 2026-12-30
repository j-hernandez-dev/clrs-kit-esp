//! Lo que se pide ejecutar, y el programa ya preparado para eso.

use std::path::PathBuf;

use bytecode::Program;
use clrs_vm::SelectedTest;
use clrsc::{CompileOptions, Detail, normalize_path};

use super::sources::Sources;
use crate::editor::files::{Files, key};
use crate::faults::{Purpose, describe_errors, describe_problem};
use crate::files::{Failure, Source};
use crate::json::Value;
use crate::style::Style;

/// Lo que dice el editor al presentarse.
#[derive(Debug, Clone, Copy)]
pub struct Abilities {
    /// Si puede abrir una terminal para el programa.
    pub opens_terminals: bool,
    /// Cómo cuenta: el número de la primera línea y el de la primera columna.
    pub first_line: u32,
    pub first_column: u32,
}

impl Default for Abilities {
    fn default() -> Self {
        Self {
            opens_terminals: false,
            first_line: 1,
            first_column: 1,
        }
    }
}

impl Abilities {
    pub fn read(arguments: &Value<'_>) -> Self {
        let first = |name: &str| u32::from(arguments.get(name).is_none_or(Value::is_true));

        Self {
            opens_terminals: arguments
                .get("supportsRunInTerminalRequest")
                .is_some_and(Value::is_true),
            first_line: first("linesStartAt1"),
            first_column: first("columnsStartAt1"),
        }
    }
}

/// Lo que se pide saber además de lo habitual en un depurador. Llega en avisos propios.
#[derive(Debug, Default, Clone, Copy)]
#[allow(
    clippy::struct_excessive_bools,
    reason = "cada uno se pide por separado"
)]
pub struct Reports {
    /// Cómo termina cada prueba.
    pub results: bool,
    /// Por qué partes del programa pasa cada una.
    pub coverage: bool,
    /// Los pasos del programa, o los de cada prueba.
    pub steps: bool,
}

/// Lo que se pide ejecutar.
#[derive(Debug)]
pub struct Launch {
    /// El programa, como lo nombra el editor.
    pub program: PathBuf,
    /// La carpeta de la que parten los archivos que usa.
    pub folder: Option<PathBuf>,
    /// Si se depura. Si no, no se detiene en ningún sitio.
    pub is_debugging: bool,
    pub stops_on_entry: bool,
    /// Si se ejecuta en una terminal, cuando el editor puede abrirla.
    pub in_terminal: bool,
    /// Las pruebas elegidas. Nada, si son todas.
    pub tests: Option<Vec<SelectedTest>>,
    pub reports: Reports,
    /// Lo que hay escrito en el editor y no está guardado: la ruta de cada archivo y su texto.
    unsaved: Vec<(String, String)>,
}

/// Un programa listo para ejecutarse, o por qué no se puede.
pub struct Prepared {
    pub name: String,
    pub is_test: bool,
    pub sources: Sources,
    pub program: Result<Program, Problems>,
}

/// Por qué no se puede ejecutar un programa.
#[derive(Debug, Default)]
pub struct Problems {
    /// Todo, para leerlo.
    pub text: String,
    /// Cada uno, con su lugar.
    pub details: Vec<Detail>,
}

impl Launch {
    pub fn read(arguments: &Value<'_>) -> Result<Self, String> {
        let text = |name: &str| arguments.get(name).and_then(Value::as_text);
        let is_not = |name: &str, word: &str| arguments.get(name).is_none_or(|own| own.raw != word);
        let program = text("program")
            .filter(|path| !path.is_empty())
            .ok_or("La configuración de depuración no contiene un programa CLRS.")?;
        let reports = arguments.get("reports").map_or(&[][..], Value::items);
        let has = |name: &str| reports.iter().any(|report| report.as_text() == Some(name));
        let folder = text("cwd")
            .filter(|path| !path.is_empty())
            .map(PathBuf::from);
        // Una ruta completa se queda como está.
        let program = folder.clone().unwrap_or_default().join(program);

        Ok(Self {
            program: std::path::absolute(&program).unwrap_or(program),
            folder,
            is_debugging: is_not("noDebug", "true"),
            stops_on_entry: is_not("stopOnEntry", "false"),
            in_terminal: text("console") != Some("internalConsole"),
            tests: arguments
                .get("tests")
                .filter(|tests| tests.raw != "null")
                .map(|tests| tests.items().iter().filter_map(read_test).collect()),
            reports: Reports {
                results: has("results"),
                coverage: has("coverage"),
                steps: has("steps"),
            },
            unsaved: arguments
                .get("unsaved")
                .map_or(&[][..], Value::items)
                .iter()
                .filter_map(|file| {
                    let path = file.get("path")?.as_text()?;

                    Some((
                        normalize_path(path)?,
                        file.get("text")?.as_text()?.to_owned(),
                    ))
                })
                .collect(),
        })
    }

    /// Lee y compila el programa. Sus errores se escriben como se diga.
    pub fn prepare(&self, style: Style, purpose: Purpose) -> Prepared {
        let explain = |name: &str, problem: &str| Problems {
            text: describe_problem(style, purpose, name, problem),
            details: Vec::new(),
        };
        let mut files = Files::default();
        let own = normalize_path(&self.program.to_string_lossy()).map(|path| key(&path));

        for (path, text) in &self.unsaved {
            files.open(path, "", text);
        }

        let written = self
            .unsaved
            .iter()
            .find(|(path, _)| Some(key(path)) == own)
            .map(|(_, text)| Source::written(self.program.clone(), text.clone()));
        let source = match written.map_or_else(|| Source::open(&self.program), Ok) {
            Ok(source) => source,
            Err(problem) => {
                let name = self.program.to_string_lossy().into_owned();

                return Prepared {
                    is_test: false,
                    sources: Sources::unknown(&self.program),
                    program: Err(explain(&name, &problem)),
                    name,
                };
            }
        };
        let options = CompileOptions {
            tests: source.is_test(),
            coverage: self.reports.coverage,
            steps: self.is_debugging || self.reports.steps,
        };
        let program = source.compile_with(&files, options);
        let linked = source.link(&files);

        Prepared {
            name: source.name(),
            is_test: source.is_test(),
            sources: Sources::new(&self.program, linked.as_ref(), program.as_ref().ok()),
            program: program.map_err(|failure| match failure {
                Failure::File(problem) => explain(&source.name(), &problem),
                Failure::Errors(errors, names) => Problems {
                    details: errors
                        .iter()
                        .flat_map(|error| error.details.iter().cloned())
                        .collect(),
                    text: describe_errors(style, purpose, &source.name(), errors, names.as_ref()),
                },
            }),
        }
    }
}

fn read_test(test: &Value<'_>) -> Option<SelectedTest> {
    Some(SelectedTest {
        name: test.get("name")?.as_text()?.to_owned(),
        cases: test
            .get("cases")
            .filter(|cases| cases.raw != "null")
            .map(|cases| {
                cases
                    .items()
                    .iter()
                    .filter_map(|case| usize::try_from(case.as_index()?).ok())
                    .collect()
            }),
    })
}
