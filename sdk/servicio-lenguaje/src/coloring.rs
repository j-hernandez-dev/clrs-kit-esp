//! Qué es cada nombre del documento, para darle color.

use catalogo::Library;
use catalogo::memory::is_type;
use clrsc::{Location, TokenKind};

use crate::document::Document;
use crate::reading::NameKind;
use crate::tags::{TagMark, read_tags};
use crate::text::start_of;

/// La clase de algo que lleva color. Son las que ya conocen los editores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada una se llama como lo que es")]
pub enum ColorKind {
    Function,
    Variable,
    Parameter,
    Type,
    Structure,
    Field,
    Method,
    /// `@etiquetas`.
    Keyword,
    /// La coma entre dos etiquetas.
    Operator,
    /// Una etiqueta.
    Member,
}

/// Algo más que se sabe de un nombre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorTrait {
    /// Aquí se declara.
    Declaration,
    /// Aquí cambia su valor.
    Modification,
    /// Es de una biblioteca.
    Library,
}

/// Un trozo del texto y lo que es.
#[derive(Debug, PartialEq, Eq)]
pub struct ColoredName {
    /// Dónde está. Nunca pasa de una línea.
    pub location: Location,
    /// Qué es.
    pub kind: ColorKind,
    /// Algo más, si lo hay.
    pub is: Option<ColorTrait>,
}

/// Los nombres del documento y las etiquetas de sus pruebas, en orden.
pub fn color_names(document: &Document) -> Vec<ColoredName> {
    let reading = document.reading();
    let mut names: Vec<_> = reading
        .tokens()
        .iter()
        .filter(|token| token.kind == TokenKind::Identifier)
        .filter_map(|token| {
            let text = reading.text(token);
            let (kind, is) = if let Some(id) = reading.find(token) {
                let is = if reading.is_declaration(id, token) {
                    Some(ColorTrait::Declaration)
                } else if reading.is_assigned(token) {
                    Some(ColorTrait::Modification)
                } else {
                    None
                };

                (kind_of(reading.name(id).kind), is)
            } else if reading.is_member_name(token) {
                // Un campo o un método lo es aunque ninguna estructura lo tenga todavía.
                let kind = if reading.has_arguments(token) {
                    ColorKind::Method
                } else {
                    ColorKind::Field
                };

                (kind, None)
            } else {
                let kind = if is_type(text) {
                    ColorKind::Type
                } else {
                    Library::of(text).map(|_| ColorKind::Function)?
                };

                (kind, Some(ColorTrait::Library))
            };

            Some(ColoredName {
                location: token.location,
                kind,
                is,
            })
        })
        .collect();

    names.extend(
        read_tags(document.text())
            .marks
            .into_iter()
            .map(|(mark, location)| ColoredName {
                location,
                kind: match mark {
                    TagMark::Label => ColorKind::Keyword,
                    TagMark::Comma => ColorKind::Operator,
                    TagMark::Tag => ColorKind::Member,
                },
                is: None,
            }),
    );
    names.sort_by_key(|name| start_of(name.location));
    names
}

/// Lo que distingue a una palabra de un programa que sólo se enseña, como en un informe.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada una se llama como lo que es")]
pub enum WordKind {
    Keyword,
    /// El nombre de una función, donde se declara o se llama.
    Function,
    Number,
    Text,
}

/// Las palabras con color de un texto, en orden. Las demás son nombres y signos.
pub fn color_words(source: &str) -> Vec<(Location, WordKind)> {
    let (tokens, _) = clrsc::scan(source);
    // Dentro de unos paréntesis, una instrucción sigue en la línea siguiente.
    let mut open = 0_usize;
    let mut words = Vec::new();

    for (index, token) in tokens.iter().enumerate() {
        let kind = match token.kind {
            TokenKind::Text => Some(WordKind::Text),
            TokenKind::Number | TokenKind::Scientific => Some(WordKind::Number),
            TokenKind::Identifier => tokens
                .get(index + 1)
                .filter(|next| next.kind == TokenKind::LParen)
                .filter(|next| open > 0 || next.location.start_line == token.location.start_line)
                .map(|_| WordKind::Function),
            _ => TokenKind::keyword(token.text(source)).map(|_| WordKind::Keyword),
        };

        match token.kind {
            TokenKind::LParen | TokenKind::LBracket => open += 1,
            TokenKind::RParen | TokenKind::RBracket => open = open.saturating_sub(1),
            _ => {}
        }
        words.extend(kind.map(|kind| (token.location, kind)));
    }
    words
}

const fn kind_of(kind: NameKind) -> ColorKind {
    match kind {
        NameKind::Function => ColorKind::Function,
        NameKind::Variable => ColorKind::Variable,
        NameKind::Parameter => ColorKind::Parameter,
        NameKind::Structure => ColorKind::Structure,
        NameKind::Field => ColorKind::Field,
        NameKind::Method => ColorKind::Method,
    }
}
