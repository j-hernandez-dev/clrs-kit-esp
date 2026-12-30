//! Lo que se ve de un programa detenido: sus llamadas, y las variables de cada una.
//!
//! El editor pide las variables por partes, con el número del grupo que quiere abrir. Cada grupo se prepara la primera vez que se
//! pide: por la memoria se podría avanzar sin fin.

use std::collections::HashMap;

use bytecode::Place;
use clrs_vm::{ShownContent, ShownState, ShownVariable};

use super::client::Request;
use super::launch::Abilities;
use super::sources::{Sources, shown};
use crate::json::{Object, list};

/// Cómo se llama lo que no está en ninguna función.
const PROGRAM: &str = "Programa CLRS";

/// Las llamadas de un programa detenido, de la última a la primera.
#[derive(Default)]
pub struct View {
    frames: Vec<Frame>,
    /// Los grupos de variables. El número de cada uno es su lugar, contando desde uno.
    groups: Vec<Group>,
    /// Lo que hay en la memoria, y el grupo de lo que ya se abrió.
    contents: Vec<Option<ShownContent>>,
    opened: HashMap<usize, (usize, Count)>,
}

struct Frame {
    name: String,
    place: Place,
    scopes: Vec<Scope>,
}

/// Un apartado de una llamada: sus parámetros, sus variables…
#[derive(Clone, Copy)]
struct Scope {
    name: &'static str,
    hint: Option<&'static str>,
    group: usize,
}

/// Unas variables, como llegaron o listas para enviarlas.
enum Group {
    Received(Vec<ShownVariable>),
    Ready(Vec<Entry>),
}

/// Una variable, como la espera el editor.
struct Entry {
    /// Si es un elemento, y no un campo o una nota.
    is_indexed: bool,
    json: String,
}

/// Cuántas variables tiene un grupo, para que el editor las pida por partes.
#[derive(Default, Clone, Copy)]
struct Count {
    /// Nada, si no son elementos.
    indexed: Option<usize>,
    named: usize,
}

impl View {
    pub fn new(state: ShownState, fallback: Place) -> Self {
        let mut view = Self::default();
        let mut shared = vec![Scope {
            name: "Variables globales",
            hint: None,
            group: view.add(state.variables),
        }];

        if let Some(memory) = state.memory {
            shared.push(Scope {
                name: "Memoria",
                hint: None,
                group: view.add(memory.variables),
            });
            view.contents = memory.contents.into_iter().map(Some).collect();
        }
        for frame in state.frames.into_iter().rev() {
            let mut scopes = Vec::new();

            if !frame.parameters.is_empty() {
                scopes.push(Scope {
                    name: "Parámetros",
                    hint: Some("arguments"),
                    group: view.add(frame.parameters),
                });
            }
            scopes.push(Scope {
                name: "Variables locales",
                hint: Some("locals"),
                group: view.add(frame.locals),
            });
            scopes.extend(&shared);
            view.frames.push(Frame {
                name: frame.name,
                place: frame.place,
                scopes,
            });
        }
        view.frames.push(Frame {
            name: PROGRAM.to_owned(),
            place: state.place.unwrap_or(fallback),
            scopes: shared,
        });
        view
    }

    fn add(&mut self, variables: Vec<ShownVariable>) -> usize {
        self.groups.push(Group::Received(variables));
        self.groups.len()
    }

    /// Las llamadas que pide `stackTrace`.
    pub fn stack(&self, request: &Request<'_>, sources: &Sources, abilities: Abilities) -> String {
        let place = |name: &str| request.index(name).unwrap_or(0) as usize;
        let (start, levels) = (place("startFrame"), place("levels"));
        let frames = self
            .frames
            .iter()
            .enumerate()
            .skip(start)
            .take(if levels == 0 { usize::MAX } else { levels })
            .map(|(index, frame)| {
                // Sin su final: el editor dejaría la instrucción seleccionada, y el diagrama sólo dibujaría eso.
                Object::new()
                    .field("id", (index + 1).to_string())
                    .text("name", &frame.name)
                    .field("source", sources.describe(frame.place.file))
                    .field("line", shown(frame.place.start_line, abilities.first_line))
                    .field(
                        "column",
                        shown(frame.place.start_column, abilities.first_column),
                    )
                    .end()
            });

        Object::new()
            .list("stackFrames", frames)
            .field("totalFrames", self.frames.len().to_string())
            .end()
    }

