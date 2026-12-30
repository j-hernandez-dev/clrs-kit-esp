//! Los datos que van y vienen entre un programa y sus componentes.
//!
//! No son los valores de la máquina, que viven en su almacén y en su hilo: son copias que puede leer quien dibuja.

pub use catalogo::Constant as Datum;

use super::Problem;
use super::choices::Choice;

/// Un dato que ya se sabe de qué clase es, porque el catálogo lo comprobó.
pub(super) trait Admitted {
    fn text(&self) -> String;
    fn optional_text(&self) -> Option<String>;
    fn number(&self) -> f64;
    fn boolean(&self) -> bool;
    fn items(&self) -> &[Datum];
    fn texts(&self) -> Vec<String>;
    fn choice<C: Choice>(&self) -> C;
    fn optional_choice<C: Choice>(&self) -> Option<C>;
    /// Un entero. Uno que no cabe en 32 bits no vale para nada que se dibuje.
    fn integer(&self) -> Result<i32, Problem>;
}

impl Admitted for Datum {
    fn text(&self) -> String {
        match self {
            Self::Text(text) => text.clone(),
            _ => String::new(),
        }
    }

    fn optional_text(&self) -> Option<String> {
        matches!(self, Self::Text(_)).then(|| self.text())
    }

    fn number(&self) -> f64 {
        match self {
            Self::Number(number) => *number,
            _ => 0.0,
        }
    }

    fn boolean(&self) -> bool {
        *self == Self::Boolean(true)
    }

    fn items(&self) -> &[Datum] {
        match self {
            Self::Array(items) => items,
            _ => &[],
        }
    }

    fn texts(&self) -> Vec<String> {
        self.items().iter().map(Admitted::text).collect()
    }

    fn choice<C: Choice>(&self) -> C {
        self.optional_choice()
            .expect("el catálogo sólo admite las que existen")
    }

    fn optional_choice<C: Choice>(&self) -> Option<C> {
        match self {
            Self::Text(name) => C::from_name(name),
            _ => None,
        }
    }

    fn integer(&self) -> Result<i32, Problem> {
        let number = self.number();

        if (f64::from(i32::MIN)..=f64::from(i32::MAX)).contains(&number) {
            #[allow(clippy::cast_possible_truncation, reason = "ya se comprobó que cabe")]
            Ok(number as i32)
        } else {
            Err(Problem::InvalidArgument)
        }
    }
}

/// Un valor de un componente, como dato.
pub(super) trait AsDatum {
    fn datum(&self) -> Datum;
}

impl AsDatum for str {
    fn datum(&self) -> Datum {
        Datum::Text(self.to_owned())
    }
}

impl AsDatum for String {
    fn datum(&self) -> Datum {
        Datum::Text(self.clone())
    }
}

impl AsDatum for bool {
    fn datum(&self) -> Datum {
        Datum::Boolean(*self)
    }
}

impl AsDatum for f64 {
    fn datum(&self) -> Datum {
        Datum::Number(*self)
    }
}

impl AsDatum for i32 {
    fn datum(&self) -> Datum {
        Datum::Number(f64::from(*self))
    }
}

impl AsDatum for usize {
    fn datum(&self) -> Datum {
        #[allow(clippy::cast_precision_loss, reason = "ninguna lista es tan larga")]
        Datum::Number(*self as f64)
    }
}

impl<T: AsDatum> AsDatum for Option<T> {
    fn datum(&self) -> Datum {
        self.as_ref().map_or(Datum::Null, AsDatum::datum)
    }
}

impl<T: AsDatum> AsDatum for [T] {
    fn datum(&self) -> Datum {
        Datum::Array(self.iter().map(AsDatum::datum).collect())
    }
}

impl<T: AsDatum> AsDatum for Vec<T> {
    fn datum(&self) -> Datum {
        self.as_slice().datum()
    }
}

/// El índice de lo elegido, o -1 si no hay nada.
pub(super) fn index_datum(index: Option<usize>) -> Datum {
    index.map_or(Datum::Number(-1.0), |index| index.datum())
}

/// Una opción, por su nombre.
pub(super) fn choice_datum(choice: impl Choice) -> Datum {
    choice.name().datum()
}

/// El índice que elige un dato: nada, si es -1. Falla si no hay tantos.
pub(super) fn chosen_index(value: &Datum, count: usize) -> Result<Option<usize>, Problem> {
    let index = value.integer()?;

    match usize::try_from(index) {
        Ok(index) if index < count => Ok(Some(index)),
        Ok(_) => Err(Problem::InvalidValue),
        Err(_) => Ok(None),
    }
}
