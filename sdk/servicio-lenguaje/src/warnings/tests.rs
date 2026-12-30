//! Las pruebas de un archivo que no harán lo que parece.

use std::collections::HashSet;

use catalogo::testing::{
    ASSERT_EQUAL, GET_OUTPUT, NO_TESTS, SET_INPUT, TEST_FILE_SUFFIX, TEST_PREFIX, cases_of,
    is_cases, is_test, is_test_file,
};
use catalogo::{ENTRY_FUNCTION, Library};
use clrsc::ast::{Function, Statement, StatementKind};
use clrsc::{FileId, Index, Location, Program, SymbolId};

use crate::document::Document;
use crate::problems::{Problem, Severity};
use crate::tags::{LABEL, TagProblem, TagProblemKind, Tags, read_tags};
use crate::text::{Position, start_of};
use crate::walk::all_statements;

pub fn find(document: &Document) -> Vec<Problem> {
    // Un documento sin guardar todavía no tiene nombre.
    let Some(((program, index), path)) = document.meaning().zip(document.path()) else {
        return Vec::new();
    };

    if is_test_file(path) {
        TestFile {
            program,
            index,
            tests: program
                .main()
                .statements
                .iter()
                .filter_map(function_of)
                .filter(|function| is_test(&function.name.text))
                .collect(),
        }
        .problems(read_tags(document.text()))
    } else {
        explain_other_file(program, index, path)
            .into_iter()
            .collect()
    }
}

/// Una función que no es un método.
fn function_of(statement: &Statement) -> Option<&Function> {
    match &statement.kind {
        StatementKind::Function(function) if function.structure.is_none() => Some(function),
        _ => None,
    }
}

struct TestFile<'a> {
    program: &'a Program,
    index: &'a Index,
    tests: Vec<&'a Function>,
}

impl TestFile<'_> {
    fn problems(&self, tags: Tags) -> Vec<Problem> {
        let mut problems = Vec::new();

        if self.tests.is_empty() {
            problems.push(Problem::new(
                "CLRS_TEST_EMPTY_FILE",
                Severity::Information,
                Location::start_of(FileId::MAIN),
                NO_TESTS,
            ));
        }
        problems.extend(self.without_assertions());
        problems.extend(self.without_cases());
        problems.extend(self.unused_cases());
        problems.extend(self.nested());
        problems.extend(self.wrong_tags(tags));
        problems
    }

    fn without_assertions(&self) -> impl Iterator<Item = Problem> {
        let checking = self.checking_functions();

        self.tests
            .iter()
            .filter(move |test| {
                self.index
                    .at(test.name.location)
                    .is_none_or(|symbol| !checking.contains(&symbol))
            })
            .map(|test| {
                warn(
                    "CLRS_TEST_WITHOUT_ASSERTIONS",
                    test.name.location,
                    format!(
                        "«{}» no comprueba ningún resultado: sólo fallará si se produce un error. Usa una función \
                         como «{ASSERT_EQUAL}».",
                        test.name.text
                    ),
                )
            })
    }

    /// Las funciones que comprueban algo, por sí mismas o a través de otras, que pueden estar en otro archivo.
    fn checking_functions(&self) -> HashSet<SymbolId> {
        let mut uses: Vec<(SymbolId, SymbolId)> = Vec::new();
        let mut pending = Vec::new();
        let owners: Vec<_> = self
            .program
            .statements()
            .filter_map(|statement| match &statement.kind {
                StatementKind::Function(function) => {
                    Some((self.index.at(function.name.location)?, statement.location))
                }
                _ => None,
            })
            .collect();

        for mention in self
            .index
            .mentions()
            .iter()
            .filter(|mention| mention.is_read)
        {
            let Some((owner, _)) = owners
                .iter()
                .find(|(_, place)| contains(*place, mention.place))
            else {
                continue;
            };

            if is_check(self.index, mention.symbol) {
                pending.push(*owner);
            } else {
                uses.push((*owner, mention.symbol));
            }
        }

        let mut checking = HashSet::new();

        while let Some(function) = pending.pop() {
            if checking.insert(function) {
                pending.extend(
                    uses.iter()
                        .filter(|(_, used)| *used == function)
                        .map(|(owner, _)| *owner),
                );
            }
        }
        checking
    }

    fn without_cases(&self) -> impl Iterator<Item = Problem> {
        self.tests
            .iter()
            .filter(|test| !test.parameters.is_empty())
            .map(|test| (test, cases_of(&test.name.text)))
            .filter(|(_, cases)| {
                !self.program.statements().any(|statement| {
                    function_of(statement).is_some_and(|function| function.name.text == *cases)
                })
            })
            .map(|(test, cases)| {
                warn(
                    "CLRS_TEST_WITHOUT_CASES",
                    test.name.location,
                    format!(
                        "«{}» tiene parámetros, y falta la función «{cases}» que retorna sus casos.",
                        test.name.text
                    ),
                )
            })
    }

    fn unused_cases(&self) -> impl Iterator<Item = Problem> {
        self.program
            .main()
            .statements
            .iter()
            .filter_map(function_of)
            .filter(|function| is_cases(&function.name.text))
            .filter_map(|cases| {
                let name = &cases.name.text;
                let test = self
                    .tests
                    .iter()
                    .find(|test| cases_of(&test.name.text) == *name);
                let message = match test {
                    None => format!(
                        "Ninguna prueba usa estos casos: falta la función «{TEST_PREFIX}{}».",
                        &name[catalogo::testing::CASES_PREFIX.len()..]
                    ),
                    Some(test) if test.parameters.is_empty() => {
                        format!(
                            "«{}» no tiene parámetros para recibir estos casos.",
                            test.name.text
                        )
                    }
                    Some(_) if !cases.parameters.is_empty() => {
                        format!(
                            "«{name}» no puede tener parámetros: se llama sola, antes de la prueba."
                        )
                    }
                    Some(_) => return None,
                };

                Some(warn("CLRS_TEST_UNUSED_CASES", cases.name.location, message))
            })
    }

    /// Al escribir una prueba después de otra es fácil conservar la sangría.
    fn nested(&self) -> impl Iterator<Item = Problem> {
        all_statements(&self.program.main().statements)
            .into_iter()
            .filter_map(|(statement, owner)| {
                let function = function_of(statement)?;
                let name = &function.name.text;

                (is_test(name) || is_cases(name)).then_some(())?;
                Some(warn(
                    "CLRS_TEST_NESTED",
                    function.name.location,
                    format!(
                        "«{name}» no se ejecutará, porque está dentro de «{}». Quítale la sangría.",
                        owner?.full_name()
                    ),
                ))
            })
    }

    fn wrong_tags(&self, tags: Tags) -> impl Iterator<Item = Problem> {
        let starts: Vec<Position> = self
            .tests
            .iter()
            .map(|test| start_of(test.name.location))
            .collect();
        let misplaced = tags
            .lines
            .into_iter()
            .filter(move |line| {
                !line.tags.is_empty()
                    && line.target.is_none_or(|target| !starts.contains(&target))
            })
            .map(|line| {
                (
                    line.location,
                    "Estas etiquetas no son de ninguna prueba: escríbelas justo antes de una función «Probar…»."
                        .to_owned(),
                )
            });

        tags.problems
            .into_iter()
            .map(|problem| (problem.location, explain_tags(&problem)))
            .chain(misplaced)
            .map(|(location, message)| warn("CLRS_TEST_TAGS", location, message))
    }
}

