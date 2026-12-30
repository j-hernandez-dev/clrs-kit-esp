//! Las pruebas que declara un archivo, sin ejecutarlo ni mirar los que incluye: las de ellos no son suyas.

use catalogo::testing::{is_test, title_of};
use clrsc::ast::StatementKind;
use clrsc::{Location, read_file};

use crate::problems::Problem;
use crate::tags::read_tags;
use crate::text::{Text, start_of};

/// Una prueba de un archivo.
#[derive(Debug, PartialEq, Eq)]
pub struct TestFunction {
    /// El nombre de su función.
    pub name: String,
    /// Cómo se lee en los resultados.
    pub title: String,
    /// Sus etiquetas, sin repetir.
    pub tags: Vec<String>,
    /// Si recibe datos: entonces tiene varios casos, y sólo se conocen al ejecutarla.
    pub has_cases: bool,
    /// Dónde está su nombre.
    pub location: Location,
}

/// Las pruebas de un texto, en su orden. El error, si no se puede leer: entonces no se sabe cuáles hay.
pub fn find_tests(source: &str) -> Result<Vec<TestFunction>, Option<Box<Problem>>> {
    let file = read_file(source)
        .map_err(|error| Problem::from_error(error).into_iter().next().map(Box::new))?;
    let lines = read_tags(&Text::new(source)).lines;

    Ok(file
        .statements
        .iter()
        .filter_map(|statement| match &statement.kind {
            StatementKind::Function(function)
                if function.structure.is_none() && is_test(&function.name.text) =>
            {
                Some(function)
            }
            _ => None,
        })
        .map(|function| {
            let start = start_of(function.name.location);
            let mut tags: Vec<String> = Vec::new();

            for tag in lines
                .iter()
                .filter(|line| line.target == Some(start))
                .flat_map(|line| &line.tags)
            {
                if !tags.contains(tag) {
                    tags.push(tag.clone());
                }
            }
            TestFunction {
                name: function.name.text.to_string(),
                title: title_of(&function.name.text),
                tags,
                has_cases: !function.parameters.is_empty(),
                location: function.name.location,
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::find_tests;

    #[test]
    fn the_tests_of_a_file_are_listed_with_their_tags() {
        let source = "/* @etiquetas humo, Integración */\n/* @etiquetas humo, lenta */\nProbarTodo()\n    x = 1\n\nCasosConDatos()\n    retornar [[\"vacío\", []]]\n\nProbarConDatos(caso, A[])\n    x = 1\n\nAyudar(n)\n    x = n\n";
        let found: Vec<_> = find_tests(source)
            .unwrap()
            .into_iter()
            .map(|test| {
                (
                    test.name,
                    test.title,
                    test.tags,
                    test.has_cases,
                    test.location.start_line,
                )
            })
            .collect();
        let text = str::to_owned;

        assert_eq!(
            found,
            [
                (
                    text("ProbarTodo"),
                    text("Todo"),
                    ["humo", "integracion", "lenta"].map(text).to_vec(),
                    false,
                    3
                ),
                (
                    text("ProbarConDatos"),
                    text("Con datos"),
                    Vec::new(),
                    true,
                    9
                ),
            ]
        );
    }

    #[test]
    fn a_text_that_cannot_be_read_says_why() {
        let problem = find_tests("ProbarA()\n    x = 1\nProbarB(\n")
            .unwrap_err()
            .unwrap();

        assert_eq!(problem.location.unwrap().start_line, 3);
        // Un archivo sin pruebas no es un problema.
        assert_eq!(find_tests("escribir 1\n").unwrap(), []);
    }
}