    /// Los apartados de una llamada.
    pub fn scopes(&self, request: &Request<'_>) -> String {
        let scopes = request
            .index("frameId")
            .and_then(|id| self.frames.get((id as usize).checked_sub(1)?))
            .map_or(&[][..], |frame| &frame.scopes);

        Object::new()
            .list(
                "scopes",
                scopes.iter().map(|scope| {
                    Object::new()
                        .text("name", scope.name)
                        .optional(
                            "presentationHint",
                            scope.hint.map(|hint| format!("\"{hint}\"")),
                        )
                        .field("variablesReference", scope.group.to_string())
                        .field("expensive", "false")
                        .end()
                }),
            )
            .end()
    }

    /// Las variables de un grupo, o una parte de ellas.
    pub fn variables(&mut self, request: &Request<'_>) -> String {
        let number = |name: &str| request.index(name).unwrap_or(0) as usize;
        let filter = request.text("filter").map(|filter| filter == "indexed");
        let (start, count) = (number("start"), number("count"));
        let entries = self
            .open(number("variablesReference"))
            .iter()
            .filter(|entry| filter.is_none_or(|indexed| entry.is_indexed == indexed))
            .skip(start)
            .take(if count == 0 { usize::MAX } else { count })
            .map(|entry| entry.json.as_str());

        format!("{{\"variables\":{}}}", list(entries.map(str::to_owned)))
    }

    fn open(&mut self, group: usize) -> &[Entry] {
        let Some(index) = group
            .checked_sub(1)
            .filter(|index| *index < self.groups.len())
        else {
            return &[];
        };

        if let Group::Received(variables) = &mut self.groups[index] {
            let variables = std::mem::take(variables);
            let entries = variables
                .into_iter()
                .map(|variable| self.describe(variable))
                .collect();

            self.groups[index] = Group::Ready(entries);
        }
        match &self.groups[index] {
            Group::Ready(entries) => entries,
            Group::Received(_) => &[],
        }
    }

    fn describe(&mut self, variable: ShownVariable) -> Entry {
        let is_indexed = is_position(&variable.name);
        let object = Object::new()
            .text("name", &variable.name)
            .text("value", &variable.value)
            .text("type", &variable.kind);
        let (group, count) = self.open_variable(variable);

        Entry {
            is_indexed,
            json: object
                .field("variablesReference", group.to_string())
                .optional(
                    "indexedVariables",
                    count.indexed.map(|count| count.to_string()),
                )
                .optional(
                    "namedVariables",
                    (count.named > 0).then(|| count.named.to_string()),
                )
                .end(),
        }
    }

    /// El grupo de lo que hay dentro de una variable: sus elementos o, si es un puntero, aquello a lo que apunta. Es el 0 si no hay
    /// nada.
    fn open_variable(&mut self, variable: ShownVariable) -> (usize, Count) {
        let Some(target) = variable
            .target
            .filter(|target| *target < self.contents.len())
        else {
            let count = Count::of(&variable.children, variable.is_indexed);
            let group = if variable.children.is_empty() {
                0
            } else {
                self.add(variable.children)
            };

            return (group, count);
        };

        // Dos punteros al mismo sitio abren el mismo grupo.
        if let Some(content) = self.contents[target].take() {
            let count = Count::of(&content.items, content.is_indexed);
            let group = self.add(content.items);

            self.opened.insert(target, (group, count));
        }
        self.opened[&target]
    }
}

impl Count {
    fn of(variables: &[ShownVariable], is_indexed: bool) -> Self {
        // De un arreglo grande sólo llega el principio. Lo último, que no es una posición, dice cuántos faltan.
        let indexed = is_indexed.then(|| {
            variables
                .iter()
                .filter(|variable| is_position(&variable.name))
                .count()
        });

        Self {
            indexed,
            named: variables.len() - indexed.unwrap_or(0),
        }
    }
}

/// Si el nombre de una variable es su posición en un arreglo.
fn is_position(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_digit())
}
