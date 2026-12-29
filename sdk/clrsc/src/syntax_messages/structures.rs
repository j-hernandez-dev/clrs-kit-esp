//! Lo que puede fallar al declarar una estructura, dentro de ella o en su nombre.

use catalogo::memory::{self, Type};

use super::{Explainer, Explanation, may_have_structures};
use crate::parser::Rule;
use crate::tokens::Kind;

/// Los tipos de los ejemplos.
const INTEGER_32: &str = Type::Integer32.name();
const POINTER: &str = Type::Pointer.name();

impl Explainer<'_> {
    pub(super) fn explain_structure(&self) -> Option<Explanation> {
        if self.rule != Rule::Structure {
            return None;
        }

        let found = self.at(0);
        let start = self.line_start(self.position);
        let field = self.text(start);

        if found.is_reserved() && self.at(1) == Kind::Colon {
            return Some((self.explain_reserved(self.position), self.position));
        }
        if self.expects(Kind::Colon) {
            if found == Kind::EndOfLine {
                return Some((
                    format!(
                        "Falta el tipo del campo «{field}», por ejemplo «{field}: {INTEGER_32}»."
                    ),
                    start,
                ));
            }
            if let Some(message) = self.explain_missing_colon(field) {
                return Some((message, self.position));
            }
        }

        // Una estructura que empieza con otra cosa es una función sin sus paréntesis.
        if start.checked_sub(1).map(|previous| self.kind(previous)) == Some(Kind::Indent)
            && !self.expects(Kind::EndOfLine)
            && (self.expects(Kind::Colon) || start == self.position)
        {
            let header = start - 3;

            return Some((explain_missing_parentheses(self.text(header)), header));
        }

        Some((self.explain_field(field), self.position))
    }

    /// Lo que hay en lugar de los dos puntos de un campo.
    fn explain_missing_colon(&self, field: &str) -> Option<String> {
        let found = self.text(self.position);
        let next = self.text(self.position + 1);

        Some(match self.at(0) {
            Kind::Identifier if memory::is_type(field) => {
                format!("El nombre de un campo va antes de su tipo: «{found}: {field}».")
            }
            Kind::Identifier => {
                let value_type = if memory::is_type(found) {
                    found
                } else {
                    INTEGER_32
                };

                format!(
                    "Entre el nombre de un campo y su tipo va «:», como en «{field}: {value_type}»."
                )
            }
            Kind::Assignment if memory::is_type(next) => {
                format!("Entre el nombre de un campo y su tipo va «:», como en «{field}: {next}».")
            }
            Kind::Comma => format!(
                "Cada campo va en su propia línea, con su tipo, como «{field}: {INTEGER_32}»."
            ),
            _ => return None,
        })
    }

    /// Un campo cuyo tipo falla, o algo que no es un campo.
    fn explain_field(&self, field: &str) -> String {
        let found = self.at(0);

        if self.expects(Kind::Identifier) && self.at(-1) == Kind::Colon {
            let example = if found == Kind::Multiply {
                POINTER
            } else {
                INTEGER_32
            };

            return format!(
                "Después de «:» va el tipo del campo, como en «{field}: {example}», \
                 pero se encontró {}.",
                self.describe(self.position)
            );
        }

        if self.expects(Kind::EndOfLine) {
            return match found {
                Kind::LBracket => format!(
                    "Un campo no puede ser un arreglo. \
                     Usa un «{POINTER}» a un bloque, que se reserva aparte."
                ),
                Kind::Assignment => "Un campo no lleva un valor inicial: \
                     se le asigna después de reservar la estructura."
                    .to_owned(),
                _ => format!("Cada campo va en su propia línea, como «clave: {INTEGER_32}»."),
            };
        }

        if found == Kind::Indent {
            "La línea tiene más sangría de la esperada: la anterior no abre un bloque.".to_owned()
        } else {
            format!(
                "Dentro de una estructura sólo van sus campos, como «clave: {INTEGER_32}». \
                 Lo demás va fuera, sin esta sangría."
            )
        }
    }

    /// Un nombre solo en su línea.
    pub(super) fn explain_lonely_name(&self, start: usize) -> String {
        let name = self.text(start);

        if self.at(1) == Kind::Indent {
            return if self.at(3) == Kind::Colon {
                format!(
                    "La estructura «{name}» debe declararse en el nivel principal del archivo, \
                     sin sangría."
                )
            } else {
                explain_missing_parentheses(name)
            };
        }

        let hint = if self.tokens[start].location.start_column == 1 && may_have_structures(self) {
            format!(
                " Para declarar una estructura faltan debajo sus campos, como «clave: {INTEGER_32}»."
            )
        } else {
            String::new()
        };

        format!(
            "«{name}» solo no es una instrucción. Para llamar a una función faltan sus paréntesis: \
             «{name}()».{hint}"
        )
    }

    /// `clave: Entero32` donde no hay una estructura.
    pub(super) fn explain_misplaced_field(&self, start: usize) -> String {
        use Kind::{EndOfLine, Identifier, Indent, LParen, RParen};

        let header = [Identifier, LParen, RParen, EndOfLine, Indent];

        match start.checked_sub(header.len()) {
            Some(name) if self.matches(name, &header) => format!(
                "Una estructura se declara sin paréntesis: «{}».",
                self.text(name)
            ),
            _ => format!(
                "«{}» parece un campo, y sólo se declara dentro de una estructura: \
                 el nombre de ésta solo en su línea y, debajo con sangría, sus campos.",
                self.text(start)
            ),
        }
    }
}

fn explain_missing_parentheses(name: &str) -> String {
    format!("Si «{name}» es una función, faltan sus paréntesis: «{name}()».")
}
