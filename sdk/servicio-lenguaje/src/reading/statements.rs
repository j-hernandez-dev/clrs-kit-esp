//! Las instrucciones y las llamadas de un texto, aunque tenga errores.
//!
//! Dentro de `()` y `[]` una instrucción continúa en la línea siguiente. Si falta el cierre, termina en su línea: no arrastra
//! al resto del documento.

use std::collections::HashMap;
use std::ops::Range;

use clrsc::{Token, TokenKind as Kind};

/// Dónde empieza y dónde termina cada instrucción, entre los símbolos del texto.
pub fn split_statements(tokens: &[Token]) -> Vec<Range<usize>> {
    let closings = match_groups(tokens);
    let mut statements: Vec<Range<usize>> = Vec::new();
    let mut joined_until = None;

    for (index, token) in tokens.iter().enumerate() {
        let starts_line =
            index == 0 || token.location.start_line != tokens[index - 1].location.end_line;

        if joined_until.is_none_or(|last| index > last) && starts_line {
            statements.push(index..index);
        }
        if let Some(last) = statements.last_mut() {
            last.end = index + 1;
        }
        joined_until = joined_until.max(closings.get(&index).copied());
    }
    statements
}

/// Una llamada y dónde empieza cada uno de sus argumentos.
#[derive(Debug, Clone)]
pub struct Call {
    /// El nombre de la función.
    pub callee: Token,
    /// El primer símbolo de cada argumento. Nada, si falta uno.
    pub arguments: Vec<Option<Token>>,
    /// El argumento que se está escribiendo.
    pub position: usize,
}

/// Las llamadas que hay en unos símbolos.
#[derive(Debug, Default)]
pub struct Calls {
    /// Todas, en orden.
    pub all: Vec<Call>,
    /// Las que siguen abiertas al final, de fuera hacia dentro.
    pub open: Vec<usize>,
}

/// Busca las llamadas de unos símbolos.
pub fn read_calls(tokens: &[Token]) -> Calls {
    let mut all: Vec<Call> = Vec::new();
    // Cada grupo abierto: cómo se cierra y, si es una llamada, cuál.
    let mut open: Vec<(Kind, Option<usize>)> = Vec::new();
    let start_argument = |all: &mut Vec<Call>, open: &[(Kind, Option<usize>)], token: Token| {
        if let Some(&(_, Some(call))) = open.last() {
            let Call {
                arguments,
                position,
                ..
            } = &mut all[call];

            if arguments.len() <= *position {
                arguments.resize(*position + 1, None);
            }
            arguments[*position].get_or_insert(token);
        }
    };

    for (index, &token) in tokens.iter().enumerate() {
        match token.kind {
            Kind::LParen | Kind::LBracket => {
                start_argument(&mut all, &open, token);

                let callee = (token.kind == Kind::LParen && index > 0)
                    .then(|| tokens[index - 1])
                    .filter(|callee| callee.kind == Kind::Identifier);
                let call = callee.map(|callee| {
                    all.push(Call {
                        callee,
                        arguments: Vec::new(),
                        position: 0,
                    });
                    all.len() - 1
                });

                open.push((closing_of_kind(token.kind), call));
            }
            Kind::RParen | Kind::RBracket => {
                if let Some(opening) = open.iter().rposition(|(closing, _)| *closing == token.kind)
                {
                    open.truncate(opening);
                }
            }
            Kind::Comma => {
                if let Some(&(_, Some(call))) = open.last() {
                    all[call].position += 1;
                }
            }
            _ => start_argument(&mut all, &open, token),
        }
    }

    Calls {
        all,
        open: open.into_iter().filter_map(|(_, call)| call).collect(),
    }
}

const fn closing_of_kind(kind: Kind) -> Kind {
    if matches!(kind, Kind::LParen) {
        Kind::RParen
    } else {
        Kind::RBracket
    }
}

/// `nombre =`, al comienzo de una instrucción. Escribir en una posición no declara el arreglo.
pub fn is_assignment(tokens: &[Token]) -> bool {
    starts_with(tokens, &[Kind::Identifier, Kind::Assignment])
}

/// `nombre:`, al comienzo de una línea: el campo de una estructura.
pub fn is_field(tokens: &[Token]) -> bool {
    starts_with(tokens, &[Kind::Identifier, Kind::Colon])
}

/// `Persona.CumplirAnios(`, al comienzo de una línea: podría declarar un método.
pub fn is_method_header(tokens: &[Token]) -> bool {
    starts_with(
        tokens,
        &[Kind::Identifier, Kind::Dot, Kind::Identifier, Kind::LParen],
    )
}

fn starts_with(tokens: &[Token], kinds: &[Kind]) -> bool {
    tokens.len() >= kinds.len()
        && tokens
            .iter()
            .zip(kinds)
            .all(|(token, kind)| token.kind == *kind)
}

/// Un parámetro de un encabezado.
#[derive(Debug, Clone, Copy)]
pub struct WrittenParameter {
    /// Su nombre.
    pub name: Token,
    /// Cuántos pares de corchetes lleva.
    pub dimensions: usize,
}

/// Los parámetros de `Nombre(…)`, o de `Estructura.Nombre(…)`, si ocupa toda la instrucción. Con un bloque debajo es la
/// declaración de una función; sin él, una llamada.
pub fn read_parameters(tokens: &[Token]) -> Option<Vec<WrittenParameter>> {
    let opening = if is_method_header(tokens) { 3 } else { 1 };

    if tokens.first()?.kind != Kind::Identifier
        || tokens.get(opening)?.kind != Kind::LParen
        || match_groups(&tokens[opening..]).get(&0)? + opening != tokens.len() - 1
    {
        return None;
    }

    Some(
        tokens[opening + 1..tokens.len() - 1]
            .split(|token| token.kind == Kind::Comma)
            .filter_map(|group| {
                let (name, brackets) = group.split_first()?;
                let is_parameter = name.kind == Kind::Identifier
                    && brackets
                        .iter()
                        .all(|token| matches!(token.kind, Kind::LBracket | Kind::RBracket));

                is_parameter.then_some(WrittenParameter {
                    name: *name,
                    dimensions: brackets.len() / 2,
                })
            })
            .collect(),
    )
}

/// La posición de cada apertura que se cierra y la de su cierre.
fn match_groups(tokens: &[Token]) -> HashMap<usize, usize> {
    let mut matches = HashMap::new();
    let mut open: Vec<usize> = Vec::new();

    for (index, token) in tokens.iter().enumerate() {
        if token.kind.opens_group() {
            open.push(index);
        } else if token.kind.closes_group()
            && let Some(opening) = open
                .iter()
                .rposition(|&candidate| closing_of_kind(tokens[candidate].kind) == token.kind)
        {
            matches.insert(open[opening], index);
            open.truncate(opening);
        }
    }
    matches
}
