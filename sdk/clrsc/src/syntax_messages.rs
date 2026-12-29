//! Explica por qué un programa no cumple la gramática.
//!
//! La gramática sólo dice en qué símbolo falló y qué cabía ahí. Primero se buscan los errores más
//! comunes, que tienen su propia explicación; si no es ninguno, se resume lo que se esperaba.

mod structures;

use bytecode::number_text;
use catalogo::{Library, memory};

use crate::errors::{Detail, Error, Phase};
use crate::location::Location;
use crate::parser::{EXPRESSION, Rule, Unexpected};
use crate::tokens::{Kind, Token};

/// Cuánto se muestra de un símbolo largo, como una cadena.
const MAXIMUM_TEXT: usize = 40;

/// Los operadores que van entre dos valores.
const OPERATORS: &[Kind] = &[
    Kind::Power,
    Kind::Multiply,
    Kind::Divide,
    Kind::Mod,
    Kind::Plus,
    Kind::Minus,
    Kind::Equal,
    Kind::NotEqual,
    Kind::LessThan,
    Kind::GreaterThan,
    Kind::LessOrEqual,
    Kind::GreaterOrEqual,
    Kind::And,
    Kind::Or,
];

/// El error de un programa que no cabe en el árbol. No está en un lugar concreto.
pub(crate) fn too_many_levels() -> Error {
    Error {
        phase: Phase::Syntax,
        message:
            "El programa tiene demasiados niveles, uno dentro de otro, para poder analizarlo. \
            Divídelo en variables o funciones."
                .to_owned(),
        location: None,
        details: Vec::new(),
    }
}

/// El error de unos números que no caben en 64 bits.
pub(crate) fn numbers_out_of_range(places: Vec<Location>) -> Error {
    let message = format!(
        "El número es demasiado grande: el mayor es {}.",
        number_text(f64::MAX)
    );

    Error::several(
        Phase::Syntax,
        places
            .into_iter()
            .map(|location| Detail::new(message.clone(), location))
            .collect(),
    )
}

/// El error de un símbolo que no va donde está.
pub(crate) fn explain(source: &str, tokens: &[Token], failure: &Unexpected) -> Error {
    let explainer = Explainer {
        source,
        tokens,
        position: failure.position,
        expected: &failure.expected,
        rule: failure.rule,
    };
    let (message, position) = explainer.explain();

    Error::single(Phase::Syntax, message, explainer.location_of(position))
}

/// Un mensaje y el símbolo que señala.
type Explanation = (String, usize);

struct Explainer<'a> {
    source: &'a str,
    tokens: &'a [Token],
    /// El símbolo que falló.
    position: usize,
    /// Lo que cabía en su lugar. Nada, si el programa ya podía terminar.
    expected: &'a [Kind],
    rule: Rule,
}

impl<'a> Explainer<'a> {
    fn explain(&self) -> Explanation {
        self.explain_include()
            .or_else(|| self.explain_structure())
            .or_else(|| self.explain_declaration())
            .or_else(|| self.explain_arrow())
            .or_else(|| self.explain_name())
            .or_else(|| self.explain_method_without_parentheses())
            .or_else(|| self.explain_place())
            .or_else(|| self.explain_operator())
            .or_else(|| self.explain_unclosed_group())
            .or_else(|| self.explain_extra())
            .or_else(|| self.explain_misused())
            .unwrap_or_else(|| (self.summarize(), self.position))
    }

    // ---- Símbolos

    /// El que está a cierta distancia del que falló, hacia atrás si es negativa.
    fn at(&self, distance: isize) -> Kind {
        self.position
            .checked_add_signed(distance)
            .map_or(Kind::EndOfFile, |position| self.kind(position))
    }

    fn kind(&self, position: usize) -> Kind {
        self.tokens
            .get(position)
            .map_or(Kind::EndOfFile, |token| token.kind)
    }

    /// Si desde una posición están exactamente estos.
    fn matches(&self, position: usize, kinds: &[Kind]) -> bool {
        kinds
            .iter()
            .enumerate()
            .all(|(distance, kind)| self.kind(position + distance) == *kind)
    }

