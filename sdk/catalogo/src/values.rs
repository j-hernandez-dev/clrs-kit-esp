//! Los valores de CLRS: cómo se nombra cada clase y por qué no se puede hacer algo con ellos.
//!
//! El compilador avisa de lo que falla siempre, y la máquina virtual, de lo demás. Los dos lo dicen
//! igual.

use crate::numbers::{number_text, read_number};

/// El mayor índice de un arreglo.
pub const MAXIMUM_INDEX: f64 = 4_294_967_294.0;

/// Una clase de valor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada una se llama como el valor")]
pub enum Kind {
    Number,
    Text,
    Boolean,
    Null,
    Array,
    Function,
    Pointer,
}

impl Kind {
    /// Como se nombra en un mensaje: «un número».
    pub const fn describe(self) -> &'static str {
        match self {
            Self::Number => "un número",
            Self::Text => "una cadena",
            Self::Boolean => "un valor lógico",
            Self::Null => "NULO",
            Self::Array => "un arreglo",
            Self::Function => "una función",
            Self::Pointer => "un puntero",
        }
    }
}

/// «un número», «un número o una cadena», «un número, una cadena o NULO».
pub fn describe_kinds(kinds: &[Kind]) -> String {
    let names: Vec<_> = kinds.iter().map(|kind| kind.describe()).collect();

    match names.as_slice() {
        [] => String::new(),
        [only] => (*only).to_owned(),
        [others @ .., last] => format!("{} o {last}", others.join(", ")),
    }
}

/// Si un número sirve como índice.
pub fn is_index(number: f64) -> bool {
    number.fract() == 0.0 && (0.0..=MAXIMUM_INDEX).contains(&number)
}

/// Por qué algo no tiene posiciones y qué hacer. `kinds` son las clases de valor que puede tener.
pub fn explain_not_indexable(name: &str, kinds: &[Kind], is_write: bool) -> String {
    match kinds {
        [Kind::Null] => format!(
            "«{name}» vale NULO y no tiene posiciones. Crea antes el arreglo con «{name} = []»."
        ),
        [Kind::Text] => format!(
            "«{name}» es una cadena y sus caracteres no se pueden cambiar. \
             Crea otra cadena, por ejemplo con «Reemplazar» o uniendo partes con «+»."
        ),
        [Kind::Function] => format!(
            "«{name}» es una función y no tiene posiciones. \
             Para usar lo que devuelve, llámala y guarda el resultado en una variable."
        ),
        _ => {
            let hint = if is_write {
                format!(
                    "Para guardar valores por posición, crea antes el arreglo con «{name} = []»."
                )
            } else {
                "Sólo se leen posiciones de arreglos y cadenas.".to_owned()
            };

            format!(
                "«{name}» contiene {} y no tiene posiciones. {hint}",
                describe_kinds(kinds)
            )
        }
    }
}

/// Por qué un número no sirve como índice.
pub fn explain_number_index(name: &str, index: f64) -> String {
    if index > MAXIMUM_INDEX {
        return format!(
            "El índice {} de «{name}» es demasiado grande para un arreglo.",
            number_text(index)
        );
    }

    let hint = if index > 0.0 && index.fract() != 0.0 {
        " Para obtener un entero de una división, usa «Piso»."
    } else {
        ""
    };

    format!(
        "El índice de «{name}» debe ser un número entero mayor o igual que cero, y es {}.{hint}",
        number_text(index)
    )
}

/// Por qué algo que no es un número no sirve como índice. `text` es la cadena, si es una.
pub fn explain_index_kind(name: &str, kind: Kind, text: Option<&str>) -> String {
    let is_written_number = text
        .filter(|text| !text.trim().is_empty())
        .and_then(read_number)
        .is_some_and(is_index);
    let hint = if is_written_number {
        " Conviértela con «ANumero»."
    } else {
        ""
    };

    format!(
        "El índice de «{name}» debe ser un número entero, y es {}.{hint}",
        kind.describe()
    )
}

/// Por qué una función de biblioteca no admite un valor. `kinds` son las clases que admite.
pub fn explain_argument_kind(name: &str, kinds: &[Kind], received: Kind) -> String {
    format!(
        "«{name}» necesita {}, y recibió {}.",
        describe_kinds(kinds),
        received.describe()
    )
}

/// Por qué no se puede llamar a una función con esa cantidad de argumentos. `minimum` es cuántos necesita y `maximum`,
/// cuántos admite. `place` dice dónde están los que se dan: casi siempre, «aquí».
pub fn explain_argument_count(
    name: &str,
    minimum: usize,
    maximum: usize,
    received: usize,
    place: &str,
) -> String {
    let accepted = match maximum {
        0 => "no recibe argumentos".to_owned(),
        _ if minimum < maximum => format!("recibe {minimum} o {maximum} argumentos"),
        1 => "recibe 1 argumento".to_owned(),
        _ => format!("recibe {maximum} argumentos"),
    };
    let given = if received == 0 {
        "no hay ninguno".to_owned()
    } else {
        format!("hay {received}")
    };

    format!("«{name}» {accepted}, y {place} {given}.")
}

#[cfg(test)]
mod tests {
    use super::{
        Kind, describe_kinds, explain_index_kind, explain_not_indexable, explain_number_index,
        is_index,
    };

    #[test]
    fn an_index_is_a_whole_number_that_fits() {
        assert!(is_index(0.0) && is_index(-0.0) && is_index(4_294_967_294.0));
        for number in [-1.0, 0.5, 4_294_967_295.0, f64::NAN, f64::INFINITY] {
            assert!(!is_index(number), "{number}");
        }
    }

    #[test]
    fn each_problem_says_how_to_fix_it() {
        assert!(explain_number_index("A", 2.5).ends_with("usa «Piso»."));
        assert!(explain_number_index("A", 1e10).contains("demasiado grande"));
        assert!(explain_index_kind("A", Kind::Text, Some(" 3 ")).ends_with("con «ANumero»."));
        assert!(explain_index_kind("A", Kind::Text, Some("x")).ends_with("una cadena."));
        assert!(explain_not_indexable("A", &[Kind::Null], false).contains("«A = []»"));
        assert_eq!(
            describe_kinds(&[Kind::Number, Kind::Text, Kind::Null]),
            "un número, una cadena o NULO"
        );
    }
}
