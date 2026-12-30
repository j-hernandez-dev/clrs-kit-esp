//! Qué función llama a cuál.

use std::collections::HashMap;

use clrsc::{FileId, Index, Location, Program, SymbolId};

use crate::document::Document;
use crate::outline::{Functions, OutlineKind, all_items};
use crate::text::{Position, find_at};

/// Quién llama o a quién se llama: una función, o el nivel principal del programa.
#[derive(Debug)]
pub struct Caller {
    /// Su nombre. El del programa no se puede escribir en CLRS.
    pub name: String,
    /// Sus parámetros.
    pub detail: String,
    /// Si es una función, y no el programa.
    pub is_function: bool,
    /// Lo que abarca.
    pub location: Location,
    /// El lugar de su nombre.
    pub selection: Location,
    symbol: Option<SymbolId>,
}

/// Una función y las veces que llama a otra, o que otra la llama.
#[derive(Debug)]
pub struct Calls<'a> {
    /// La otra.
    pub other: &'a Caller,
    /// Dónde, en el archivo de quien llama.
    pub places: Vec<Location>,
}

/// Las funciones de un programa y sus llamadas.
#[derive(Debug)]
pub struct CallGraph {
    /// El primero es el programa.
    callers: Vec<Caller>,
    /// Quién llama, a quién y dónde. Usar una función como un valor también cuenta.
    calls: Vec<(usize, usize, Location)>,
    /// Si el documento no tiene nada: entonces no hay nivel principal que enseñar.
    is_empty: bool,
}

/// El nivel principal.
const PROGRAM: usize = 0;
const PROGRAM_NAME: &str = "Programa CLRS";

impl CallGraph {
    pub(crate) fn new(program: &Program, index: &Index) -> Self {
        let whole = program
            .main()
            .location
            .unwrap_or(Location::start_of(FileId::MAIN));
        let mut callers = vec![Caller {
            name: PROGRAM_NAME.to_owned(),
            detail: "flujo global".to_owned(),
            is_function: false,
            location: whole,
            selection: Location {
                end_line: whole.start_line,
                end_column: whole.start_column,
                ..whole
            },
            symbol: None,
        }];

        callers.extend(
            all_items(program, index)
                .into_iter()
                .filter(|item| matches!(item.kind, OutlineKind::Function | OutlineKind::Method))
                .map(|item| Caller {
                    name: item.name,
                    detail: item.detail,
                    is_function: true,
                    location: item.location,
                    selection: item.selection,
                    symbol: item.symbol,
                }),
        );

        let places: HashMap<_, _> = callers
            .iter()
            .enumerate()
            .filter_map(|(place, caller)| Some((caller.symbol?, place)))
            .collect();
        let owners: HashMap<_, _> = Functions::of(program, index)
            .iter()
            .filter_map(|(symbol, function)| {
                Some((index.scope_of(function)?, *places.get(&symbol)?))
            })
            .collect();
        let calls = index
            .mentions()
            .iter()
            .filter(|mention| mention.is_read)
            .filter_map(|mention| {
                let callee = *places.get(&mention.symbol)?;
                let caller = owners
                    .get(&index.owner(mention.scope))
                    .copied()
                    .unwrap_or(PROGRAM);

                Some((caller, callee, mention.place))
            })
            .collect();

        Self {
            callers,
            calls,
            is_empty: program.main().location.is_none(),
        }
    }

    /// Las funciones, en el orden del programa.
    pub(crate) fn functions(&self) -> impl Iterator<Item = (usize, &Caller)> {
        self.callers.iter().enumerate().skip(1)
    }

    /// A quién llama algo, y dónde.
    pub(crate) fn called_by(&self, caller: usize) -> impl Iterator<Item = (usize, Location)> {
        self.calls
            .iter()
            .filter(move |(from, ..)| *from == caller)
            .map(|&(_, callee, place)| (callee, place))
    }

    fn find(&self, position: Position) -> Option<&Caller> {
        let calls = self
            .calls
            .iter()
            .filter(|(.., place)| place.file == FileId::MAIN);

        if let Some((_, callee, _)) = find_at(calls, position, |(.., place)| *place) {
            return Some(&self.callers[*callee]);
        }

        let functions = self
            .functions()
            .map(|(_, caller)| caller)
            .filter(|caller| caller.selection.file == FileId::MAIN);

        find_at(functions, position, |caller| caller.selection).or_else(|| {
            let program = (!self.is_empty).then(|| &self.callers[PROGRAM]);

            find_at(program, position, |caller| caller.selection)
        })
    }

    fn group(&self, calls: impl Iterator<Item = (usize, Location)>) -> Vec<Calls<'_>> {
        let mut groups: Vec<(usize, Vec<Location>)> = Vec::new();

        for (other, place) in calls {
            match groups.iter_mut().find(|(known, _)| *known == other) {
                Some((_, places)) => places.push(place),
                None => groups.push((other, vec![place])),
            }
        }
        groups
            .into_iter()
            .map(|(other, places)| Calls {
                other: &self.callers[other],
                places,
            })
            .collect()
    }
}

/// La función que hay en una posición, o a la que se llama en ella.
pub fn caller_at(document: &Document, position: Position) -> Option<&Caller> {
    document.calls()?.find(position)
}

/// Quién llama a una función, por su nombre.
pub fn incoming_calls<'a>(document: &'a Document, name: &str) -> Vec<Calls<'a>> {
    with_caller(document, name, |graph, place| {
        graph.group(
            graph
                .calls
                .iter()
                .filter(|(_, callee, _)| *callee == place)
                .map(|&(caller, _, place)| (caller, place)),
        )
    })
}

/// A quién llama una función, por su nombre.
pub fn outgoing_calls<'a>(document: &'a Document, name: &str) -> Vec<Calls<'a>> {
    with_caller(document, name, |graph, place| {
        graph.group(graph.called_by(place))
    })
}

fn with_caller<'a>(
    document: &'a Document,
    name: &str,
    work: impl FnOnce(&'a CallGraph, usize) -> Vec<Calls<'a>>,
) -> Vec<Calls<'a>> {
    document
        .calls()
        .and_then(|graph| {
            let place = graph
                .callers
                .iter()
                .position(|caller| caller.name == name)?;

            Some(work(graph, place))
        })
        .unwrap_or_default()
}
