//! Los puntos de interrupción de una sesión: los que pide el editor y los que entiende el programa.

use std::collections::{BTreeMap, HashMap};

use clrs_vm::Breakpoint;
use clrsc::{WatchSource, normalize_path, read_watch};

use super::client::Request;
use super::launch::Abilities;
use super::sources::{Sources, shown};
use crate::editor::files::key;
use crate::json::{Object, Value, list};

/// Se guardan por archivo, porque el editor envía todos los de uno cada vez que cambia alguno.
#[derive(Default)]
pub struct Breakpoints {
    by_file: BTreeMap<u32, Vec<Breakpoint>>,
    /// El número de cada uno: el mismo punto lo conserva aunque se vuelva a enviar.
    numbers: HashMap<(String, u32, u32), u32>,
}

impl Breakpoints {
    /// Los que recibe el programa.
    pub fn active(&self) -> Vec<Breakpoint> {
        self.by_file.values().flatten().cloned().collect()
    }

    /// Si alguno lo detiene: uno de registro sólo escribe.
    pub fn can_stop(&self) -> bool {
        self.by_file
            .values()
            .flatten()
            .any(|point| point.watch.message.is_none())
    }

    /// Sustituye los de un archivo. Da la respuesta para el editor, y si cambió algo: al empezar envía los de todos sus archivos,
    /// también los que no son del programa.
    pub fn replace(
        &mut self,
        request: &Request<'_>,
        sources: &Sources,
        abilities: Abilities,
    ) -> (String, bool) {
        let path = request
            .arguments
            .get("source")
            .and_then(|source| source.get("path")?.as_text())
            .unwrap_or_default();
        let file = sources.find(path);
        let mut active = Vec::new();
        let answers: Vec<_> = request
            .arguments
            .get("breakpoints")
            .map_or(&[][..], Value::items)
            .iter()
            .map(|point| {
                let number = |name: &str| point.get(name).and_then(Value::as_index);
                let line = number("line").map(|line| line + 1 - abilities.first_line);
                let id = self.identify(path, line.unwrap_or(0), number("column").unwrap_or(0));
                let answer = Object::new().field("id", id.to_string());

                match resolve(point, line, file, sources) {
                    Ok(found) => {
                        let line = shown(found.line, abilities.first_line);

                        active.push(Breakpoint { id, ..found });
                        answer.field("verified", "true").field("line", line)
                    }
                    Err(problem) => answer
                        .field("verified", "false")
                        .optional("line", point.get("line").map(|line| line.raw.to_owned()))
                        .text("message", &problem),
                }
                .end()
            })
            .collect();

        if let Some(file) = file {
            self.by_file.insert(file, active);
        }
        (
            Object::new().field("breakpoints", list(answers)).end(),
            file.is_some(),
        )
    }

    fn identify(&mut self, path: &str, line: u32, column: u32) -> u32 {
        let path = normalize_path(path).unwrap_or_else(|| path.to_owned());
        let next = u32::try_from(self.numbers.len() + 1).expect("no son tantos");

        *self
            .numbers
            .entry((key(&path), line, column))
            .or_insert(next)
    }
}

/// Dónde se detiene un punto y con qué condición, o por qué no puede.
fn resolve(
    point: &Value<'_>,
    line: Option<u32>,
    file: Option<u32>,
    sources: &Sources,
) -> Result<Breakpoint, String> {
    let file = file.ok_or("El archivo no forma parte del programa iniciado.")?;
    let line = line
        .filter(|line| *line > 0)
        .ok_or("El punto de interrupción no tiene una línea válida.")?;
    let line = sources
        .line(file, line)
        .ok_or("Desde esta línea no hay ninguna instrucción en la que detenerse.")?;
    let text = |name: &str| point.get(name).and_then(Value::as_text);
    let watch = read_watch(
        WatchSource {
            condition: text("condition"),
            hits: text("hitCondition"),
            message: text("logMessage"),
        },
        &|name| sources.declares(file, name),
    )?;

    Ok(Breakpoint {
        id: 0,
        file,
        line,
        watch,
    })
}
