//! Cómo se nombra algo en un error.

use std::fmt::{self, Display, Write};

use catalogo::number_text;

use crate::value::Packed;

/// Cómo se escribió lo que se usa. El texto sólo se forma si hay que explicar un error.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Name<'a> {
    /// No se sabe: es el resultado de otra operación.
    Unknown,
    Text(&'a str),
    /// `nombre[fila]…`, con los índices que ya se usaron.
    Row(&'a str, &'a [Packed]),
}

impl Display for Name<'_> {
    fn fmt(&self, text: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unknown => Ok(()),
            Self::Text(name) => text.write_str(name),
            Self::Row(name, indexes) => {
                text.write_str(name)?;
                for index in *indexes {
                    text.write_char('[')?;
                    // Un índice que ya se usó es un número.
                    if let Some(number) = index.as_number() {
                        text.write_str(&number_text(number))?;
                    }
                    text.write_char(']')?;
                }
                Ok(())
            }
        }
    }
}

impl Name<'_> {
    pub const fn is_known(self) -> bool {
        !matches!(self, Self::Unknown)
    }

    /// Lo mismo sin los paréntesis que lo rodean: `(*p).campo` habla de `*p`.
    pub fn plain(self) -> String {
        let text = self.to_string();

        text.strip_prefix('(')
            .and_then(|rest| rest.strip_suffix(')'))
            .map_or_else(|| text.clone(), str::to_owned)
    }

    /// Entre comillas, sin los paréntesis que lo rodean.
    pub fn quoted(self) -> String {
        format!("«{}»", self.plain())
    }
}

/// «a», «a» y «b», o «a», «b» y «c».
pub(super) fn list_names<'a>(names: impl IntoIterator<Item = &'a str>) -> String {
    let quoted: Vec<_> = names.into_iter().map(|name| format!("«{name}»")).collect();

    match quoted.as_slice() {
        [] => String::new(),
        [only] => only.clone(),
        [others @ .., last] => format!("{} y {last}", others.join(", ")),
    }
}

#[cfg(test)]
mod tests {
    use super::{Name, list_names};
    use crate::value::Packed;

    #[test]
    fn a_name_is_written_as_in_the_program() {
        let indexes = [Packed::number(1.0), Packed::number(20.0)];

        assert_eq!(Name::Row("m", &indexes).to_string(), "m[1][20]");
        assert_eq!(Name::Text("(*p)").quoted(), "«*p»");
        assert_eq!(Name::Text("(a)[0]").quoted(), "«(a)[0]»");
        assert_eq!(list_names(["x"]), "«x»");
        assert_eq!(list_names(["x", "y", "z"]), "«x», «y» y «z»");
    }
}
