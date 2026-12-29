//! Marca dónde empieza y termina cada bloque y cada instrucción.
//!
//! - Las líneas vacías y las de comentarios no cuentan, sin importar su sangría.
//! - Dentro de `()` y `[]` la instrucción sigue en la línea siguiente, y su sangría es libre.
//! - Una tabulación avanza hasta la siguiente columna que sea múltiplo de cuatro.

use crate::errors::{Detail, DetailData, Error, Phase};
use crate::lexer::Lexed;
use crate::location::Location;
use crate::tokens::{Kind, Token};

const TAB_WIDTH: u32 = 4;

/// Marca una función que todavía no tiene instrucciones: la escribe el diagrama. Sin ella, `F()` solo
/// sería una llamada.
const EMPTY_FUNCTION_BODY: &str = "// Subproceso sin instrucciones";

/// Los símbolos como los lee la gramática, con sus bloques y sus finales de línea.
///
/// En un fragmento, la sangría de la primera instrucción es el nivel de todas.
pub(crate) fn add_structure(
    source: &str,
    lexed: &Lexed,
    is_fragment: bool,
) -> Result<Vec<Token>, Error> {
    let lines = split_lines(source);

    Ok(add_line_ends(&add_blocks(&lines, lexed, is_fragment)?))
}

fn add_blocks(lines: &[&str], lexed: &Lexed, is_fragment: bool) -> Result<Vec<Token>, Error> {
    let comment_ends: Vec<_> = lexed
        .comments
        .iter()
        .filter(|comment| comment.location.end_line > comment.location.start_line)
        .map(|comment| comment.location.end_line)
        .collect();
    let base = lexed
        .tokens
        .first()
        .filter(|_| is_fragment)
        .map_or(0, |token| indentation_of(lines, token));
    let mut levels = vec![base];
    let mut result = Vec::with_capacity(lexed.tokens.len());
    let mut last_line = 0;
    let mut statement_line = 1;
    let mut depth = 0_usize;

    for token in &lexed.tokens {
        let line = token.location.start_line;

        if line != last_line {
            last_line = line;
            if comment_ends.binary_search(&line).is_ok() {
                return Err(code_after_comment(token.location));
            }
            if depth == 0 {
                statement_line = line;
                change_level(lines, token, &mut levels, &mut result)?;
            }
        }

        result.push(*token);
        if token.kind.opens_group() {
            depth += 1;
        } else if token.kind.closes_group() {
            depth = depth.saturating_sub(1);
        }

        if token.kind == Kind::RParen
            && depth == 0
            && is_empty_function(lines, statement_line, token.location.end_line)
        {
            result.push(mark(Kind::Indent, token));
            result.push(mark(Kind::Dedent, token));
        }
    }

    if let Some(last) = lexed.tokens.last() {
        result.extend(levels[1..].iter().map(|_| mark(Kind::Dedent, last)));
    }
    Ok(result)
}

/// Abre un bloque, o cierra los que terminan antes de una línea.
fn change_level(
    lines: &[&str],
    token: &Token,
    levels: &mut Vec<u32>,
    result: &mut Vec<Token>,
) -> Result<(), Error> {
    let indentation = indentation_of(lines, token);

    if levels.last().is_some_and(|&level| indentation > level) {
        levels.push(indentation);
        result.push(mark(Kind::Indent, token));
        return Ok(());
    }

    let open = levels.clone();

    while levels.last().is_some_and(|&level| indentation < level) {
        levels.pop();
        result.push(mark(Kind::Dedent, token));
    }

    if levels.last() == Some(&indentation) {
        Ok(())
    } else {
        Err(unknown_level(token.location, indentation, open))
    }
}

/// Un símbolo sin texto donde empieza otro.
fn mark(kind: Kind, at: &Token) -> Token {
    Token {
        kind,
        start: at.start,
        end: at.start,
        location: Location {
            end_line: at.location.start_line,
            end_column: at.location.start_column,
            ..at.location
        },
    }
}

