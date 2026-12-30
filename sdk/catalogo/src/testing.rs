//! `clrs.lib.tst`: las pruebas de un programa, y cómo se llaman sus archivos y sus funciones.

use crate::functions::{Function, Returns, any, function, names};

names! {
    /// Comprueba que dos valores son iguales.
    ASSERT_EQUAL = "AfirmarIgual",
    /// Comprueba que no lo son.
    ASSERT_NOT_EQUAL = "AfirmarDistinto",
    /// Comprueba que una condición se cumple.
    ASSERT_TRUE = "AfirmarVerdadero",
    /// Comprueba que no se cumple.
    ASSERT_FALSE = "AfirmarFalso",
    /// Comprueba que dos números son casi iguales.
    ASSERT_CLOSE = "AfirmarAproximado",
    /// Comprueba que un arreglo o una cadena contiene algo.
    ASSERT_CONTAINS = "AfirmarContiene",
    /// Comprueba que una función falla. La recibe con sus argumentos en un arreglo.
    ASSERT_ERROR = "AfirmarError",
    /// Hace fallar la prueba.
    FAIL_TEST = "FallarPrueba",
    /// Termina la prueba sin aprobarla ni fallarla.
    SKIP_TEST = "OmitirPrueba",
    /// Da lo que recibirá `leer`.
    SET_INPUT = "PrepararEntrada",
    /// Da lo que escribió `escribir`.
    GET_OUTPUT = "ObtenerSalida",
}

pub(crate) const FUNCTIONS: &[Function] = &[
    function(
        ASSERT_EQUAL,
        &[any("esperado"), any("obtenido")],
        Returns::Nothing,
    ),
    function(
        ASSERT_NOT_EQUAL,
        &[any("noEsperado"), any("obtenido")],
        Returns::Nothing,
    ),
    function(ASSERT_TRUE, &[any("condicion")], Returns::Nothing),
    function(ASSERT_FALSE, &[any("condicion")], Returns::Nothing),
    function(
        ASSERT_CLOSE,
        &[any("esperado"), any("obtenido"), any("tolerancia")],
        Returns::Nothing,
    ),
    function(
        ASSERT_CONTAINS,
        &[any("elemento"), any("coleccion")],
        Returns::Nothing,
    ),
    function(
        ASSERT_ERROR,
        &[any("funcion"), any("argumentos")],
        Returns::Text,
    )
    .waiting(),
    function(FAIL_TEST, &[any("mensaje")], Returns::Never),
    function(SKIP_TEST, &[any("motivo")], Returns::Never),
    function(SET_INPUT, &[any("lineas")], Returns::Nothing),
    function(GET_OUTPUT, &[], Returns::Array),
];

/// Cómo termina el nombre de un archivo de pruebas.
pub const TEST_FILE_SUFFIX: &str = ".prueba.clrs";

/// Cómo empieza el nombre de una prueba.
pub const TEST_PREFIX: &str = "Probar";

/// Cómo empieza el de la función que le da sus casos.
pub const CASES_PREFIX: &str = "Casos";

/// Lo que se dice de un archivo de pruebas que no tiene ninguna.
pub const NO_TESTS: &str = "Este archivo no tiene pruebas. Cada una es una función cuyo nombre empieza con «Probar» seguido de una \
                            mayúscula o un número, como «ProbarOrdenar».";

/// Lo que sigue a un prefijo, si es otra palabra: «Probarla» no es una prueba.
fn after<'a>(name: &'a str, prefix: &str) -> Option<&'a str> {
    name.strip_prefix(prefix)
        .filter(|rest| rest.starts_with(|c: char| c.is_ascii_uppercase() || c.is_ascii_digit()))
}

/// Si un archivo es de pruebas, por su ruta o su nombre.
pub fn is_test_file(path: &str) -> bool {
    path.ends_with(TEST_FILE_SUFFIX)
}

/// Si una función con ese nombre es una prueba.
pub fn is_test(name: &str) -> bool {
    after(name, TEST_PREFIX).is_some()
}

