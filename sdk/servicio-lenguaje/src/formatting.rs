//! El formato de un documento.
//!
//! El árbol decide a qué nivel va cada línea, y los símbolos, sólo el espacio que hay entre ellos. Los comentarios y las
//! cadenas se quedan como están. Las líneas interiores de un comentario de bloque se mueven lo mismo que la que lo abre: así
//! conservan su alineación.

use std::collections::{BTreeMap, HashMap};

use clrsc::ast::{Block, File, Statement, StatementKind};
use clrsc::{Token, TokenKind as Kind, scan};

use crate::comments::{find_comments, is_space};
use crate::document::Document;
use crate::text::{Text, indentation};
use crate::walk::blocks;

/// Cómo se escribe la sangría.
#[derive(Debug, Clone, Copy)]
pub struct FormatOptions {
    /// Cuántas columnas ocupa un nivel, de 1 a 16.
    pub tab_size: u32,
    /// Si se escribe con espacios, y no con tabulaciones.
    pub uses_spaces: bool,
}

/// El documento con formato. Nada, si ya lo tiene o si un error de sintaxis impide saber dónde van sus bloques.
pub fn format(document: &Document, options: FormatOptions) -> Option<String> {
    let source = document.text().as_str();
    let formatted = Formatter::new(document.text(), document.program()?.main(), options).format();

    (formatted != source).then_some(formatted)
}

struct Formatter<'a> {
    source: &'a str,
    lines: Vec<&'a str>,
    options: FormatOptions,
    /// Los símbolos de cada línea.
    tokens: BTreeMap<usize, Vec<Token>>,
    /// Dónde empiezan los comentarios de cada línea y su texto en ella.
    comments: HashMap<usize, Vec<(usize, &'a str)>>,
    /// El comentario de varias líneas que abre cada una.
    openings: HashMap<usize, usize>,
    /// El que sigue abierto en cada una.
    continuations: HashMap<usize, usize>,
    /// El nivel de las líneas donde empieza una instrucción o un campo.
    depths: HashMap<usize, usize>,
}

/// Una línea cuyo nivel se conoce.
type Known<'a> = Option<(&'a str, usize)>;

impl<'a> Formatter<'a> {
    fn new(text: &'a Text, tree: &File, options: FormatOptions) -> Self {
        let source = text.as_str();
        let mut lines: Vec<_> = source
            .split('\n')
            .map(|line| line.strip_suffix('\r').unwrap_or(line))
            .collect();

        if source.ends_with('\n') {
            lines.pop();
        }

        let mut tokens: BTreeMap<_, Vec<_>> = BTreeMap::new();

        for token in scan(source).0 {
            tokens
                .entry(token.location.start_line as usize)
                .or_default()
                .push(token);
        }

        let mut formatter = Self {
            source,
            lines,
            options: FormatOptions {
                tab_size: if (1..=16).contains(&options.tab_size) {
                    options.tab_size
                } else {
                    4
                },
                ..options
            },
            tokens,
            comments: HashMap::new(),
            openings: HashMap::new(),
            continuations: HashMap::new(),
            depths: line_depths(tree),
        };

        for comment in find_comments(source) {
            let place = text.locate(comment.start, comment.end);
            let (first, last) = (place.start_line as usize, place.end_line as usize);
            let content = &source[comment.start..comment.end];
            let written = content.split(['\r', '\n']).next().unwrap_or(content);

            formatter
                .comments
                .entry(first)
                .or_default()
                .push((comment.start, written));
            if last > first {
                formatter.openings.insert(first, comment.start);
            }
            for line in first + 1..=last {
                formatter.continuations.insert(line, comment.start);
            }
        }
        formatter
    }

    fn width(&self, line: &str) -> u32 {
        indentation(line, self.options.tab_size)
    }

    fn format(&self) -> String {
        let samples = self.indentation_samples();
        let (before, after) = self.neighbors();
        let continued = self.continuation_depths();
        // Cuántas columnas se movió cada comentario de varias líneas.
        let mut shifts: HashMap<usize, i64> = HashMap::new();
        let mut result = Vec::with_capacity(self.lines.len());

        for (index, &line) in self.lines.iter().enumerate() {
            let number = index + 1;

            if let Some(comment) = self.continuations.get(&number) {
                result.push(self.shift(line, shifts.get(comment).copied().unwrap_or(0)));
                continue;
            }

            let depth = self.depth_of(
                line,
                number,
                &samples,
                (before[index], after[index]),
                &continued,
            );
            let formatted = self.format_line(line, number, depth);

            if let Some(&comment) = self.openings.get(&number) {
                shifts.insert(
                    comment,
                    i64::from(self.width(&formatted)) - i64::from(self.width(line)),
                );
            }
            result.push(formatted);
        }

        let line_break = if self.source.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let mut text = result.join(line_break);

        if self.source.ends_with('\n') {
            text.push_str(line_break);
        }
        text
    }

