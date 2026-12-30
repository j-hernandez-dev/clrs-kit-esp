//! Lo que dice cada aviso de memoria.

use catalogo::memory::{self, Type};
use catalogo::number_text;
use clrsc::{Location, Related};

use super::facts::{Cause, Ending};
use crate::problems::{Fix, Problem, Severity};

/// Algo que siempre fallará, o que se perderá, si el programa llega a un punto.
#[derive(Debug)]
pub struct Mistake {
    pub kind: Kind,
    pub location: Location,
}

#[derive(Debug)]
pub enum Kind {
    /// Usar una variable que ya no tiene su bloque.
    Ended {
        name: String,
        ended: Ending,
        is_release: bool,
    },
    /// Usar NULO como si fuera un bloque.
    Null { name: String },
    /// `b = a` con un bloque que tiene dueño.
    Copy {
        name: String,
        is_shared: bool,
        is_place: bool,
    },
    /// Un campo o un método que no tiene la estructura a la que apunta una variable.
    Member {
        owner: String,
        structure: String,
        name: String,
        is_method: bool,
        similar: Option<String>,
    },
    /// Lo mismo, con un elemento que no es una estructura.
    NotStructure {
        owner: String,
        kind: Type,
        is_method: bool,
    },
    /// Un índice fijo fuera de un bloque de tamaño fijo.
    Index {
        name: String,
        index: f64,
        count: u64,
    },
    /// Un valor fijo que no cabe en su tipo.
    Misfit { reason: String },
    /// Cambiar algo con un préstamo de lectura.
    ReadOnly { name: String },
    /// Devolver un préstamo de una variable que termina con la función.
    LocalLoan { owner: String },
    /// Un bloque que cambia de tamaño, y nadie guarda el puntero nuevo.
    LostResize { variable: String },
    /// Una reserva que nadie guarda.
    LostBlock { is_owned: bool },
}

impl Mistake {
    pub fn into_problem(self) -> Problem {
        let mut related = None;
        let mut fix = None;
        let (code, message) = match self.kind {
            Kind::Ended {
                name,
                ended,
                is_release,
            } => {
                let (message, reason) = explain_ending(&name, ended, is_release);

                related = Some(Related {
                    message: reason.to_owned(),
                    location: Some(ended.location),
                });
                ("CLRS_MEMORY_ENDED", message)
            }
            Kind::Null { name } => (
                "CLRS_MEMORY_NULL",
                format!("«{name}» vale NULO aquí: no apunta a ningún bloque."),
            ),
            Kind::Copy {
                name,
                is_shared,
                is_place,
            } => {
                let ways = ways_to_copy(is_shared, is_place);
                let message = explain_copy(&name, is_shared, &ways);

                fix = Some(Fix::Ownership {
                    name,
                    functions: ways.into_iter().map(|(way, _)| way).collect(),
                });
                ("CLRS_MEMORY_COPY", message)
            }
            Kind::NotStructure {
                owner,
                kind,
                is_method,
            } => (
                "CLRS_MEMORY_MEMBER",
                format!(
                    "«{owner}» apunta a un elemento de «{}», que no tiene {}s.",
                    kind.name(),
                    member(is_method)
                ),
            ),
            Kind::Member {
                owner,
                structure,
                name,
                is_method,
                similar,
            } => {
                let hint = similar
                    .as_ref()
                    .map_or_else(String::new, |similar| {
                        format!(" ¿Quisiste escribir «{similar}»?")
                    });

                fix = similar.map(Fix::Rename);
                (
                    "CLRS_MEMORY_MEMBER",
                    format!(
                        "«{owner}» apunta a una estructura «{structure}», que no tiene el {} «{name}».{hint}",
                        member(is_method)
                    ),
                )
            }
            Kind::Index { name, index, count } => {
                let has = if count == 1 {
                    "1 elemento: el 0".to_owned()
                } else {
                    format!("{count} elementos: del 0 al {}", count - 1)
                };

                (
                    "CLRS_MEMORY_INDEX",
                    format!(
                        "El índice {} está fuera del bloque «{name}», que tiene {has}.",
                        number_text(index)
                    ),
                )
            }
            Kind::Misfit { reason } => ("CLRS_MEMORY_MISFIT", reason),
            Kind::ReadOnly { name } => (
                "CLRS_MEMORY_READ_ONLY",
                format!(
                    "«{name}» es un préstamo de lectura, que no permite cambiar el bloque. Para eso está «{}».",
                    memory::LEND_MUTABLE
                ),
            ),
            Kind::LocalLoan { owner } => (
                "CLRS_MEMORY_LOCAL_LOAN",
                format!(
                    "Este préstamo es de «{owner}», que termina con la función. Un préstamo no puede durar más que el \
                     dueño: devuelve «{owner}»."
                ),
            ),
            Kind::LostResize { variable } => {
                let name = memory::RESIZE;
                let message = format!(
                    "Nadie guarda lo que devuelve «{name}», y «{variable}» deja de servir. Guárdalo, como en \
                     «{variable} = {name}({variable}, 10)»."
                );

                fix = Some(Fix::Store(variable));
                ("CLRS_MEMORY_UNSTORED", message)
            }
            Kind::LostBlock { is_owned } => (
                "CLRS_MEMORY_UNSTORED",
                if is_owned {
                    "Nadie guarda este bloque, y se libera al terminar la instrucción."
                } else {
                    "Nadie guarda este bloque, y no se podrá usar ni liberar. Guárdalo en una variable."
                }
                .to_owned(),
            ),
        };

        Problem {
            related: related.into_iter().collect(),
            fix,
            ..Problem::new(code, Severity::Warning, self.location, message)
        }
    }
}

