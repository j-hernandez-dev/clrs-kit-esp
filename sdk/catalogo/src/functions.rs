//! Cómo se describe una función de biblioteca.

use std::collections::HashSet;

/// Los nombres de unas funciones, como constantes.
macro_rules! names {
    ($($(#[$note:meta])* $constant:ident = $name:literal,)*) => {
        $($(#[$note])* pub const $constant: &str = $name;)*
    };
}

pub(crate) use names;

/// Una función: qué recibe y qué devuelve.
#[derive(Debug)]
pub struct Function {
    /// Su nombre en CLRS.
    pub name: &'static str,
    /// Lo que recibe, en orden.
    pub parameters: &'static [Parameter],
    /// Lo que devuelve.
    pub returns: Returns,
    /// Si espera al disco, a la persona o a otra función. Un evento que necesita respuesta inmediata no
    /// puede llamarla.
    pub waits: bool,
    /// Cuántos de los últimos parámetros se pueden omitir.
    optional: usize,
}

/// Un dato que recibe una función.
#[derive(Debug)]
pub struct Parameter {
    /// Su nombre, como sale en las ayudas y en los errores.
    pub name: &'static str,
    /// Qué valores admite.
    pub accepts: Accepts,
}

/// Lo que devuelve una función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada uno se llama como lo que devuelve")]
pub enum Returns {
    Nothing,
    /// Siempre detiene el programa.
    Never,
    Number,
    Text,
    Boolean,
    Array,
    /// Un puntero, o NULO.
    Pointer,
    /// Depende de lo que recibe.
    Unknown,
}

/// Los valores que admite un parámetro.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Accepts {
    /// Cualquiera: la función lo comprueba al ejecutarse.
    Any,
    /// Un tipo de la memoria o una estructura del programa.
    Type,
    /// Un tipo, una estructura o un puntero.
    TypeOrValue,
    /// Un texto.
    Text,
    /// Un texto que no esté vacío.
    NonEmptyText,
    /// Un texto, o NULO.
    OptionalText,
    /// Un texto que no esté vacío, o NULO.
    OptionalNonEmptyText,
    /// Uno de estos textos.
    Choice(&'static [&'static str]),
    /// Uno de estos textos, o NULO.
    OptionalChoice(&'static [&'static str]),
    /// Un color: `#RRGGBB`, con mayúsculas o minúsculas.
    Color,
    /// VERDAD o FALSO.
    Boolean,
    /// Un número.
    Number,
    /// Un número, o NULO.
    OptionalNumber,
    /// Un número mayor que cero.
    PositiveNumber,
    /// Un número entre 0 y 1.
    Unit,
    /// Un número entero.
    Integer {
        /// El menor.
        minimum: i32,
        /// El mayor, si hay un límite.
        maximum: Option<i32>,
    },
    /// El identificador de un componente.
    Component,
    /// El identificador de una ventana, o NULO.
    OptionalComponent,
    /// Un arreglo de textos.
    Texts,
    /// Un arreglo de textos que no estén vacíos.
    NonEmptyTexts,
    /// Un arreglo de textos, números, valores lógicos o NULO.
    Row,
    /// Un arreglo de filas.
    Rows,
    /// Una fecha: `[año, mes, día]`.
    Date,
    /// Una hora: `[hora, minuto]` o `[hora, minuto, segundo]`.
    Time,
    /// La posición de una fila o -1, o un arreglo de posiciones.
    Selection,
    /// Un arreglo de filtros de archivos: `[nombre, [patrón, …]]`.
    Filters,
    /// Un arreglo de elementos con ramas: `[clave, clave de su rama o NULO, texto]`. Cada rama va antes que lo suyo.
    Nodes,
    /// Cualquier valor que no sea una función ni un puntero.
    Value,
    /// El nombre de una función del programa.
    Function,
}

/// Un valor que se conoce sin ejecutar el programa.
#[derive(Debug, Clone, PartialEq)]
#[allow(missing_docs, reason = "cada uno se llama como el valor")]
pub enum Constant {
    Null,
    Boolean(bool),
    Number(f64),
    Text(String),
    Array(Vec<Self>),
}

impl Function {
    /// Cuántos argumentos necesita.
    pub const fn minimum(&self) -> usize {
        self.parameters.len() - self.optional
    }

    /// La misma, con sus últimos parámetros opcionales.
    pub(crate) const fn with_optional(mut self, count: usize) -> Self {
        self.optional = count;
        self
    }

    /// La misma, que espera a algo de fuera.
    pub(crate) const fn waiting(mut self) -> Self {
        self.waits = true;
        self
    }
}

pub(crate) const fn function(
    name: &'static str,
    parameters: &'static [Parameter],
    returns: Returns,
) -> Function {
    Function {
        name,
        parameters,
        returns,
        waits: false,
        optional: 0,
    }
}

pub(crate) const fn parameter(name: &'static str, accepts: Accepts) -> Parameter {
    Parameter { name, accepts }
}

pub(crate) const fn any(name: &'static str) -> Parameter {
    parameter(name, Accepts::Any)
}

impl Accepts {
    /// Si admite un valor. De un tipo o una función, que no son valores, no se pregunta.
    pub fn admits(self, value: &Constant) -> bool {
        match self {
            Self::Any | Self::Type | Self::TypeOrValue => true,
            Self::Function => false,
            Self::Text => is_text(value, |_| true),
            Self::NonEmptyText | Self::Component => is_text(value, |text| !text.is_empty()),
            Self::OptionalComponent => *value == Constant::Null || Self::Component.admits(value),
            Self::OptionalText => *value == Constant::Null || Self::Text.admits(value),
            Self::OptionalNonEmptyText => {
                *value == Constant::Null || Self::NonEmptyText.admits(value)
            }
            Self::Choice(texts) => is_text(value, |text| texts.contains(&text)),
            Self::OptionalChoice(texts) => {
                *value == Constant::Null || Self::Choice(texts).admits(value)
            }
            Self::Boolean => matches!(value, Constant::Boolean(_)),
            Self::Unit => is_number(value, |number| (0.0..=1.0).contains(&number)),
            Self::Number => is_number(value, |_| true),
            Self::OptionalNumber => *value == Constant::Null || Self::Number.admits(value),
            Self::Color => is_text(value, |text| {
                text.strip_prefix('#').is_some_and(|code| {
                    code.len() == 6 && code.bytes().all(|digit| digit.is_ascii_hexdigit())
                })
            }),
            Self::PositiveNumber => is_number(value, |number| number > 0.0),
            Self::Integer { minimum, maximum } => is_number(value, |number| {
                number.fract() == 0.0
                    && number >= f64::from(minimum)
                    && maximum.is_none_or(|maximum| number <= f64::from(maximum))
            }),
            Self::Texts => is_array(value, |item| Self::Text.admits(item)),
            Self::NonEmptyTexts => is_array(value, |item| Self::NonEmptyText.admits(item)),
            Self::Row => is_array(value, |item| {
                matches!(item, Constant::Null | Constant::Boolean(_))
                    || Self::Text.admits(item)
                    || Self::Number.admits(item)
            }),
            Self::Rows => is_array(value, |row| Self::Row.admits(row)),
            Self::Date => integers(value).is_some_and(|date| is_date(&date)),
            Self::Time => integers(value).is_some_and(|time| {
                matches!(time.len(), 2 | 3)
                    && time[0] < 24.0
                    && time.iter().all(|part| (0.0..60.0).contains(part))
            }),
            Self::Selection => {
                Self::Integer {
                    minimum: -1,
                    maximum: None,
                }
                .admits(value)
                    || is_array(value, |item| {
                        Self::Integer {
                            minimum: 0,
                            maximum: None,
                        }
                        .admits(item)
                    })
            }
            Self::Filters => is_array(value, |filter| match filter {
                Constant::Array(parts) => {
                    matches!(&parts[..], [name, patterns] if Self::Text.admits(name) && Self::Texts.admits(patterns))
                }
                _ => false,
            }),
            Self::Nodes => are_nodes(value),
            Self::Value => match value {
                Constant::Number(number) => number.is_finite(),
                Constant::Array(items) => items.iter().all(|item| self.admits(item)),
                Constant::Null | Constant::Boolean(_) | Constant::Text(_) => true,
            },
        }
    }
}

/// El texto de un componente termina en el carácter nulo: lo que siguiera desaparecería.
fn is_text(value: &Constant, admits: impl Fn(&str) -> bool) -> bool {
    matches!(value, Constant::Text(text) if !text.contains('\0') && admits(text))
}

fn is_number(value: &Constant, admits: impl Fn(f64) -> bool) -> bool {
    matches!(value, Constant::Number(number) if number.is_finite() && admits(*number))
}

fn is_array(value: &Constant, admits: impl Fn(&Constant) -> bool) -> bool {
    is_list(value, admits)
}

fn is_list<'a>(value: &'a Constant, admits: impl FnMut(&'a Constant) -> bool) -> bool {
    matches!(value, Constant::Array(items) if items.iter().all(admits))
}

/// Los números de un arreglo, si todos son enteros.
fn integers(value: &Constant) -> Option<Vec<f64>> {
    let Constant::Array(items) = value else {
        return None;
    };

    items
        .iter()
        .map(|item| match item {
            Constant::Number(number) if number.is_finite() && number.fract() == 0.0 => {
                Some(*number)
            }
            _ => None,
        })
        .collect()
}

fn is_date(date: &[f64]) -> bool {
    let &[year, month, day] = date else {
        return false;
    };
    let is_leap = year % 4.0 == 0.0 && (year % 100.0 != 0.0 || year % 400.0 == 0.0);
    let last = match month {
        2.0 => {
            if is_leap {
                29.0
            } else {
                28.0
            }
        }
        4.0 | 6.0 | 9.0 | 11.0 => 30.0,
        _ => 31.0,
    };

    (1.0..=12.0).contains(&month) && (1.0..=last).contains(&day)
}

/// Si cada clave es distinta y cada rama va antes que lo que tiene. Así no puede haber vueltas.
fn are_nodes(value: &Constant) -> bool {
    let mut keys = HashSet::new();

    is_list(value, |node| {
        let Constant::Array(parts) = node else {
            return false;
        };
        let [key, parent, text] = &parts[..] else {
            return false;
        };
        let Constant::Text(name) = key else {
            return false;
        };

        Accepts::NonEmptyText.admits(key)
            && Accepts::Text.admits(text)
            && match parent {
                Constant::Null => true,
                Constant::Text(parent) => keys.contains(parent.as_str()),
                _ => false,
            }
            && keys.insert(name.as_str())
    })
}

#[cfg(test)]
mod tests {
    use super::{Accepts, Constant};

    fn text(text: &str) -> Constant {
        Constant::Text(text.to_owned())
    }

    #[test]
    fn a_domain_only_admits_its_values() {
        let natural = Accepts::Integer {
            minimum: 0,
            maximum: Some(31),
        };

        assert!(Accepts::Text.admits(&text("")) && !Accepts::Text.admits(&text("a\0b")));
        assert!(Accepts::Component.admits(&text("a")) && !Accepts::Component.admits(&text("")));
        assert!(Accepts::OptionalComponent.admits(&Constant::Null));
        assert!(Accepts::Choice(&["claro"]).admits(&text("claro")));
        assert!(!Accepts::Choice(&["claro"]).admits(&text("Claro")));
        assert!(natural.admits(&Constant::Number(31.0)));
        for number in [-1.0, 0.5, 32.0] {
            assert!(!natural.admits(&Constant::Number(number)), "{number}");
        }
        assert!(!Accepts::PositiveNumber.admits(&Constant::Number(0.0)));
        assert!(Accepts::OptionalNumber.admits(&Constant::Null));
        assert!(Accepts::Color.admits(&text("#1f6CC9")));
        for color in [
            "", "#", "1F6CC9", "#1F6CC", "#1F6CC90", "#1F6CCG", "#ñññ", "rojo",
        ] {
            assert!(!Accepts::Color.admits(&text(color)), "{color}");
        }
        assert!(Accepts::Row.admits(&Constant::Array(vec![Constant::Null, text("a")])));
        assert!(!Accepts::Row.admits(&Constant::Array(vec![Constant::Array(Vec::new())])));
        assert!(Accepts::Value.admits(&Constant::Array(vec![Constant::Array(Vec::new())])));
    }

    #[test]
    fn dates_times_and_nodes_have_their_own_rules() {
        let numbers =
            |items: &[f64]| Constant::Array(items.iter().copied().map(Constant::Number).collect());

        for (date, is_valid) in [
            ([2024.0, 2.0, 29.0], true),
            ([2023.0, 2.0, 29.0], false),
            ([1900.0, 2.0, 29.0], false),
            ([2026.0, 4.0, 31.0], false),
            ([2026.0, 13.0, 1.0], false),
        ] {
            assert_eq!(Accepts::Date.admits(&numbers(&date)), is_valid, "{date:?}");
        }
        for (time, is_valid) in [
            (&[23.0, 59.0][..], true),
            (&[0.0, 0.0, 0.0], true),
            (&[24.0, 0.0], false),
            (&[1.0, 60.0], false),
            (&[1.0], false),
        ] {
            assert_eq!(Accepts::Time.admits(&numbers(time)), is_valid, "{time:?}");
        }

        let nodes = |nodes: &[(&str, Option<&str>)]| {
            Constant::Array(
                nodes
                    .iter()
                    .map(|(key, parent)| {
                        Constant::Array(vec![
                            text(key),
                            parent.map_or(Constant::Null, text),
                            text(""),
                        ])
                    })
                    .collect(),
            )
        };

        assert!(Accepts::Nodes.admits(&nodes(&[("a", None), ("b", Some("a"))])));
        assert!(!Accepts::Nodes.admits(&nodes(&[("b", Some("a")), ("a", None)])));
        assert!(!Accepts::Nodes.admits(&nodes(&[("a", None), ("a", None)])));
        assert!(!Accepts::Nodes.admits(&nodes(&[("a", Some("a"))])));
    }
}