    /// El texto de uno que está en el programa.
    fn text(&self, position: usize) -> &'a str {
        self.tokens
            .get(position)
            .filter(|token| token.kind.is_written())
            .map_or("", |token| token.text(self.source))
    }

    /// Cómo se nombra uno en un mensaje.
    fn describe(&self, position: usize) -> String {
        // La sangría sólo cambia al empezar otra línea.
        if self.kind(position).is_structure() {
            return "el final de la línea".to_owned();
        }

        let text = self.text(position);

        if text.is_empty() {
            "el final del archivo".to_owned()
        } else {
            match shorten(text) {
                Some(start) => format!("«{start}…»"),
                None => format!("«{text}»"),
            }
        }
    }

    /// Lo que se señala. El final de una línea no ocupa lugar en el texto: en su lugar va lo último
    /// escrito.
    fn location_of(&self, position: usize) -> Location {
        // Lo que sobra es la sangría: se ve al principio de su línea.
        let is_visible = |token: &&Token| {
            token.kind.is_written() || (token.kind == Kind::Indent && self.rule != Rule::Structure)
        };

        self.tokens
            .get(position)
            .filter(is_visible)
            .or_else(|| {
                self.tokens[..self.position]
                    .iter()
                    .rfind(|token| token.kind.is_written())
            })
            .map_or(Location::START, |token| token.location)
    }

    /// El primero de la instrucción que contiene a otro.
    fn line_start(&self, position: usize) -> usize {
        let is_structure = |token: &Token| token.kind.is_structure();

        self.tokens[..position]
            .iter()
            .rposition(is_structure)
            .map_or(0, |previous| previous + 1)
    }

    fn expects(&self, kind: Kind) -> bool {
        self.expected.contains(&kind)
    }

    /// Si no cabía nada más que esto.
    fn expects_only(&self, kind: Kind) -> bool {
        self.expected == [kind]
    }

    // ---- Explicaciones, en el orden en que se buscan

    fn explain_include(&self) -> Option<Explanation> {
        let found = self.at(0);

        let message = if found == Kind::Include {
            // En la primera columna aparece después del cuerpo; más adentro, en cualquier otro sitio.
            if self.tokens[self.position].location.start_column == 1 {
                "«incluir» debe ir en la cabecera del archivo, antes de cualquier otra instrucción."
                    .to_owned()
            } else {
                "«incluir» solo puede ir en la cabecera del archivo; no puede usarse dentro de una \
                 función, un bloque ni una expresión."
                    .to_owned()
            }
        } else if self.rule == Rule::Include && found != Kind::Assignment {
            format!(
                "Después de «incluir» se esperaba la ruta del archivo entre comillas dobles, \
                 pero se encontró {}.",
                self.describe(self.position)
            )
        } else {
            return None;
        };

        Some((message, self.position))
    }

    /// Una instrucción que empieza con el tipo de una variable, o con una palabra antes del nombre de una
    /// estructura.
    fn explain_declaration(&self) -> Option<Explanation> {
        use Kind::{Assignment, Colon, EndOfLine, Identifier, Indent, Multiply};

        let start = self.line_start(self.position);
        // `Entero32 x = 5` o `Nodo *x = …`. Un producto no recibe un valor.
        let variable = if self.matches(start, &[Identifier, Identifier, Assignment]) {
            Some(start + 1)
        } else if self.matches(start, &[Identifier, Multiply, Identifier, Assignment])
            && self.names_type(self.text(start))
        {
            Some(start + 2)
        } else {
            None
        };

        if let Some(variable) = variable {
            return Some((
                format!(
                    "Una variable se crea sólo con su nombre, sin nada delante: «{} = …».",
                    self.text(variable)
                ),
                start,
            ));
        }

        let header = [Identifier, Identifier, EndOfLine, Indent];

        (self.matches(start, &header) && self.kind(start + 5) == Colon).then(|| {
            (
                format!(
                    "Una estructura se declara sólo con su nombre: «{}».",
                    self.text(start + 1)
                ),
                start,
            )
        })
    }

    /// Un tipo de la biblioteca de memoria, o una estructura de este archivo.
    fn names_type(&self, name: &str) -> bool {
        use Kind::{Colon, EndOfLine, Identifier, Indent};

        memory::is_type(name)
            || (0..self.tokens.len()).any(|position| {
                self.matches(position + 1, &[EndOfLine, Indent, Identifier, Colon])
                    && self.text(position) == name
            })
    }

    /// `x->clave`
    fn explain_arrow(&self) -> Option<Explanation> {
        let start = if self.at(0) == Kind::GreaterThan {
            self.position.checked_sub(1)?
        } else {
            self.position
        };

        if !self.matches(start, &[Kind::Minus, Kind::GreaterThan, Kind::Identifier])
            || self.tokens[start].end != self.tokens[start + 1].start
        {
            return None;
        }

        let owner = start
            .checked_sub(1)
            .filter(|&owner| self.kind(owner) == Kind::Identifier)
            .map_or("x", |owner| self.text(owner));

        Some((
            format!(
                "El campo de una estructura va después de un punto: «{owner}.{}».",
                self.text(start + 2)
            ),
            start,
        ))
    }

    /// Un nombre al que le falta o le sobra algo a su lado.
    fn explain_name(&self) -> Option<Explanation> {
        let start = self.line_start(self.position);
        let found = self.at(0);

        if start + 1 == self.position && self.kind(start) == Kind::Identifier {
            if found == Kind::EndOfLine {
                return Some((self.explain_lonely_name(start), start));
            }
            if found == Kind::Colon {
                return Some((self.explain_misplaced_field(start), start));
            }
        }

        let message = if found == Kind::Colon
            && self.expects(Kind::RParen)
            && self.at(-1) == Kind::Identifier
        {
            format!(
                "«{}» no lleva tipo: sólo lo llevan los campos de una estructura.",
                self.text(self.position - 1)
            )
        } else if self.expects(Kind::Identifier) && self.at(-1) == Kind::Dot && !found.is_reserved()
        {
            format!(
                "Después de «.» va el nombre de un campo o de un método, pero se encontró {}.",
                self.describe(self.position)
            )
        } else {
            return None;
        };

        Some((message, self.position))
    }

    /// `p.Mostrar` solo en su línea.
    fn explain_method_without_parentheses(&self) -> Option<Explanation> {
        if !self.expects(Kind::Assignment)
            || self.at(0) != Kind::EndOfLine
            || self.at(-2) != Kind::Dot
        {
            return None;
        }

        let start = self.line_start(self.position);
        let text: String = (start..self.position)
            .map(|position| self.text(position))
            .collect();

        Some((
            if self.at(1) == Kind::Indent {
                format!("Si «{text}» es un método, faltan sus paréntesis: «{text}()».")
            } else {
                format!(
                    "«{text}» solo no es una instrucción. Para llamar a un método faltan sus \
                     paréntesis: «{text}()»."
                )
            },
            start,
        ))
    }

    /// Un valor que se guarda en algo que no es un sitio.
    fn explain_place(&self) -> Option<Explanation> {
        if !self.expects_only(Kind::Dot) {
            return None;
        }

        let start = self.line_start(self.position);

        // `(*p).clave = 5` empieza así, pero también una expresión partida en dos líneas.
        if self.kind(start) == Kind::LParen {
            Some((
                "Una línea que empieza con «(» no es una instrucción. \
                 Si continúa la expresión anterior, enciérrala toda entre paréntesis."
                    .to_owned(),
                start,
            ))
        } else if self.rule == Rule::Place {
            Some((
                "Un valor se guarda en una variable, en una posición o en un campo.".to_owned(),
                self.position - 1,
            ))
        } else {
            None
        }
    }

    /// Una segunda comparación, o un `=` donde iba un valor.
    fn explain_operator(&self) -> Option<Explanation> {
        let found = self.at(0);

        if found.is_comparison() && !self.expects(Kind::Number) && self.follows_comparison() {
            return Some((
                "Las comparaciones no se encadenan. Únelas con «y», por ejemplo: a < b y b < c."
                    .to_owned(),
                self.position,
            ));
        }
        if found != Kind::Assignment {
            return None;
        }

        // `leer = 1`: el nombre es la palabra anterior.
        if self.at(-1).is_reserved() {
            return Some((self.explain_reserved(self.position - 1), self.position - 1));
        }

        // Instrucciones que calculan un valor.
        matches!(
            self.kind(self.line_start(self.position)),
            Kind::If | Kind::Else | Kind::While | Kind::Write | Kind::Return
        )
        .then(|| {
            (
                "«=» asigna un valor a una variable. Para comparar se usa «==».".to_owned(),
                self.position,
            )
        })
    }

    /// Si ya hay una comparación en la misma expresión, antes del símbolo que falló.
    fn follows_comparison(&self) -> bool {
        let mut depth = 0_usize;

        for token in self.tokens[..self.position].iter().rev() {
            match token.kind {
                kind if kind.closes_group() => depth += 1,
                kind if kind.opens_group() => match depth.checked_sub(1) {
                    Some(outer) => depth = outer,
                    None => return false,
                },
                _ if depth > 0 => {}
                kind if kind.is_comparison() => return true,
                Kind::And | Kind::Or | Kind::Comma | Kind::Assignment | Kind::EndOfLine => {
                    return false;
                }
                _ => {}
            }
        }
        false
    }

    /// Un paréntesis o un corchete que espera su cierre donde falló, y no lo tiene en el resto del
    /// archivo. Si ahí hay otro cierre, el problema es que no corresponde.
    fn explain_unclosed_group(&self) -> Option<Explanation> {
        if self.at(0).closes_group() {
            return None;
        }

        let mut open = Vec::new();

        for position in 0..self.position {
            self.track_group(&mut open, position);
        }

        let opening = *open.last()?;
        let depth = open.len();

        if !self.expects(closing_of(self.kind(opening))) {
            return None;
        }
        for position in self.position..self.tokens.len() {
            self.track_group(&mut open, position);
            if open.len() < depth {
                return None;
            }
        }

        Some((
            if self.kind(opening) == Kind::LParen {
                "Falta cerrar el paréntesis «(»."
            } else {
                "Falta cerrar el corchete «[»."
            }
            .to_owned(),
            opening,
        ))
    }

    fn track_group(&self, open: &mut Vec<usize>, position: usize) {
        let kind = self.kind(position);

        if kind.opens_group() {
            open.push(position);
        } else if kind.closes_group()
            && open
                .last()
                .is_some_and(|&opening| closing_of(self.kind(opening)) == kind)
        {
            open.pop();
        }
    }

    /// El programa, el bloque o la línea terminaba aquí: sobra lo que sigue.
    fn explain_extra(&self) -> Option<Explanation> {
        if !self.expected.is_empty()
            && !self.expects(Kind::Dedent)
            && !self.expects(Kind::EndOfLine)
        {
            return None;
        }

        let found = self.at(0);
        let next = self.at(1);
        let described = self.describe(self.position);

        let message = if found == Kind::Indent {
            "La línea tiene más sangría de la esperada: la anterior no abre un bloque.".to_owned()
        } else if found.is_reserved() && matches!(next, Kind::Assignment | Kind::LBracket) {
            self.explain_reserved(self.position)
        } else if !self.continues_line() && (OPERATORS.contains(&found) || found == Kind::Comma) {
            format!(
                "Una línea no puede empezar con {described}. \
                 Si continúa la expresión anterior, enciérrala toda entre paréntesis."
            )
        } else if self.continues_line() && starts_statement(found, next) {
            format!("Cada instrucción va en su propia línea, y {described} empieza otra.")
        } else {
            format!("Se encontró contenido adicional no esperado: {described}.")
        };

        Some((message, self.position))
    }

    /// Si el símbolo que falló está en la línea del anterior.
    fn continues_line(&self) -> bool {
        self.position.checked_sub(1).is_some_and(|previous| {
            self.kind(previous).is_written()
                && self.at(0).is_written()
                && self.tokens[previous].location.end_line
                    == self.tokens[self.position].location.start_line
        })
    }

    /// Algo que se escribe bien, pero no se puede usar ahí.
    fn explain_misused(&self) -> Option<Explanation> {
        let found = self.at(0);

        let message = if found == Kind::Not && self.expects(Kind::Number) {
            "«no» se aplica a toda la comparación. \
             Para usarlo dentro de otra operación, enciérralo entre paréntesis."
                .to_owned()
        } else if found.is_reserved() && self.expects(Kind::Identifier) {
            self.explain_reserved(self.position)
        } else if self.expects(Kind::Assignment)
            && self.kind(self.line_start(self.position)) == Kind::Multiply
        {
            // `*p = 5` empieza así, pero también una expresión partida en dos líneas.
            "Una línea que empieza con «*» guarda un valor donde apunta un puntero, como «*p = 5». \
             Si continúa la expresión anterior, enciérrala toda entre paréntesis."
                .to_owned()
        } else {
            return None;
        };

        Some((message, self.position))
    }

    fn explain_reserved(&self, position: usize) -> String {
        format!(
            "{} es una palabra reservada de CLRS y no puede usarse como nombre.",
            self.describe(position)
        )
    }

    // ---- Resumen de lo que se esperaba

    fn summarize(&self) -> String {
        let previous = self.at(-1);
        let start = if self.expected.len() > 1 && previous.is_written() {
            format!(
                "Después de {} se esperaba",
                self.describe(self.position - 1)
            )
        } else {
            "Se esperaba".to_owned()
        };

        format!(
            "{start} {}, pero se encontró {}.",
            self.summarize_expected(previous),
            self.describe(self.position)
        )
    }

    /// Agrupa lo que cabía: «una expresión», «un operador o «)»»…
    fn summarize_expected(&self, previous: Kind) -> String {
        let mut items = Vec::new();
        let is_grouped: &dyn Fn(Kind) -> bool =
            if self.expects(Kind::Number) && self.expects(Kind::Identifier) {
                items.push("una expresión".to_owned());
                &|kind| EXPRESSION.contains(&kind)
            } else if self.expects(Kind::Multiply) && self.expects(Kind::Identifier) {
                // Dónde se guarda un valor: casi siempre, una variable.
                &|kind| matches!(kind, Kind::Multiply | Kind::LParen)
            } else if self.expects(Kind::Multiply) && self.expects(Kind::Plus) {
                items.push("un operador".to_owned());
                // Sólo un nombre admite índices.
                &|kind| {
                    OPERATORS.contains(&kind)
                        || (kind == Kind::LBracket && previous != Kind::Identifier)
                }
            } else {
                &|_| false
            };

        // El punto de un campo sólo sirve con la biblioteca de memoria: no se propone.
        items.extend(
            self.expected
                .iter()
                .filter(|&&kind| {
                    !is_grouped(kind) && (kind != Kind::Dot || self.expects_only(Kind::Dot))
                })
                .map(|&kind| describe_expected(kind)),
        );
        join(&items)
    }
}