const fn member(is_method: bool) -> &'static str {
    if is_method { "método" } else { "campo" }
}

/// Por qué una variable ya no sirve, y lo que se dice donde dejó de servir.
fn explain_ending(name: &str, ended: Ending, is_release: bool) -> (String, &'static str) {
    let line = format!("la línea {}", ended.location.start_line);

    match ended.cause {
        Cause::Moved => (
            format!("«{name}» ya no tiene su bloque: se transfirió en {line}."),
            "Aquí se transfirió.",
        ),
        Cause::Released if is_release => (
            format!("«{name}» ya se liberó en {line}."),
            "Aquí se liberó.",
        ),
        Cause::Released => (
            format!("«{name}» apunta a un bloque que se liberó en {line}."),
            "Aquí se liberó.",
        ),
        Cause::Left => (
            format!("«{name}» dejó de ser dueño de su bloque en {line}."),
            "Aquí dejó de ser su dueño.",
        ),
        Cause::Resized => (
            format!(
                "«{name}» apunta al bloque de antes de «{}», en {line}. Usa el puntero que devolvió esa llamada.",
                memory::RESIZE
            ),
            "Aquí cambió de bloque.",
        ),
        Cause::LoanEnded => (
            format!("«{name}» es un préstamo que terminó en {line}."),
            "Aquí terminó.",
        ),
    }
}

/// Las funciones que dicen qué pasa con un bloque que tiene dueño, y qué hace cada una.
fn ways_to_copy(is_shared: bool, is_place: bool) -> Vec<(&'static str, &'static str)> {
    let mut ways = Vec::new();

    if is_shared {
        ways.push((memory::SHARE, "añade otro dueño"));
        ways.push((memory::TRANSFER, "pasa el suyo"));
    } else {
        ways.push((memory::TRANSFER, "pasa la propiedad"));
    }
    if !is_place {
        ways.push((memory::LEND, "deja usarlo"));
    }
    if !is_shared {
        ways.push((memory::CLONE, "crea otro bloque igual"));
    }
    ways
}

fn explain_copy(name: &str, is_shared: bool, ways: &[(&str, &str)]) -> String {
    let texts: Vec<_> = ways
        .iter()
        .map(|(way, effect)| format!("«{way}({name})» {effect}"))
        .collect();
    let why = if is_shared {
        "es dueño de un bloque compartido, y así no se copia"
    } else {
        "tiene la propiedad de su bloque, y un bloque sólo tiene un dueño"
    };
    let (last, others) = texts.split_last().expect("siempre hay una forma");

    format!("«{name}» {why}. {} y {last}.", others.join(", "))
}
