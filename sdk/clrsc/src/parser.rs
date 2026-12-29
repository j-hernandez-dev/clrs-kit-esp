//! La gramática del lenguaje. Aquí, el programa y sus instrucciones; `expressions` tiene lo demás.
//!
//! ```text
//! programa    ::= { inclusion } { estructura | instruccion }
//! inclusion   ::= "incluir" cadena FIN
//! estructura  ::= nombre FIN SANGRIA campo { campo } FIN_DE_SANGRIA
//! campo       ::= nombre ":" nombre FIN
//! instruccion ::= funcion | si | mientras | para
//!               | ( leer | escribir | retornar | llamada | asignacion ) FIN
//! funcion     ::= [ nombre "." ] nombre "(" [ parametro { "," parametro } ] ")" cuerpo
//! parametro   ::= nombre { "[" "]" }
//! si          ::= "si" expresion cuerpo { "sino" "si" expresion cuerpo } [ "sino" cuerpo ]
//! mientras    ::= "mientras" expresion cuerpo
//! para        ::= "para" nombre "=" expresion ( "hasta" | "bajahasta" ) expresion
//!                 [ "paso" expresion ] cuerpo
//! cuerpo      ::= FIN SANGRIA { instruccion } FIN_DE_SANGRIA
//! ```
//!
//! Un error dice qué se esperaba y en qué símbolo, y con eso `syntax_messages` lo explica. Para señalar
//! el lugar que más ayuda, algunas decisiones miran hasta tres símbolos antes de empezar.

mod expressions;

use crate::ast::{
    Block, Field, For, Function, Include, Name, Parameter, Program, Statement, StatementKind,
    Structure,
};
use crate::location::Location;
use crate::tokens::{Kind, Token};

pub(crate) use expressions::EXPRESSION;
use expressions::PRIMARY;

/// Cuántos niveles puede tener un programa, uno dentro de otro. También cuentan como niveles las
/// operaciones seguidas, como `a + b + c`.
pub const MAXIMUM_LEVELS: usize = 5_000;

/// Por qué no se pudo leer un programa.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Failure {
    /// Un símbolo que no va ahí.
    Unexpected(Unexpected),
    /// Más niveles de los que se admiten.
    TooManyLevels,
    /// Números que no caben en 64 bits, y dónde están.
    NumbersOutOfRange(Vec<Location>),
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Unexpected {
    /// Cuál de los símbolos.
    pub position: usize,
    /// Lo que cabía en su lugar. Nada, si el programa ya podía terminar.
    pub expected: Vec<Kind>,
    pub rule: Rule,
}

/// Las reglas que tienen sus propias explicaciones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Rule {
    Include,
    Structure,
    /// Donde se guarda un valor.
    Place,
    Other,
}

type Parsed<T> = Result<T, Box<Failure>>;

/// Lo que puede empezar una instrucción.
const STATEMENT: &[Kind] = &[
    Kind::Read,
    Kind::Write,
    Kind::Return,
    Kind::Identifier,
    Kind::Scientific,
    Kind::Number,
    Kind::Text,
    Kind::True,
    Kind::False,
    Kind::Null,
    Kind::LBracket,
    Kind::LParen,
    Kind::Multiply,
];

/// Lee un programa. `tokens` ya trae sus bloques y sus finales de línea.
pub(crate) fn parse(source: &str, tokens: &[Token]) -> Result<Program, Failure> {
    let mut parser = Parser {
        source,
        tokens,
        position: 0,
        last: None,
        level: 0,
        numbers_out_of_range: Vec::new(),
    };
    let program = parser.program().map_err(|failure| *failure)?;

    if parser.numbers_out_of_range.is_empty() {
        Ok(program)
    } else {
        Err(Failure::NumbersOutOfRange(parser.numbers_out_of_range))
    }
}

struct Parser<'a> {
    source: &'a str,
    tokens: &'a [Token],
    position: usize,
    /// El último símbolo leído que está en el texto.
    last: Option<Location>,
    level: usize,
    numbers_out_of_range: Vec<Location>,
}

