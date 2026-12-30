//! Separa el texto de un programa en símbolos.

use crate::errors::{Code, Detail, Error};
use crate::lexer_messages as messages;
use crate::location::{FileId, Location, size, width};
use crate::tokens::{Kind, Token};

/// Los símbolos de un programa. Los comentarios de bloque van aparte: no llegan a la gramática.
#[derive(Debug, Default)]
pub(crate) struct Lexed {
    pub tokens: Vec<Token>,
    pub comments: Vec<Token>,
}

/// Lo que se reconoce en una posición del texto.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Piece {
    Token(Kind),
    Space,
    NewLine,
    LineComment,
    BlockComment,
    /// Los tres sólo existen para explicar qué falta.
    UnclosedComment,
    StrayCommentEnd,
    UnclosedText,
}

/// Lee todos los símbolos, o todos los errores si hay alguno.
pub(crate) fn read_tokens(source: &str, file: FileId) -> Result<Lexed, Error> {
    let (lexed, details) = scan(source, file);

    if details.is_empty() {
        Ok(lexed)
    } else {
        Err(Error::several(Code::Lexical, details))
    }
}

/// Lee todo lo que se reconoce de un texto, y sus errores. Lo que no se cierra también es un símbolo.
pub(crate) fn scan(source: &str, file: FileId) -> (Lexed, Vec<Detail>) {
    let mut lexed = Lexed::default();
    let mut details = Vec::new();
    let mut offset = 0;
    let mut line = 1;
    let mut column = 1;
    // Si entre el último símbolo y el que se lee hay un salto de línea.
    let mut is_new_line = false;

    while offset < source.len() {
        let Some((piece, length)) = recognize(source, offset) else {
            let end = next_known(source, offset);
            let text = &source[offset..end];

            details.push(detail(
                messages::unknown(source, offset, text),
                file,
                line,
                column,
                width(text),
            ));
            column += width(text);
            offset = end;
            continue;
        };
        let text = &source[offset..offset + length];
        let (end_line, next_column) = advance(piece, text, line, column);
        let token = |kind| Token {
            kind,
            start: offset,
            end: offset + length,
            location: Location {
                file,
                start_line: line,
                start_column: column,
                end_line,
                end_column: next_column - 1,
            },
        };

        match piece {
            Piece::Token(kind) => {
                let kind = name_field(&mut lexed.tokens, kind, is_new_line);

                lexed.tokens.push(token(kind));
                is_new_line = false;
            }
            Piece::NewLine => is_new_line = true,
            Piece::BlockComment => lexed.comments.push(token(Kind::BlockComment)),
            Piece::Space | Piece::LineComment => {}
            // De un comentario se señala el delimitador, no todo lo que abarca.
            Piece::UnclosedComment => {
                lexed.comments.push(token(Kind::UnclosedComment));
                details.push(detail(
                    messages::UNCLOSED_COMMENT.to_owned(),
                    file,
                    line,
                    column,
                    2,
                ));
            }
            Piece::StrayCommentEnd => {
                lexed.tokens.push(token(Kind::StrayCommentEnd));
                is_new_line = false;
                details.push(detail(
                    messages::STRAY_COMMENT_END.to_owned(),
                    file,
                    line,
                    column,
                    2,
                ));
            }
            Piece::UnclosedText => {
                lexed.tokens.push(token(Kind::UnclosedText));
                is_new_line = false;
                details.push(detail(
                    messages::unclosed_text(text),
                    file,
                    line,
                    column,
                    width(text),
                ));
            }
        }

        (line, column) = (end_line, next_column);
        offset += length;
    }

    (lexed, details)
}

fn detail(message: String, file: FileId, line: u32, column: u32, length: u32) -> Detail {
    Detail::new(
        message,
        Location {
            file,
            start_line: line,
            start_column: column,
            end_line: line,
            end_column: column + length - 1,
        },
    )
}

/// La línea donde termina una pieza y la columna que le sigue.
fn advance(piece: Piece, text: &str, line: u32, column: u32) -> (u32, u32) {
    if !matches!(
        piece,
        Piece::NewLine | Piece::BlockComment | Piece::UnclosedComment
    ) {
        return (line, column + width(text));
    }

    // Dentro de un comentario, un retorno de carro solo también termina una línea.
    let bytes = text.as_bytes();
    let mut breaks = 0;
    let mut last_end = 0;

    for (index, &byte) in bytes.iter().enumerate() {
        if byte == b'\n' || (byte == b'\r' && bytes.get(index + 1) != Some(&b'\n')) {
            breaks += 1;
            last_end = index + 1;
        }
    }

    if breaks == 0 {
        (line, column + width(text))
    } else {
        (line + size(breaks), width(&text[last_end..]) + 1)
    }
}