    // ---- Los símbolos de una línea

    fn format_line(&self, line: &str, number: usize, depth: usize) -> String {
        let content = line.trim_matches(is_space);

        if content.is_empty() {
            return String::new();
        }

        let unit = if self.options.uses_spaces {
            " ".repeat(self.options.tab_size as usize)
        } else {
            "\t".to_owned()
        };
        let tokens = self.tokens.get(&number).map_or(&[][..], Vec::as_slice);
        let comments = self.comments.get(&number).map_or(&[][..], Vec::as_slice);
        let written = if tokens.is_empty() && comments.is_empty() {
            content.to_owned()
        } else {
            self.join(tokens, comments)
        };

        unit.repeat(depth) + &written
    }

    /// Une los símbolos y los comentarios en su orden. Un comentario entre símbolos lleva un espacio a cada lado; al final del
    /// código, dos antes.
    fn join(&self, tokens: &[Token], comments: &[(usize, &str)]) -> String {
        /// Un símbolo, por su lugar en la línea, o un comentario.
        #[derive(Clone, Copy)]
        enum Item<'a> {
            Token(usize),
            Comment(&'a str),
        }

        let mut items: Vec<_> = tokens
            .iter()
            .enumerate()
            .map(|(index, token)| (token.start, Item::Token(index)))
            .chain(
                comments
                    .iter()
                    .map(|&(start, text)| (start, Item::Comment(text))),
            )
            .collect();
        let last_token = tokens.last().map_or(0, |token| token.start);
        let mut result = String::new();
        let mut previous = None;

        items.sort_by_key(|(start, _)| *start);
        for (start, item) in items {
            match (previous, item) {
                (None, _) => {}
                (Some(Item::Token(_)), Item::Token(index)) => {
                    if needs_space(tokens, index) {
                        result.push(' ');
                    }
                }
                (Some(Item::Comment(_)), Item::Token(index)) => {
                    if !matches!(
                        tokens[index].kind,
                        Kind::RParen | Kind::RBracket | Kind::Comma
                    ) {
                        result.push(' ');
                    }
                }
                (Some(Item::Token(index)), Item::Comment(_)) => {
                    if start > last_token {
                        result.push_str("  ");
                    } else if !tokens[index].kind.opens_group() {
                        result.push(' ');
                    }
                }
                (Some(Item::Comment(_)), Item::Comment(_)) => result.push(' '),
            }
            result.push_str(match item {
                Item::Token(index) => tokens[index].text(self.source),
                Item::Comment(text) => text,
            });
            previous = Some(item);
        }
        result
    }

    // ---- El nivel de una línea

    /// El nivel más frecuente de las líneas con cada sangría.
    fn indentation_samples(&self) -> HashMap<u32, usize> {
        let mut counts: HashMap<u32, BTreeMap<usize, usize>> = HashMap::new();

        for (&line, &depth) in &self.depths {
            if let Some(line) = self.lines.get(line - 1) {
                *counts
                    .entry(self.width(line))
                    .or_default()
                    .entry(depth)
                    .or_default() += 1;
            }
        }
        counts
            .into_iter()
            .filter_map(|(width, depths)| {
                // De dos igual de frecuentes, el menor.
                let (depth, _) = depths.into_iter().rev().max_by_key(|(_, count)| *count)?;

                Some((width, depth))
            })
            .collect()
    }

    /// La línea de nivel conocido más cercana a cada una, antes y después: un comentario toma el suyo de las instrucciones que
    /// lo rodean.
    fn neighbors(&self) -> (Vec<Known<'a>>, Vec<Known<'a>>) {
        let known = |index: usize| {
            self.depths
                .get(&(index + 1))
                .map(|&depth| (self.lines[index], depth))
        };
        let mut before = vec![None; self.lines.len()];
        let mut after = before.clone();
        let mut last = None;

        for (index, place) in before.iter_mut().enumerate() {
            *place = last;
            last = known(index).or(last);
        }
        last = None;
        for (index, place) in after.iter_mut().enumerate().rev() {
            *place = last;
            last = known(index).or(last);
        }
        (before, after)
    }

    /// Cuántos grupos siguen abiertos en cada línea que continúa una instrucción.
    fn continuation_depths(&self) -> HashMap<usize, usize> {
        let mut depths = HashMap::new();
        let mut open = 0_usize;

        for (&line, tokens) in &self.tokens {
            if open > 0 {
                let closings = tokens
                    .iter()
                    .take_while(|token| token.kind.closes_group())
                    .count();

                depths.insert(line, open.saturating_sub(closings));
            }
            for token in tokens {
                if token.kind.opens_group() {
                    open += 1;
                } else if token.kind.closes_group() {
                    open = open.saturating_sub(1);
                }
            }
        }
        depths
    }