impl Parser<'_> {
    // ---- Símbolos

    /// La clase del símbolo que está a cierta distancia del actual.
    fn peek(&self, distance: usize) -> Kind {
        self.kind_at(self.position + distance)
    }

    fn kind_at(&self, position: usize) -> Kind {
        self.tokens
            .get(position)
            .map_or(Kind::EndOfFile, |token| token.kind)
    }

    fn is(&self, kinds: &[Kind]) -> bool {
        kinds.contains(&self.peek(0))
    }

    /// Si los siguientes símbolos son exactamente estos.
    fn starts_with(&self, kinds: &[Kind]) -> bool {
        kinds
            .iter()
            .enumerate()
            .all(|(distance, kind)| self.peek(distance) == *kind)
    }

    /// Lee el símbolo actual, que ya se sabe cuál es.
    fn advance(&mut self) -> Token {
        let token = self.tokens[self.position];

        self.position += 1;
        if token.kind.is_written() {
            self.last = Some(token.location);
        }
        token
    }

    /// Lee el símbolo actual si es de una clase.
    fn take(&mut self, kind: Kind) -> bool {
        let found = self.peek(0) == kind;

        if found {
            self.advance();
        }
        found
    }

    fn expect(&mut self, kind: Kind, rule: Rule) -> Parsed<Token> {
        if self.peek(0) == kind {
            Ok(self.advance())
        } else {
            self.fail(0, &[kind], rule)
        }
    }

    /// Un error en el símbolo que está a cierta distancia del actual.
    fn fail<T>(&self, distance: usize, expected: &[Kind], rule: Rule) -> Parsed<T> {
        Err(Box::new(Failure::Unexpected(Unexpected {
            position: self.position + distance,
            expected: expected.to_vec(),
            rule,
        })))
    }

    fn name(&mut self, rule: Rule) -> Parsed<Name> {
        let token = self.expect(Kind::Identifier, rule)?;

        Ok(self.name_of(token))
    }

    fn name_of(&self, token: Token) -> Name {
        Name {
            location: token.location,
            text: token.text(self.source).to_owned(),
        }
    }

    /// Dónde está el símbolo actual.
    fn here(&self) -> Location {
        self.tokens[self.position].location
    }

    /// Desde un lugar hasta el último símbolo leído.
    fn since(&self, start: Location) -> Location {
        self.last.map_or(start, |last| start.to(last))
    }

    /// Entra en un nivel más. Quien lo llama deja el nivel como estaba al terminar.
    fn enter(&mut self) -> Parsed<()> {
        self.level += 1;
        if self.level > MAXIMUM_LEVELS {
            Err(Box::new(Failure::TooManyLevels))
        } else {
            Ok(())
        }
    }

    // ---- Programa

    fn program(&mut self) -> Parsed<Program> {
        let start = self.tokens.first().map(|token| token.location);
        let mut includes = Vec::new();
        let mut structures = Vec::new();
        let mut statements = Vec::new();

        while self.peek(0) == Kind::Include {
            includes.push(self.include()?);
        }
        while self.starts_statement() {
            if self.starts_with(&[Kind::Identifier, Kind::EndOfLine, Kind::Indent]) {
                structures.push(self.structure()?);
            } else {
                statements.push(self.statement()?);
            }
        }
        if self.peek(0) != Kind::EndOfFile {
            return self.fail(0, &[], Rule::Other);
        }

        Ok(Program {
            location: start.map(|start| self.since(start)),
            includes,
            structures,
            statements,
        })
    }

    fn include(&mut self) -> Parsed<Include> {
        let start = self.advance().location;
        let path = self.expect(Kind::Text, Rule::Include)?;
        let text = path.text(self.source);
        let path = Name {
            location: path.location,
            text: text[1..text.len() - 1].to_owned(),
        };

        self.expect(Kind::EndOfLine, Rule::Include)?;
        Ok(Include {
            location: self.since(start),
            path,
        })
    }

    fn structure(&mut self) -> Parsed<Structure> {
        let start = self.here();
        let name = self.name(Rule::Structure)?;
        let mut fields = Vec::new();

        self.expect(Kind::EndOfLine, Rule::Structure)?;
        self.expect(Kind::Indent, Rule::Structure)?;
        while self.peek(0) == Kind::Identifier {
            fields.push(self.field()?);
        }
        if fields.is_empty() {
            return self.fail(0, &[Kind::Identifier], Rule::Structure);
        }
        self.expect(Kind::Dedent, Rule::Structure)?;

        Ok(Structure {
            location: self.since(start),
            name,
            fields,
        })
    }

    fn field(&mut self) -> Parsed<Field> {
        let name = self.name(Rule::Structure)?;

        self.expect(Kind::Colon, Rule::Structure)?;
        let value_type = self.name(Rule::Structure)?;

        self.expect(Kind::EndOfLine, Rule::Structure)?;
        Ok(Field {
            location: self.since(name.location),
            name,
            value_type,
        })
    }

    // ---- Instrucciones

    fn starts_statement(&self) -> bool {
        self.is(&[Kind::If, Kind::While, Kind::For]) || self.is(STATEMENT)
    }

    fn statement(&mut self) -> Parsed<Statement> {
        let start = self.here();

        self.enter()?;
        let kind = match self.peek(0) {
            _ if self.starts_function() => self.function()?,
            Kind::If => self.selection()?,
            Kind::While => self.while_loop()?,
            Kind::For => self.for_loop()?,
            _ => {
                let kind = self.simple_statement()?;

                self.expect(Kind::EndOfLine, Rule::Other)?;
                kind
            }
        };

        self.level -= 1;
        Ok(Statement {
            location: self.since(start),
            kind,
        })
    }

    /// Una instrucción que cabe en su línea.
    fn simple_statement(&mut self) -> Parsed<StatementKind> {
        self.check_statement_start()?;

        Ok(match self.peek(0) {
            Kind::Read => {
                self.advance();
                StatementKind::Read(self.list(Self::place)?)
            }
            Kind::Write => {
                self.advance();
                StatementKind::Write(self.list(Self::expression)?)
            }
            Kind::Return => {
                self.advance();
                StatementKind::Return(self.expression()?)
            }
            _ if self.is_call() => StatementKind::Call(self.call()?),
            _ if self.is_method_call() => StatementKind::Call(self.method_call()?),
            Kind::Identifier | Kind::LParen | Kind::Multiply => {
                let target = self.place()?;

                self.expect(Kind::Assignment, Rule::Other)?;
                StatementKind::Assignment {
                    target,
                    value: self.expression()?,
                }
            }
            _ => return self.fail(0, STATEMENT, Rule::Other),
        })
    }

    /// Lo que sigue al primer símbolo puede no tener sentido en ninguna instrucción.
    fn check_statement_start(&self) -> Parsed<()> {
        match (self.peek(0), self.peek(1)) {
            (Kind::LParen, _) => self.check_group_start(),
            (Kind::Identifier, Kind::Assignment) => Ok(()),
            (Kind::Identifier, Kind::Dot) => self.check_third(&[Kind::Identifier]),
            (Kind::Identifier, Kind::LBracket) => self.check_third(EXPRESSION),
            (Kind::Identifier, Kind::LParen) => {
                let after_parenthesis = [&[Kind::Identifier, Kind::RParen], EXPRESSION].concat();

                self.check_third(&after_parenthesis)
            }
            (Kind::Identifier, _) => self.fail(
                1,
                &[Kind::Dot, Kind::LParen, Kind::LBracket, Kind::Assignment],
                Rule::Other,
            ),
            _ => Ok(()),
        }
    }

    fn check_third(&self, expected: &[Kind]) -> Parsed<()> {
        if expected.contains(&self.peek(2)) {
            Ok(())
        } else {
            self.fail(2, expected, Rule::Other)
        }
    }

    /// `F(x)` como instrucción, y no el comienzo de `F(x).campo = 1`.
    fn is_call(&self) -> bool {
        self.starts_with(&[Kind::Identifier, Kind::LParen])
            && self
                .after_group(self.position + 1)
                .is_none_or(|end| self.kind_at(end) != Kind::Dot)
    }

    /// `p.Mostrar()`, `nodos[2].Mostrar()` o `Crear().Mostrar()` como instrucción: lo último que se
    /// selecciona es un método. `p.Buscar(5).clave = 1` termina en un campo, y es una asignación.
    fn is_method_call(&self) -> bool {
        if !self.is(PRIMARY) {
            return false;
        }

        let mut is_method = false;
        let mut position = self.position + usize::from(!self.peek(0).opens_group());

        loop {
            let kind = self.kind_at(position);

            if kind.opens_group() {
                is_method = kind == Kind::LParen
                    && position
                        .checked_sub(2)
                        .is_some_and(|dot| self.kind_at(dot) == Kind::Dot);
                match self.after_group(position) {
                    Some(end) => position = end,
                    None => return is_method,
                }
            } else if kind == Kind::Dot && self.kind_at(position + 1) == Kind::Identifier {
                is_method = false;
                position += 2;
            } else {
                return is_method && kind != Kind::Assignment;
            }
        }
    }

    /// Lo que sigue a un paréntesis o un corchete ya cerrado, o nada si no se cierra.
    fn after_group(&self, opening: usize) -> Option<usize> {
        let mut depth = 0_usize;

        for (index, token) in self.tokens.iter().enumerate().skip(opening) {
            if token.kind.opens_group() {
                depth += 1;
            } else if token.kind.closes_group() {
                depth -= 1;
                if depth == 0 {
                    return Some(index + 1);
                }
            }
        }
        None
    }

    /// Uno o más elementos separados por comas.
    fn list<T>(&mut self, mut item: impl FnMut(&mut Self) -> Parsed<T>) -> Parsed<Vec<T>> {
        let mut items = vec![item(self)?];

        while self.take(Kind::Comma) {
            items.push(item(self)?);
        }
        Ok(items)
    }

    /// Lo que sigue al encabezado de una función, una selección o un ciclo.
    fn body(&mut self) -> Parsed<Block> {
        let header_end = self.tokens[self.position - 1].location;
        let mut statements: Vec<Statement> = Vec::new();

        self.expect(Kind::EndOfLine, Rule::Other)?;
        self.expect(Kind::Indent, Rule::Other)?;
        while self.starts_statement() {
            statements.push(self.statement()?);
        }

        let location = statements
            .first()
            .map_or(header_end, |first| self.since(first.location));

        self.expect(Kind::Dedent, Rule::Other)?;
        Ok(Block {
            location,
            statements,
        })
    }

    fn selection(&mut self) -> Parsed<StatementKind> {
        self.advance();
        let mut branches = vec![(self.expression()?, self.body()?)];

        while self.starts_with(&[Kind::Else, Kind::If]) {
            self.advance();
            self.advance();
            branches.push((self.expression()?, self.body()?));
        }

        let otherwise = if self.peek(0) == Kind::Else {
            let word = self.advance().location;

            Some(Block {
                location: word,
                ..self.body()?
            })
        } else {
            None
        };

        Ok(StatementKind::If {
            branches,
            otherwise,
        })
    }

    fn while_loop(&mut self) -> Parsed<StatementKind> {
        self.advance();
        Ok(StatementKind::While {
            condition: self.expression()?,
            body: self.body()?,
        })
    }

    fn for_loop(&mut self) -> Parsed<StatementKind> {
        self.advance();
        let variable = self.name(Rule::Other)?;

        self.expect(Kind::Assignment, Rule::Other)?;
        let start = self.expression()?;
        let is_descending = self.peek(0) == Kind::Downto;

        if !is_descending && self.peek(0) != Kind::To {
            return self.fail(0, &[Kind::To, Kind::Downto], Rule::Other);
        }
        self.advance();

        Ok(StatementKind::For(Box::new(For {
            variable,
            start,
            limit: self.expression()?,
            step: if self.take(Kind::By) {
                Some(self.expression()?)
            } else {
                None
            },
            is_descending,
            body: self.body()?,
        })))
    }

    // ---- Funciones

    /// Distingue `nombre(parametros)` como declaración o como llamada: la primera abre un bloque. No
    /// mira el cuerpo, que debe comunicar sus propios errores.
    fn starts_function(&self) -> bool {
        let header = if self.starts_with(&[Kind::Identifier, Kind::LParen]) {
            2
        } else if self.starts_with(&[Kind::Identifier, Kind::Dot, Kind::Identifier, Kind::LParen]) {
            4
        } else {
            return false;
        };
        // `F([])` parece un encabezado, pero ahí no hay ningún parámetro.
        if header == 2 && !matches!(self.peek(2), Kind::Identifier | Kind::RParen) {
            return false;
        }

        let mut position = self.position + header;

        while matches!(
            self.kind_at(position),
            Kind::Identifier | Kind::Comma | Kind::LBracket | Kind::RBracket
        ) {
            position += 1;
        }
        [Kind::RParen, Kind::EndOfLine, Kind::Indent]
            .iter()
            .enumerate()
            .all(|(offset, kind)| self.kind_at(position + offset) == *kind)
    }

    fn function(&mut self) -> Parsed<StatementKind> {
        let first = self.name(Rule::Other)?;
        let (structure, name) = if self.take(Kind::Dot) {
            (Some(first), self.name(Rule::Other)?)
        } else {
            (None, first)
        };

        self.expect(Kind::LParen, Rule::Other)?;
        let parameters = if self.peek(0) == Kind::Identifier {
            self.list(Self::parameter)?
        } else {
            Vec::new()
        };

        self.expect(Kind::RParen, Rule::Other)?;
        Ok(StatementKind::Function(Box::new(Function {
            structure,
            name,
            parameters,
            body: self.body()?,
        })))
    }

    fn parameter(&mut self) -> Parsed<Parameter> {
        let name = self.name(Rule::Other)?;
        let mut dimensions = 0;

        while self.take(Kind::LBracket) {
            self.expect(Kind::RBracket, Rule::Other)?;
            dimensions += 1;
        }
        Ok(Parameter {
            location: self.since(name.location),
            name,
            dimensions,
        })
    }
}