/// El principio de un texto largo, o nada si cabe entero.
fn shorten(text: &str) -> Option<&str> {
    let mut width = 0;

    text.char_indices()
        .find(|(_, character)| {
            width += character.len_utf16();
            width > MAXIMUM_TEXT
        })
        .map(|(end, _)| &text[..end])
}

fn starts_statement(kind: Kind, next: Kind) -> bool {
    match kind {
        Kind::If | Kind::While | Kind::For | Kind::Read | Kind::Write | Kind::Return => true,
        Kind::Identifier => matches!(next, Kind::Assignment | Kind::LParen | Kind::LBracket),
        _ => false,
    }
}

const fn closing_of(opening: Kind) -> Kind {
    if matches!(opening, Kind::LParen) {
        Kind::RParen
    } else {
        Kind::RBracket
    }
}

fn describe_expected(kind: Kind) -> String {
    match kind {
        Kind::Indent => "un bloque con sangría".to_owned(),
        Kind::Identifier => "un identificador".to_owned(),
        Kind::Text => "una cadena".to_owned(),
        _ => format!("«{}»", kind.label()),
    }
}

/// `a, b o c`
fn join(items: &[String]) -> String {
    match items {
        [] => String::new(),
        [only] => only.clone(),
        [others @ .., last] => format!("{} o {last}", others.join(", ")),
    }
}

/// Si el archivo incluye la biblioteca de memoria, u otro archivo que puede incluirla.
fn may_have_structures(explainer: &Explainer<'_>) -> bool {
    (0..explainer.tokens.len())
        .filter(|&position| explainer.kind(position) == Kind::Include)
        .any(|position| {
            let path = explainer.text(position + 1);
            let path = path.get(1..path.len().saturating_sub(1)).unwrap_or("");

            Library::from_name(path).is_none_or(|library| library == Library::Memory)
        })
}
