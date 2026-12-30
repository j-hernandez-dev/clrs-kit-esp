//! Las correcciones que no requieren adivinar lo que se quiso hacer y, para lo demás, una explicación de lo que hay que
//! decidir.
//!
//! - `arrays` busca dónde crear un arreglo.
//! - `guidance` son las explicaciones.

mod arrays;
mod guidance;

use std::collections::HashSet;

use catalogo::number_text;
use clrsc::{Data, Location, Token, TokenKind as Kind, read_file};

use crate::document::Document;
use crate::header::IncludePlace;
use crate::problems::{Fix, Problem};
use crate::text::{Edit, Position};

pub use guidance::Guidance;

/// Una forma de arreglar un problema.
#[derive(Debug, Clone)]
pub struct Correction {
    /// Qué hace.
    pub title: String,
    /// Si es la única forma de arreglarlo.
    pub is_preferred: bool,
    /// El problema.
    pub code: &'static str,
    /// Los cambios. Vacío, si sólo explica.
    pub edits: Vec<Edit>,
    /// Lo que hay que decidir, si no se puede corregir solo.
    pub guidance: Option<Guidance>,
    /// Lo que distingue a una corrección de otra.
    id: (String, u32, u32),
    /// Dónde está el problema y qué parte del código cambia.
    places: [Location; 2],
}

/// Las correcciones de los problemas que hay entre dos posiciones.
pub fn correct(document: &Document, first: Position, last: Position) -> Vec<Correction> {
    let problems = || document.errors().iter().chain(document.warnings());
    let is_near = |correction: &Correction| {
        correction
            .places
            .iter()
            .any(|place| overlaps(*place, first, last))
    };
    let mut corrections = without_repeated(problems().flat_map(|problem| {
        let place = problem.location?;

        Some(
            Corrector {
                document,
                problem,
                place,
            }
            .plan(),
        )
    }));

    corrections.retain(is_near);

    // Dos problemas pueden tener la misma corrección, como dos funciones de una biblioteca sin incluir.
    let mut seen = HashSet::new();

    corrections.retain(|correction| {
        seen.insert(
            correction
                .edits
                .iter()
                .map(|edit| (edit.start, edit.end, edit.text.clone()))
                .collect::<Vec<_>>(),
        )
    });
    corrections.extend(
        without_repeated(
            problems().map(|problem| guidance::explain(document, problem).into_iter().collect()),
        )
        .into_iter()
        .filter(is_near),
    );
    corrections
}

/// Dos problemas pueden llevar a lo mismo: se ofrece una vez, y vale el último.
fn without_repeated(groups: impl Iterator<Item = Vec<Correction>>) -> Vec<Correction> {
    let mut found: Vec<Correction> = Vec::new();

    for correction in groups.flatten() {
        match found.iter_mut().find(|known| known.id == correction.id) {
            Some(known) => *known = correction,
            None => found.push(correction),
        }
    }
    found
}

/// Si un lugar toca un rango. Justo después de él también cuenta.
fn overlaps(place: Location, first: Position, last: Position) -> bool {
    (place.end_line, place.end_column + 1) >= (first.line, first.column)
        && (place.start_line, place.start_column) <= (last.line, last.column)
}

struct Corrector<'a> {
    document: &'a Document,
    problem: &'a Problem,
    /// Dónde está el problema.
    place: Location,
}