/// Si da los casos de una prueba.
pub fn is_cases(name: &str) -> bool {
    after(name, CASES_PREFIX).is_some()
}

/// Cómo se llama la función que da los casos de una prueba: `CasosOrdenar`, los de `ProbarOrdenar`.
pub fn cases_of(test: &str) -> String {
    after(test, TEST_PREFIX).map_or_else(|| test.to_owned(), |rest| format!("{CASES_PREFIX}{rest}"))
}

/// El nombre de una prueba como se lee en los resultados: `ProbarConRepetidos` es «Con repetidos». Las siglas conservan
/// sus mayúsculas.
pub fn title_of(test: &str) -> String {
    let words = split_words(after(test, TEST_PREFIX).unwrap_or(test));
    let last = words.len().saturating_sub(1);
    let words: Vec<_> = words
        .into_iter()
        .enumerate()
        .map(|(index, word)| {
            // Las palabras de una letra que unen a otras: «MenorOIgual».
            let is_linking = index < last && matches!(word, "A" | "E" | "O" | "U" | "Y");
            let is_acronym = !is_linking && !word.contains(|c: char| c.is_ascii_lowercase());

            if index == 0 || is_acronym {
                word.to_owned()
            } else {
                word.to_ascii_lowercase()
            }
        })
        .collect();

    words.join(" ")
}

/// Las palabras de un nombre, que empiezan en una mayúscula, y sus números.
fn split_words(name: &str) -> Vec<&str> {
    let bytes = name.as_bytes();
    let run = |from: usize, is_part: fn(&u8) -> bool| {
        from + bytes[from..]
            .iter()
            .take_while(|byte| is_part(byte))
            .count()
    };
    let mut words = Vec::new();
    let mut start = 0;

    while start < bytes.len() {
        let capitals = run(start, u8::is_ascii_uppercase);
        let end = if capitals > start {
            let small = run(capitals, u8::is_ascii_lowercase);

            // En «CSVVacio», la última mayúscula es de la palabra siguiente.
            match capitals - start {
                1 => small,
                _ if small > capitals => capitals - 1,
                _ => capitals,
            }
        } else if bytes[start].is_ascii_digit() {
            run(start, u8::is_ascii_digit)
        } else {
            run(start, u8::is_ascii_lowercase)
        };

        if end > start {
            words.push(&name[start..end]);
            start = end;
        } else {
            // Un guion bajo sólo separa.
            start += name[start..].chars().next().map_or(1, char::len_utf8);
        }
    }
    words
}

#[cfg(test)]
mod tests {
    use super::{cases_of, is_cases, is_test, is_test_file, title_of};

    #[test]
    fn a_name_says_what_is_a_test() {
        for (path, expected) in [
            ("orden.prueba.clrs", true),
            ("orden.clrs", false),
            ("prueba.clrs", false),
            ("a.prueba.clrs.txt", false),
        ] {
            assert_eq!(is_test_file(path), expected, "{path}");
        }
        for (name, expected) in [
            ("ProbarOrden", true),
            ("Probar2", true),
            ("Probar", false),
            ("Probarla", false),
            ("probarOrden", false),
            ("Probar_orden", false),
        ] {
            assert_eq!(is_test(name), expected, "{name}");
        }
        assert!(is_cases("CasosOrden") && !is_cases("Casosa"));
        assert_eq!(cases_of("ProbarOrden"), "CasosOrden");
    }

    #[test]
    fn a_test_is_read_as_a_sentence() {
        for (name, title) in [
            ("ProbarConRepetidos", "Con repetidos"),
            ("Probar2Numeros", "2 numeros"),
            ("ProbarLeerCSV", "Leer CSV"),
            ("ProbarCSVVacio", "CSV vacio"),
            ("ProbarMenorOIgual", "Menor o igual"),
            ("ProbarArregloA", "Arreglo A"),
            ("ProbarA", "A"),
            ("ProbarSuma_deDos", "Suma de dos"),
        ] {
            assert_eq!(title_of(name), title);
        }
    }
}
