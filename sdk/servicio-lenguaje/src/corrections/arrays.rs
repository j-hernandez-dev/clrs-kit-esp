//! Dónde crear un arreglo que se usa sin haberlo creado.
//!
//! `A = []` va en la línea anterior a la instrucción que lo necesita. Crearlo dentro del ciclo que lo llena lo vaciaría en cada
//! vuelta, y crear fuera la fila de una matriz haría que todas fueran la misma. Por eso sale sólo de los ciclos que recorren
//! sus posiciones y de los bloques fuera de los cuales también se usa.

use std::collections::HashSet;

use clrsc::{Location, Token, TokenKind as Kind};

use crate::document::Document;
use crate::reading::Reading;
use crate::reading::statements::{is_assignment, read_parameters};
use crate::text::Edit;

/// El cambio que crea un arreglo. `place` es donde se escribe en una de sus posiciones.
pub fn create(document: &Document, name: &str, place: Location) -> Option<Edit> {
    let reading = document.reading();
    let lines = Lines {
        reading,
        all: reading.statements().collect(),
    };
    let position = lines
        .all
        .iter()
        .rposition(|(tokens, _)| tokens[0].location.start_line <= place.start_line)?;
    let tokens = lines.all[position].0;
    let written = tokens.iter().position(|token| {
        (token.location.start_line, token.location.start_column)
            == (place.start_line, place.start_column)
            && reading.text(token) == name
    })?;
    let indexes = lines.index_names(&tokens[written + 1..]);
    // La función donde está, o todo el programa.
    let region = lines
        .headers_of(position)
        .into_iter()
        .find(|&header| lines.is_function(header))
        .map_or(0..lines.all.len(), |header| {
            header + 1..lines.block_end(header)
        });
    let mut target = position;

    for header in lines.headers_of(position) {
        let from = lines.chain_start(header);
        let to = lines.block_end(from);

        if from < region.start {
            break;
        }

        let is_used_outside = region.clone().any(|index| {
            !(from..to).contains(&index)
                && !lines.is_inside_function(index, region.start)
                && lines.names(index).any(|used| used == name)
        });

        if is_used_outside || lines.visits_positions(header, &indexes) {
            target = from;
        }
    }

    let text = document.text();
    let first = lines.all[target].0[0].start;
    let start = text.line_start(first);

    Some(Edit {
        start,
        end: start,
        text: format!(
            "{}{name} = []{}",
            &text.as_str()[start..first],
            text.line_break()
        ),
    })
}

struct Lines<'a> {
    reading: &'a Reading,
    all: Vec<(&'a [Token], u32)>,
}

impl<'a> Lines<'a> {
    fn kind(&self, index: usize) -> Kind {
        self.all[index].0[0].kind
    }

    fn indent(&self, index: usize) -> u32 {
        self.all[index].1
    }

    fn names(&self, index: usize) -> impl Iterator<Item = &'a str> {
        let reading = self.reading;

        self.all[index]
            .0
            .iter()
            .filter(|token| token.kind == Kind::Identifier)
            .map(move |token| reading.text(token))
    }

    /// Los nombres que hay en los índices que siguen a un arreglo.
    fn index_names(&self, tokens: &'a [Token]) -> HashSet<&'a str> {
        let mut names = HashSet::new();
        let mut depth = 0;

        for token in tokens {
            match token.kind {
                Kind::LBracket => depth += 1,
                Kind::RBracket => depth -= 1,
                _ if depth == 0 => break,
                Kind::Identifier => {
                    names.insert(self.reading.text(token));
                }
                _ => {}
            }
        }
        names
    }

    /// Los encabezados que contienen una instrucción, de dentro hacia fuera.
    fn headers_of(&self, position: usize) -> Vec<usize> {
        let mut indent = self.indent(position);
        let mut headers = Vec::new();

        for index in (0..position).rev() {
            if self.indent(index) < indent {
                indent = self.indent(index);
                headers.push(index);
            }
        }
        headers
    }

    /// El `si` al que pertenece un `sino`.
    fn chain_start(&self, header: usize) -> usize {
        let indent = self.indent(header);
        let mut start = header;

        while self.kind(start) == Kind::Else
            && let Some(previous) = (0..start).rfind(|&index| self.indent(index) <= indent)
        {
            start = previous;
        }
        start
    }

    /// Dónde termina lo que contiene un encabezado, también los `sino` de su `si`.
    fn block_end(&self, header: usize) -> usize {
        let indent = self.indent(header);

        (header + 1..self.all.len())
            .find(|&index| {
                self.indent(index) < indent
                    || (self.indent(index) == indent && self.kind(index) != Kind::Else)
            })
            .unwrap_or(self.all.len())
    }

    fn is_function(&self, header: usize) -> bool {
        read_parameters(self.all[header].0).is_some()
            && self
                .all
                .get(header + 1)
                .is_some_and(|(_, indent)| *indent > self.indent(header))
    }

    fn is_inside_function(&self, position: usize, from: usize) -> bool {
        self.headers_of(position)
            .into_iter()
            .any(|header| header >= from && self.is_function(header))
    }

    /// ¿Cada vuelta del ciclo cambia un índice, sin volver a empezarlo dentro?
    fn visits_positions(&self, header: usize, indexes: &HashSet<&str>) -> bool {
        let tokens = self.all[header].0;

        if !matches!(tokens[0].kind, Kind::For | Kind::While) {
            return false;
        }

        let body = &self.all[header + 1..self.block_end(header)];

        indexes.iter().any(|name| {
            let is_control = tokens[0].kind == Kind::For
                && tokens
                    .get(1)
                    .is_some_and(|token| self.reading.text(token) == *name);
            let mut assignments = body
                .iter()
                .map(|(tokens, _)| *tokens)
                .filter(|tokens| is_assignment(tokens) && self.reading.text(&tokens[0]) == *name)
                .peekable();

            is_control
                || (assignments.peek().is_some()
                    && assignments.all(|tokens| {
                        tokens[1..]
                            .iter()
                            .any(|token| self.reading.text(token) == *name)
                    }))
        })
    }
}