/// «y» y «o» son palabras del lenguaje, pero también buenos nombres para un campo. Con un punto
/// delante, como en `p.y`, o con dos puntos detrás, como en `y: Real64`, sólo pueden ser eso.
fn name_field(tokens: &mut [Token], kind: Kind, is_new_line: bool) -> Kind {
    let Some(previous) = tokens.last_mut().filter(|_| !is_new_line) else {
        return kind;
    };

    if kind == Kind::Colon && matches!(previous.kind, Kind::And | Kind::Or) {
        previous.kind = Kind::Identifier;
    }

    if previous.kind == Kind::Dot && matches!(kind, Kind::And | Kind::Or) {
        Kind::Identifier
    } else {
        kind
    }
}

/// Dónde vuelve a haber algo conocido, después de un carácter que no lo es.
fn next_known(source: &str, offset: usize) -> usize {
    source[offset..]
        .char_indices()
        .skip(1)
        .map(|(index, _)| offset + index)
        .find(|&index| recognize(source, index).is_some())
        .unwrap_or(source.len())
}

/// La pieza que empieza en una posición y su longitud en bytes.
fn recognize(source: &str, offset: usize) -> Option<(Piece, usize)> {
    let rest = &source.as_bytes()[offset..];
    let next = rest.get(1).copied();
    let run = |from: usize, belongs: fn(u8) -> bool| {
        from + rest[from..]
            .iter()
            .take_while(|&&byte| belongs(byte))
            .count()
    };
    let token = |kind, length| Some((Piece::Token(kind), length));

    match *rest.first()? {
        b' ' | b'\t' => Some((Piece::Space, run(1, |byte| matches!(byte, b' ' | b'\t')))),
        b'\n' => Some((Piece::NewLine, 1)),
        b'\r' if next == Some(b'\n') => Some((Piece::NewLine, 2)),
        b'/' if next == Some(b'/') => Some((
            Piece::LineComment,
            run(2, |byte| !matches!(byte, b'\n' | b'\r')),
        )),
        b'/' if next == Some(b'*') => Some(match source[offset + 2..].find("*/") {
            Some(length) => (Piece::BlockComment, length + 4),
            None => (Piece::UnclosedComment, rest.len()),
        }),
        b'*' if next == Some(b'/') => Some((Piece::StrayCommentEnd, 2)),
        b'"' => Some(match closed_text(rest) {
            Some(length) => (Piece::Token(Kind::Text), length),
            None => (
                Piece::UnclosedText,
                run(1, |byte| !matches!(byte, b'\n' | b'\r')),
            ),
        }),
        b'0'..=b'9' => Some(number(rest)),
        byte if is_word(byte) => {
            let length = run(1, is_word);
            // Pegada a un número, como en `1si`, una palabra del lenguaje es un nombre.
            let is_glued = offset > 0 && is_word(source.as_bytes()[offset - 1]);
            let keyword = Kind::keyword(&source[offset..offset + length]);

            token(
                keyword.filter(|_| !is_glued).unwrap_or(Kind::Identifier),
                length,
            )
        }
        b'<' if next == Some(b'=') => token(Kind::LessOrEqual, 2),
        b'>' if next == Some(b'=') => token(Kind::GreaterOrEqual, 2),
        b'!' if next == Some(b'=') => token(Kind::NotEqual, 2),
        b'=' if next == Some(b'=') => token(Kind::Equal, 2),
        byte => token(single(byte)?, 1),
    }
}

const fn single(byte: u8) -> Option<Kind> {
    Some(match byte {
        b'+' => Kind::Plus,
        b'-' => Kind::Minus,
        b'*' => Kind::Multiply,
        b'/' => Kind::Divide,
        b'^' => Kind::Power,
        b'%' => Kind::Mod,
        b'<' => Kind::LessThan,
        b'>' => Kind::GreaterThan,
        b'=' => Kind::Assignment,
        b'(' => Kind::LParen,
        b')' => Kind::RParen,
        b'[' => Kind::LBracket,
        b']' => Kind::RBracket,
        b',' => Kind::Comma,
        b':' => Kind::Colon,
        b';' => Kind::Semicolon,
        b'.' => Kind::Dot,
        _ => return None,
    })
}

const fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// Una cadena termina en su línea, y una barra invertida protege al carácter que le sigue.
fn closed_text(rest: &[u8]) -> Option<usize> {
    let mut index = 1;

    loop {
        match rest.get(index)? {
            b'"' => return Some(index + 1),
            b'\n' | b'\r' => return None,
            b'\\' if matches!(rest.get(index + 1)?, b'\n' | b'\r') => return None,
            b'\\' => index += 2,
            _ => index += 1,
        }
    }
}

/// `12`, `1.5` o, con exponente, `2e10` y `1.5e-3`.
fn number(rest: &[u8]) -> (Piece, usize) {
    let digits = |from: usize| {
        let count = rest
            .get(from..)
            .unwrap_or_default()
            .iter()
            .take_while(|byte| byte.is_ascii_digit())
            .count();

        (count > 0).then_some(from + count)
    };
    let integer = digits(0).unwrap_or_default();
    let decimal = (rest.get(integer) == Some(&b'.'))
        .then(|| digits(integer + 1))
        .flatten()
        .unwrap_or(integer);
    let exponent = matches!(rest.get(decimal), Some(b'e' | b'E'))
        .then(|| {
            let has_sign = matches!(rest.get(decimal + 1), Some(b'+' | b'-'));
            digits(decimal + 1 + usize::from(has_sign))
        })
        .flatten();

    match exponent {
        Some(end) => (Piece::Token(Kind::Scientific), end),
        None => (Piece::Token(Kind::Number), decimal),
    }
}

#[cfg(test)]
mod tests {
    use super::{Lexed, read_tokens};
    use crate::errors::Error;
    use crate::location::FileId;
    use crate::tokens::Kind;

    fn read(source: &str) -> Result<Lexed, Error> {
        read_tokens(source, FileId::MAIN)
    }

    fn kinds(source: &str) -> Vec<Kind> {
        read(source)
            .unwrap()
            .tokens
            .iter()
            .map(|token| token.kind)
            .collect()
    }

    #[test]
    fn numbers_take_what_belongs_to_them() {
        use Kind::{Dot, Identifier, Number, Plus, Scientific};

        assert_eq!(
            kinds("12 1.5 1e5 1.5E-3"),
            [Number, Number, Scientific, Scientific]
        );
        assert_eq!(kinds("1.x"), [Number, Dot, Identifier]);
        assert_eq!(kinds("1.e3"), [Number, Dot, Identifier]);
        assert_eq!(kinds("1e+"), [Number, Identifier, Plus]);
        // `1si` no es la palabra «si».
        assert_eq!(kinds("1si"), [Number, Identifier]);
    }

    #[test]
    fn y_and_o_can_name_a_field() {
        use Kind::{And, Colon, Dot, Identifier, Or};

        assert_eq!(kinds("p.y"), [Identifier, Dot, Identifier]);
        assert_eq!(kinds("y: T"), [Identifier, Colon, Identifier]);
        assert_eq!(kinds("p y o"), [Identifier, And, Or]);
        assert_eq!(kinds("p.\ny"), [Identifier, Dot, And]);
    }

    #[test]
    fn columns_count_like_an_editor() {
        let lexed = read("\"ñ😀\" x /* a\r\n */\n  z").unwrap();
        let places: Vec<_> = lexed
            .tokens
            .iter()
            .map(|token| (token.location.start_line, token.location.start_column))
            .collect();

        assert_eq!(places, [(1, 1), (1, 7), (3, 3)]);
        assert_eq!(lexed.tokens[0].location.end_column, 5);
        assert_eq!(
            (
                lexed.comments[0].location.end_line,
                lexed.comments[0].location.end_column
            ),
            (2, 3)
        );
    }

    #[test]
    fn every_lexical_error_is_reported_in_order() {
        let error = read("x = \"a\ny = @@ + ñ */\nz /* sin cerrar").unwrap_err();
        let places: Vec<_> = error
            .details
            .iter()
            .map(|detail| (detail.location.start_line, detail.location.start_column))
            .collect();

        assert_eq!(places, [(1, 5), (2, 5), (2, 10), (2, 12), (3, 3)]);
        assert_eq!(error.message.lines().count(), 5);
    }
}