/// Añade el final de cada instrucción y de cada encabezado.
///
/// Un bloque termina con su último símbolo, no donde empieza la línea que lo cierra: su final se
/// coloca ahí para que no alargue lo que se señala.
fn add_line_ends(tokens: &[Token]) -> Vec<Token> {
    let mut result = Vec::with_capacity(tokens.len() * 5 / 4 + 1);
    let mut previous: Option<Token> = None;
    let mut depth = 0_usize;
    let mut blocks = Vec::new();

    for token in tokens {
        // La sangría pertenece a la línea que empieza: va después del final de la anterior.
        if token.kind.is_structure() {
            blocks.push(match previous {
                Some(previous) if token.kind == Kind::Dedent => Token {
                    kind: Kind::Dedent,
                    ..previous
                },
                _ => *token,
            });
            continue;
        }

        if let Some(previous) = previous
            && depth == 0
            && token.location.start_line != previous.location.end_line
        {
            result.push(end_of_line(previous));
        }
        result.append(&mut blocks);
        result.push(*token);

        if token.kind.opens_group() {
            depth += 1;
        } else if token.kind.closes_group() {
            depth = depth.saturating_sub(1);
        }
        previous = Some(*token);
    }

    if let Some(previous) = previous
        && depth == 0
    {
        result.push(end_of_line(previous));
    }
    result.append(&mut blocks);
    result
}

const fn end_of_line(previous: Token) -> Token {
    Token {
        kind: Kind::EndOfLine,
        ..previous
    }
}

/// Las líneas del texto, sin sus saltos.
fn split_lines(source: &str) -> Vec<&str> {
    let mut lines: Vec<_> = source.split('\n').collect();
    let last = lines.len() - 1;

    for line in &mut lines[..last] {
        *line = line.strip_suffix('\r').unwrap_or(line);
    }
    lines
}

fn indentation_of(lines: &[&str], token: &Token) -> u32 {
    line_at(lines, token.location.start_line)
        .map_or(token.location.start_column - 1, indentation_width)
}

/// Una línea por su número, desde 1.
fn line_at<'a>(lines: &[&'a str], number: u32) -> Option<&'a str> {
    lines.get(number as usize - 1).copied()
}

fn indentation_width(line: &str) -> u32 {
    let mut width = 0;

    for byte in line.bytes() {
        match byte {
            b'\t' => width += TAB_WIDTH - width % TAB_WIDTH,
            b' ' => width += 1,
            _ => break,
        }
    }
    width
}

/// Si unas líneas son el encabezado de una función sin instrucciones, con su marca debajo. Por sus
/// parámetros o por un comentario de bloque, un encabezado puede ocupar varias.
fn is_empty_function(lines: &[&str], first: u32, last: u32) -> bool {
    let below = line_at(lines, comment_end(lines, last) + 1).unwrap_or_default();

    trim(below) == EMPTY_FUNCTION_BODY
        && indentation_width(below) > line_at(lines, first).map_or(0, indentation_width)
        && is_function_header(&without_comments(
            &lines[first as usize - 1..(last as usize).min(lines.len())].join("\n"),
        ))
}

/// La última línea del comentario que se abre en una, o ella misma.
fn comment_end(lines: &[&str], number: u32) -> u32 {
    let line = line_at(lines, number).unwrap_or_default();

    if !line.contains("/*") || !without_closed_comments(line).contains("/*") {
        return number;
    }

    let mut end = number + 1;

    while (end as usize) < lines.len()
        && !line_at(lines, end).is_some_and(|line| line.contains("*/"))
    {
        end += 1;
    }
    end
}

/// Un texto sin sus comentarios. Uno de bloque sin cerrar llega hasta el final.
fn without_comments(text: &str) -> String {
    remove_comments(text, true)
}

/// Una línea sin sus comentarios. Uno de bloque sin cerrar se conserva.
fn without_closed_comments(line: &str) -> String {
    remove_comments(line, false)
}

fn remove_comments(text: &str, removes_open: bool) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;

    while let Some(start) = rest.find('/') {
        let (before, comment) = rest.split_at(start);
        let length = if comment.starts_with("//") {
            Some(comment.find('\n').unwrap_or(comment.len()))
        } else if let Some(inside) = comment.strip_prefix("/*") {
            inside
                .find("*/")
                .map(|length| length + 4)
                .or_else(|| removes_open.then_some(comment.len()))
        } else {
            None
        };

        result.push_str(before);
        rest = if let Some(length) = length {
            &comment[length..]
        } else {
            result.push('/');
            &comment[1..]
        };
    }

    result + rest
}