    fn depth_of(
        &self,
        line: &str,
        number: usize,
        samples: &HashMap<u32, usize>,
        (previous, next): (Known<'_>, Known<'_>),
        continued: &HashMap<usize, usize>,
    ) -> usize {
        if let Some(&depth) = self.depths.get(&number) {
            return depth;
        }
        if let Some((extra, (_, depth))) = continued.get(&number).zip(previous) {
            return depth + extra;
        }

        let width = self.width(line);

        if let Some(&depth) = samples.get(&width) {
            return depth;
        }

        match (previous, next) {
            (Some((_, _)), Some((after, depth))) if width == self.width(after) => depth,
            (Some((before, depth)), next) => {
                let known = self.width(before);

                if width > known {
                    depth + 1
                } else if width < known {
                    next.map_or(depth, |(_, depth)| depth)
                } else {
                    depth
                }
            }
            (None, next) => next.map_or(0, |(_, depth)| depth),
        }
    }

    /// Mueve una línea interior de un comentario.
    fn shift(&self, line: &str, columns: i64) -> String {
        if columns == 0 {
            return line.to_owned();
        }

        let content = line.trim_start_matches([' ', '\t']);

        if content.is_empty() {
            return String::new();
        }

        let width =
            usize::try_from((i64::from(self.width(line)) + columns).max(0)).unwrap_or_default();
        let tab = self.options.tab_size as usize;

        if self.options.uses_spaces {
            " ".repeat(width) + content
        } else {
            "\t".repeat(width / tab) + &" ".repeat(width % tab) + content
        }
    }
}

const fn is_binary(kind: Kind) -> bool {
    kind.is_comparison()
        || matches!(
            kind,
            Kind::Assignment
                | Kind::Plus
                | Kind::Minus
                | Kind::Multiply
                | Kind::Divide
                | Kind::Power
                | Kind::Mod
                | Kind::And
                | Kind::Or
        )
}

/// Si un símbolo va delante de su operando: un signo, o `*` con un puntero.
fn is_prefix(tokens: &[Token], index: usize) -> bool {
    matches!(
        tokens[index].kind,
        Kind::Plus | Kind::Minus | Kind::Multiply
    ) && index.checked_sub(1).is_none_or(|previous| {
        let kind = tokens[previous].kind;

        is_binary(kind)
            || kind.opens_group()
            || matches!(
                kind,
                Kind::Comma
                    | Kind::Return
                    | Kind::Write
                    | Kind::Read
                    | Kind::If
                    | Kind::While
                    | Kind::To
                    | Kind::Downto
                    | Kind::By
                    | Kind::Not
            )
    })
}

/// Si entre un símbolo y el anterior va un espacio.
fn needs_space(tokens: &[Token], index: usize) -> bool {
    let current = tokens[index].kind;
    let previous = tokens[index - 1].kind;

    if current.closes_group()
        || matches!(
            current,
            Kind::Comma | Kind::Semicolon | Kind::Colon | Kind::Dot
        )
        || previous.opens_group()
        || previous == Kind::Dot
    {
        return false;
    }
    match current {
        // `*(p + 1)`, pero `2 * (p + 1)`.
        Kind::LParen => {
            previous != Kind::Identifier
                && !(previous == Kind::Multiply && is_prefix(tokens, index - 1))
        }
        Kind::LBracket => !matches!(previous, Kind::Identifier | Kind::RBracket),
        _ if matches!(previous, Kind::Comma | Kind::Colon | Kind::Semicolon) => true,
        _ if is_binary(current) && !is_prefix(tokens, index) => true,
        _ => !is_prefix(tokens, index - 1),
    }
}

/// El nivel de cada línea donde empieza algo del programa. Si empiezan dos cosas, el menor.
fn line_depths(tree: &File) -> HashMap<usize, usize> {
    let mut depths = HashMap::new();
    let mut mark = |line: u32, depth: usize| {
        depths
            .entry(line as usize)
            .and_modify(|known: &mut usize| *known = depth.min(*known))
            .or_insert(depth);
    };

    // La cabecera de inclusiones siempre va en el margen.
    for include in &tree.includes {
        mark(include.location.start_line, 0);
    }
    for structure in &tree.structures {
        mark(structure.location.start_line, 0);
        for field in &structure.fields {
            mark(field.location.start_line, 1);
        }
    }
    for statement in &tree.statements {
        mark_statement(statement, 0, &mut mark);
    }
    depths
}

fn mark_statement(statement: &Statement, depth: usize, mark: &mut impl FnMut(u32, usize)) {
    mark(statement.location.start_line, depth);

    if let StatementKind::If {
        branches,
        otherwise,
    } = &statement.kind
    {
        for (condition, _) in &branches[1..] {
            mark(condition.location.start_line, depth);
        }
        if let Some(Block { location, .. }) = otherwise {
            mark(location.start_line, depth);
        }
    }
    for block in blocks(statement) {
        for inside in &block.statements {
            mark_statement(inside, depth + 1, mark);
        }
    }
}
