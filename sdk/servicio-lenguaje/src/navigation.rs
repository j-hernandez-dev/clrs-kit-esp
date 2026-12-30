//! Dónde se declara lo que hay en una posición y dónde se usa.

use std::collections::HashSet;

use clrsc::ast::{ExpressionKind, StatementKind};
use clrsc::{FileId, Index, Location, Mention, Program, SymbolId};

use crate::document::Document;
use crate::text::{Position, find_at};
use crate::walk::{all_expressions, all_statements};

/// Dónde se declara lo que hay en una posición. Un campo, o la llamada a un método, puede ser de varias estructuras.
pub fn definitions(document: &Document, position: Position) -> Vec<Location> {
    let Some((program, index)) = document.meaning() else {
        return Vec::new();
    };
    let Some(found) = mention_at(index, position) else {
        return fields_at(program, index, position)
            .into_iter()
            .filter(|field| field.is_declaration)
            .map(|field| field.place)
            .collect();
    };

    index
        .mentions()
        .iter()
        .filter(|mention| mention.place == found.place)
        .filter_map(|mention| index.symbol(mention.symbol).definition())
        .collect()
}

/// Dónde se usa lo que hay en una posición, en todos los archivos del programa.
pub fn references(
    document: &Document,
    position: Position,
    includes_declaration: bool,
) -> Vec<Location> {
    let Some((program, index)) = document.meaning() else {
        return Vec::new();
    };
    let mut places: Vec<_> = match mention_at(index, position) {
        Some(found) => {
            let definition = index.symbol(found.symbol).definition();
            let is_loop = definition.is_some_and(|place| loop_variables(program).contains(&place));

            // Un `para` crea su variable y la cambia en el mismo sitio.
            places_of(index, found.symbol)
                .filter(|&place| includes_declaration || is_loop || Some(place) != definition)
                .collect()
        }
        None => fields_at(program, index, position)
            .into_iter()
            .filter(|field| includes_declaration || !field.is_declaration)
            .map(|field| field.place)
            .collect(),
    };
    let mut seen = HashSet::new();

    places.retain(|place| seen.insert(*place));
    places
}

/// El nombre que hay donde está el cursor.
pub(crate) fn mention_at(index: &Index, position: Position) -> Option<&Mention> {
    let own = index
        .mentions()
        .iter()
        .filter(|mention| mention.place.file == FileId::MAIN)
        // `este` no se declara ni se cambia: sólo se usa.
        .filter(|mention| mention.is_read || !index.symbol(mention.symbol).is_receiver);

    find_at(own, position, |mention| mention.place)
}

/// Todos los lugares donde está escrito el nombre de algo.
pub(crate) fn places_of(index: &Index, symbol: SymbolId) -> impl Iterator<Item = Location> {
    index
        .mentions()
        .iter()
        .filter(move |mention| mention.symbol == symbol)
        .map(|mention| mention.place)
}

fn loop_variables(program: &Program) -> HashSet<Location> {
    all_statements(program.statements())
        .into_iter()
        .filter_map(|(statement, _)| match &statement.kind {
            StatementKind::For(cycle) => Some(cycle.variable.location),
            _ => None,
        })
        .collect()
}

struct FieldPlace<'a> {
    name: &'a str,
    place: Location,
    is_declaration: bool,
}

/// Los campos que se llaman como el de una posición. No son símbolos, porque varias estructuras pueden tener uno igual.
fn fields_at<'a>(program: &'a Program, index: &Index, position: Position) -> Vec<FieldPlace<'a>> {
    let statements = all_statements(program.statements());
    let declared = index
        .structures(program)
        .flat_map(|(_, structure)| &structure.fields)
        .map(|field| (&field.name, true));
    let used = all_expressions(&statements).filter_map(|(expression, _)| match &expression.kind {
        ExpressionKind::Field { field, .. } => Some((field, false)),
        _ => None,
    });
    let mut fields: Vec<_> = declared
        .chain(used)
        .map(|(name, is_declaration)| FieldPlace {
            name: &name.text,
            place: name.location,
            is_declaration,
        })
        .collect();
    let own = fields
        .iter()
        .filter(|field| field.place.file == FileId::MAIN);
    let name = find_at(own, position, |field| field.place).map(|field| field.name);

    fields.retain(|field| Some(field.name) == name);
    fields
}