/// `Nombre(…)` o `Estructura.Nombre(…)`, sin nada más ni paréntesis dentro.
fn is_function_header(text: &str) -> bool {
    let after_name = |text: &str| -> Option<usize> {
        let trimmed = trim_start(text);
        let is_name = |c: char| c.is_alphanumeric() || c == '_';

        if !trimmed.starts_with(|c: char| is_name(c) && !c.is_numeric()) {
            return None;
        }
        let rest = trim_start(trimmed.trim_start_matches(is_name));
        Some(text.len() - rest.len())
    };
    let Some(mut rest) = after_name(text).map(|end| &text[end..]) else {
        return false;
    };

    if let Some(method) = rest.strip_prefix('.') {
        match after_name(method) {
            Some(end) => rest = &method[end..],
            None => return false,
        }
    }

    rest.strip_prefix('(')
        .and_then(|inside| trim(inside).strip_suffix(')'))
        .is_some_and(|parameters| !parameters.contains(['(', ')']))
}

fn trim(text: &str) -> &str {
    text.trim_matches(is_blank)
}

fn trim_start(text: &str) -> &str {
    text.trim_start_matches(is_blank)
}

fn is_blank(character: char) -> bool {
    character.is_whitespace() || character == '\u{feff}'
}

fn code_after_comment(location: Location) -> Error {
    Error {
        phase: Phase::Indentation,
        message: format!(
            "Código después del cierre de un comentario de varias líneas en la línea {}.",
            location.start_line
        ),
        location: Some(location),
        details: vec![Detail::new(
            "Hay código después del cierre de un comentario de varias líneas. \
             Escríbelo en la línea siguiente: la sangría de esta línea empieza dentro del comentario."
                .to_owned(),
            location,
        )],
    }
}

fn unknown_level(location: Location, actual: u32, expected: Vec<u32>) -> Error {
    let last = expected.last().copied().unwrap_or_default();
    let others: Vec<_> = expected[..expected.len() - 1]
        .iter()
        .map(u32::to_string)
        .collect();
    let levels = if others.is_empty() {
        last.to_string()
    } else {
        format!("{} o {last}", others.join(", "))
    };

    Error {
        phase: Phase::Indentation,
        message: format!("Indentación inválida en la línea {}.", location.start_line),
        location: Some(location),
        details: vec![Detail {
            message: format!(
                "La sangría ocupa {actual} columnas; se esperaba un nivel abierto de {levels} columnas."
            ),
            location,
            data: DetailData::Indentation { actual, expected },
        }],
    }
}

#[cfg(test)]
mod tests {
    use super::{add_structure, indentation_width, is_empty_function};
    use crate::lexer::read_tokens;
    use crate::tokens::Kind;

    fn kinds(source: &str) -> Vec<Kind> {
        add_structure(source, &read_tokens(source).unwrap(), false)
            .unwrap()
            .iter()
            .map(|token| token.kind)
            .collect()
    }

    #[test]
    fn a_block_ends_after_its_last_line() {
        use Kind::{Dedent, EndOfLine, If, Indent, Number, Return};

        assert_eq!(
            kinds("si 1\n    retornar 2\n\n// nota\n3"),
            [
                If, Number, EndOfLine, Indent, Return, Number, EndOfLine, Dedent, Number, EndOfLine
            ]
        );
    }

    #[test]
    fn a_group_continues_in_the_next_line() {
        use Kind::{Comma, EndOfLine, LBracket, Number, RBracket};

        assert_eq!(
            kinds("[1,\n        2\n]"),
            [LBracket, Number, Comma, Number, RBracket, EndOfLine]
        );
    }

    #[test]
    fn a_tab_reaches_the_next_stop() {
        assert_eq!(indentation_width("\tx"), 4);
        assert_eq!(indentation_width("  \tx"), 4);
        assert_eq!(indentation_width("\t x"), 5);
    }

    #[test]
    fn an_empty_function_needs_its_mark_below() {
        let mark = "    // Subproceso sin instrucciones";

        for header in ["F()", "F(a, b[]) // nota", "Nodo.Ver ( )", "F(/* a */ b)"] {
            assert!(is_empty_function(&[header, mark], 1, 1), "{header}");
        }
        assert!(is_empty_function(&["F(a,", "  b)", mark], 1, 2));
        assert!(is_empty_function(&["F() /* a", "b */", mark], 1, 1));
        for header in ["x = F()", "F(G())", "1F()"] {
            assert!(!is_empty_function(&[header, mark], 1, 1), "{header}");
        }
        assert!(!is_empty_function(&["F()", mark.trim()], 1, 1));
        assert!(!is_empty_function(&["F()", "    // otra nota"], 1, 1));
    }
}
