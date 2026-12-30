//! Lo que hay que decidir para arreglar un nombre que no tiene valor. No cambia nada.

use clrsc::{Data, TokenKind};

use super::Correction;
use crate::document::Document;
use crate::problems::{Fix, Problem};
use crate::text::start_of;

/// Una explicación y lo que se puede revisar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guidance {
    /// Qué ocurre, en una línea.
    pub title: String,
    /// Por qué.
    pub summary: &'static str,
    /// Lo que conviene mirar, en orden.
    pub steps: Vec<String>,
}

/// La explicación de un problema, si es de los que tienen una.
pub(super) fn explain(document: &Document, problem: &Problem) -> Option<Correction> {
    let place = problem.location?;
    let reading = document.reading();
    let word = reading
        .word_at(start_of(place))
        .filter(|word| word.kind == TokenKind::Identifier);
    let name = word.as_ref().map_or_else(
        || "este nombre".to_owned(),
        |word| format!("«{}»", reading.text(word)),
    );
    let (id, action, guidance) = match (&problem.fix, problem.code) {
        (Some(Fix::Compiler(Data::UsedBeforeAssignment { hides_outer, .. })), _) => {
            explain_early_read(&name, *hides_outer)
        }
        (
            Some(Fix::Compiler(Data::OutOfScope {
                is_loop_variable, ..
            })),
            _,
        ) => explain_scope(&name, *is_loop_variable),
        (_, code) if code == clrsc::Code::UndefinedName.text() => {
            if word.is_some_and(|word| reading.has_arguments(&word)) {
                // `Nombre(a, b)` solo en su línea también es el encabezado de una función sin escribir.
                explain_function(&name, word.is_some_and(|word| reading.is_header(&word)))
            } else {
                explain_variable(&name)
            }
        }
        _ => return None,
    };

    Some(Correction {
        title: format!("Explicar {action}"),
        is_preferred: false,
        code: problem.code,
        edits: Vec::new(),
        guidance: Some(guidance),
        id: (id.to_owned(), place.start_line, place.start_column),
        places: [place, place],
    })
}

type Explained = (&'static str, String, Guidance);

fn explain_function(name: &str, may_be_declaration: bool) -> Explained {
    let mut steps = Vec::new();

    if may_be_declaration {
        steps.push(
            "Si la estás declarando, escribe sus instrucciones debajo, con sangría: un comentario no basta.".to_owned(),
        );
    }
    steps.extend([
        format!("Comprueba si el nombre {name} contiene un error de escritura."),
        "Si la función es nueva, declara un parámetro por cada dato que necesite recibir."
            .to_owned(),
        "Decide si debe retornar un resultado y utiliza la llamada de acuerdo con esa decisión."
            .to_owned(),
    ]);

    (
        "create-undefined-function",
        format!("cómo crear {name}"),
        Guidance {
            title: format!("No existe una declaración para {name}"),
            summary: "La llamada aporta un nombre y argumentos, pero no determina por sí sola los parámetros ni el valor \
                      de retorno correctos.",
            steps,
        },
    )
}

fn explain_variable(name: &str) -> Explained {
    (
        "initialize-undefined-variable",
        format!("cómo inicializar {name}"),
        Guidance {
            title: format!("{name} se utiliza antes de tener un valor"),
            summary: "CLRS no puede elegir un valor inicial sin conocer el propósito de la variable.",
            steps: vec![
                format!("Comprueba primero si {name} está escrito correctamente."),
                "Si es una variable nueva, asígnale un valor antes de esta lectura.".to_owned(),
                "Elige un valor inicial compatible con el problema; no siempre debe ser cero."
                    .to_owned(),
            ],
        },
    )
}

/// `hides_outer`: fuera de la función hay una variable con ese nombre.
fn explain_early_read(name: &str, hides_outer: bool) -> Explained {
    let (action, guidance) = if hides_outer {
        (
            format!("por qué {name} es local en esta función"),
            Guidance {
                title: format!("En esta función, {name} es una variable local"),
                summary: "Una función que asigna un nombre crea su propia variable; no modifica la variable exterior del \
                          mismo nombre.",
                steps: vec![
                    "Si necesitas el valor exterior, recíbelo como parámetro y retorna el resultado para asignarlo fuera."
                        .to_owned(),
                    "Si quieres una variable propia, asígnale un valor antes de leerla o usa otro nombre.".to_owned(),
                ],
            },
        )
    } else {
        (
            format!("cómo asignar {name} antes de leerla"),
            Guidance {
                title: format!("{name} se lee antes de su primera asignación"),
                summary: "Una variable existe a partir de su primera asignación; antes de ella no tiene valor.",
                steps: vec![
                    format!("Mueve la asignación de {name} antes de esta lectura, si el orden lo permite."),
                    "Si necesitas un valor inicial, asígnalo antes; la asignación posterior lo actualizará.".to_owned(),
                    "Elige un valor inicial compatible con el problema; no siempre debe ser cero.".to_owned(),
                ],
            },
        )
    };

    ("assign-before-first-read", action, guidance)
}

/// `is_loop_variable`: el nombre sólo lo asigna el encabezado de un `para`.
fn explain_scope(name: &str, is_loop_variable: bool) -> Explained {
    let (action, guidance) = if is_loop_variable {
        (
            format!("por qué {name} no existe después del ciclo"),
            Guidance {
                title: format!("{name} pertenece al ciclo «para»"),
                summary: "La variable de control de un «para» existe sólo dentro del ciclo que la controla.",
                steps: vec![
                    format!(
                        "Si necesitas su último valor, asigna {name} antes del ciclo: entonces el «para» la reutiliza y la \
                         conserva después."
                    ),
                    "También puedes guardar el valor que necesites en otra variable asignada antes del ciclo.".to_owned(),
                ],
            },
        )
    } else {
        (
            format!("cómo usar {name} fuera de su bloque"),
            Guidance {
                title: format!("{name} sólo existe dentro del bloque donde se asignó"),
                summary: "Una variable asignada dentro de un «si», «sino» o «mientras» termina con ese bloque, aunque se \
                          asigne en todas las ramas.",
                steps: vec![
                    format!(
                        "Asigna {name} antes del bloque con un valor inicial; dentro del bloque, la asignación la \
                         actualizará."
                    ),
                    "Comprueba que el valor inicial tenga sentido cuando el bloque no se ejecute."
                        .to_owned(),
                ],
            },
        )
    };

    ("declare-before-block", action, guidance)
}