impl Corrector<'_> {
    fn plan(&self) -> Vec<Correction> {
        let fixed = match &self.problem.fix {
            Some(Fix::Compiler(Data::MissingLibrary { library, .. })) => Some(self.correction(
                "include-library",
                format!("Agregar «incluir \"{}\"»", library.name()),
                vec![IncludePlace::find(self.document.text().as_str()).add(library.name())],
            )),
            Some(Fix::Compiler(Data::ArrayNotCreated { name })) => {
                arrays::create(self.document, name, self.place).map(|edit| {
                    self.correction(
                        "create-array",
                        format!("Crear el arreglo con «{name} = []»"),
                        vec![edit],
                    )
                })
            }
            Some(Fix::Compiler(Data::StepNotPositive { value, .. })) if *value < 0.0 => {
                self.fix_step(*value)
            }
            Some(Fix::Rename(similar)) => Some(self.correction(
                "use-similar-name",
                format!("Cambiar por «{similar}»"),
                vec![self.replace(self.place, similar.clone())],
            )),
            Some(Fix::Ownership { name, functions }) => {
                return functions
                    .iter()
                    .map(|function| {
                        let call = format!("{function}({name})");

                        Correction {
                            is_preferred: false,
                            ..self.correction(
                                &format!("use-{function}"),
                                format!("Usar «{call}»"),
                                vec![self.replace(self.place, call)],
                            )
                        }
                    })
                    .collect();
            }
            Some(Fix::Store(name)) => {
                let (start, _) = self.document.text().range_of(self.place);

                Some(self.correction(
                    "store-result",
                    format!("Guardar el resultado en «{name}»"),
                    vec![Edit {
                        start,
                        end: start,
                        text: format!("{name} = "),
                    }],
                ))
            }
            _ if self.problem.code == clrsc::Code::Syntax.text() => self.fix_equality(),
            _ => None,
        };

        fixed.into_iter().collect()
    }

    fn correction(&self, id: &str, title: String, edits: Vec<Edit>) -> Correction {
        Correction {
            title,
            is_preferred: true,
            code: self.problem.code,
            edits,
            guidance: None,
            id: (
                id.to_owned(),
                self.place.start_line,
                self.place.start_column,
            ),
            places: [self.place, self.place],
        }
    }

    fn replace(&self, place: Location, text: String) -> Edit {
        let (start, end) = self.document.text().range_of(place);

        Edit { start, end, text }
    }

    /// Los símbolos de la instrucción donde está el problema.
    fn header(&self) -> Option<&[Token]> {
        let line = self.place.start_line;

        self.document
            .reading()
            .statements()
            .map(|(tokens, _)| tokens)
            .filter(|tokens| {
                (tokens[0].location.start_line..=tokens[tokens.len() - 1].location.end_line)
                    .contains(&line)
            })
            .last()
    }

    /// `si a = 3` → `si a == 3`, en todas las comparaciones de esa condición.
    fn fix_equality(&self) -> Option<Correction> {
        let header = self
            .header()
            .filter(|header| matches!(header[0].kind, Kind::Else | Kind::If | Kind::While))?;
        let mistaken: Vec<_> = header
            .iter()
            .filter(|token| token.kind == Kind::Assignment)
            .map(|token| token.location)
            .collect();

        // El error puede ser otro, aunque la condición también tenga un «=».
        if !mistaken.iter().any(|place| {
            (place.start_line, place.start_column)
                == (self.place.start_line, self.place.start_column)
        }) {
            return None;
        }

        let edits = mistaken
            .iter()
            .map(|&place| self.replace(place, "==".to_owned()))
            .collect();

        self.if_valid(
            header,
            &mistaken,
            self.correction(
                "replace-assignment-with-equality",
                "Cambiar «=» por «==» en esta condición".to_owned(),
                edits,
            ),
        )
    }

    /// `paso -k` → `paso k`. Como en CLRS, el paso es una magnitud, y la dirección la dan `hasta` o `bajahasta`: si el ciclo
    /// subía, ahora baja.
    fn fix_step(&self, value: f64) -> Option<Correction> {
        let header = self.header().filter(|header| header[0].kind == Kind::For)?;
        let direction = header
            .iter()
            .find(|token| matches!(token.kind, Kind::To | Kind::Downto))?;
        let by = header.iter().position(|token| token.kind == Kind::By)?;
        let step = header.get(by + 1)?.location.to(header.last()?.location);
        let mut places = vec![step];
        let mut edits = vec![self.replace(step, number_text(value.abs()))];
        let (id, title) = if direction.kind == Kind::To {
            places.insert(0, direction.location);
            edits.insert(0, self.replace(direction.location, "bajahasta".to_owned()));
            (
                "use-descending-step",
                "Usar «bajahasta» con el paso positivo",
            )
        } else {
            ("use-positive-step", "Quitar el signo negativo del paso")
        };

        self.if_valid(
            header,
            &places,
            self.correction(id, title.to_owned(), edits),
        )
    }

    /// Sólo se propone si el encabezado queda bien. El resto del documento puede tener otros errores.
    fn if_valid(
        &self,
        header: &[Token],
        places: &[Location],
        correction: Correction,
    ) -> Option<Correction> {
        let mut fixed = self.document.text().as_str().to_owned();

        for edit in correction.edits.iter().rev() {
            fixed.replace_range(edit.start..edit.end, &edit.text);
        }
        if let Err(error) = read_file(&fixed)
            && error
                .location
                .is_some_and(|place| place.start_line <= header[header.len() - 1].location.end_line)
        {
            return None;
        }

        let target = places.first()?.to(*places.last()?);

        Some(Correction {
            id: (
                correction.id.0.clone(),
                target.start_line,
                target.start_column,
            ),
            places: [self.place, target],
            ..correction
        })
    }
}