fn explain_tags(problem: &TagProblem) -> String {
    match problem.kind {
        TagProblemKind::Singular => {
            format!("Escribe «{LABEL}», en plural, aunque sólo haya una.")
        }
        TagProblemKind::Empty => {
            format!("Faltan las etiquetas, separadas por comas: «{LABEL} humo, integracion».")
        }
        TagProblemKind::Invalid => format!(
            "«{}» no es una etiqueta: es una sola palabra, y varias se separan con comas.",
            problem.text
        ),
        TagProblemKind::LineComment => {
            format!("Las etiquetas sólo se leen en un comentario de bloque: /* {LABEL} humo */.")
        }
    }
}

/// Pruebas escritas en un archivo que no se ejecutará como tal. Uno que sólo declara funciones auxiliares no se avisa: lo
/// incluyen los de pruebas.
fn explain_other_file(program: &Program, index: &Index, path: &str) -> Option<Problem> {
    let statements = &program.main().statements;
    let first_check = |statement: &Statement| {
        index
            .mentions()
            .iter()
            .find(|mention| {
                mention.is_read
                    && mention.place.file == FileId::MAIN
                    && contains(statement.location, mention.place)
                    && is_check(index, mention.symbol)
            })
            .map(|mention| mention.place)
    };
    let test = statements.iter().find_map(|statement| {
        let function = function_of(statement).filter(|function| is_test(&function.name.text))?;

        first_check(statement).map(|_| function.name.location)
    });
    let place = test.or_else(|| {
        statements.iter().find_map(|statement| {
            let is_program = match &statement.kind {
                StatementKind::Function(function) => {
                    function.structure.is_none() && function.name.text == ENTRY_FUNCTION
                }
                _ => true,
            };

            is_program.then(|| first_check(statement)).flatten()
        })
    })?;
    let has_tests = statements
        .iter()
        .filter_map(function_of)
        .any(|function| is_test(&function.name.text));
    let file = path.rsplit('/').next().unwrap_or(path);
    let name = file.strip_suffix(".clrs").unwrap_or(file);
    let what = if has_tests {
        "Esta función no se ejecutará como una prueba"
    } else {
        "Las pruebas van en su propio archivo"
    };

    Some(Problem::new(
        "CLRS_TEST_OUTSIDE_FILE",
        Severity::Information,
        place,
        format!(
            "{what}: su nombre debe terminar en «{TEST_FILE_SUFFIX}», como «{name}{TEST_FILE_SUFFIX}»."
        ),
    ))
}

/// Si es una función de la biblioteca que comprueba algo. Preparar la entrada u obtener la salida no comprueba nada.
fn is_check(index: &Index, symbol: SymbolId) -> bool {
    let symbol = index.symbol(symbol);

    symbol.library == Some(Library::Testing)
        && !matches!(symbol.name.as_str(), SET_INPUT | GET_OUTPUT)
}

fn contains(outer: Location, inner: Location) -> bool {
    outer.file == inner.file
        && (outer.start_line, outer.start_column) <= (inner.start_line, inner.start_column)
        && (inner.end_line, inner.end_column) <= (outer.end_line, outer.end_column)
}

fn warn(code: &'static str, location: Location, message: String) -> Problem {
    Problem::new(code, Severity::Warning, location, message)
}
