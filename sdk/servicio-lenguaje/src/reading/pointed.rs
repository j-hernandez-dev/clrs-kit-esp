//! A qué estructuras puede apuntar lo que se escribe, según lo que se guarda en cada variable, en cada campo y en cada
//! parámetro, y lo que devuelve cada función. No sigue el orden en que ocurre: eso lo hacen los avisos de memoria. Responde
//! también con errores en el programa, que es como está mientras se escribe.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use catalogo::Library;
use catalogo::memory::{self, Type};
use clrsc::{Token, TokenKind as Kind};

use super::statements::{is_assignment, read_calls};
use super::{Name, NameId, NameKind, Origin, Reading};

const RESERVES: [&str; 5] = [
    memory::RESERVE,
    memory::RESERVE_ZEROED,
    memory::RESERVE_ALIGNED,
    memory::RESERVE_OWNED,
    memory::RESERVE_SHARED,
];
/// Las que devuelven el mismo puntero que reciben, u otro a lo mismo.
const SAME_POINTER: [&str; 8] = [
    memory::TRANSFER,
    memory::CLONE,
    memory::LEND,
    memory::LEND_MUTABLE,
    memory::SHARE,
    memory::WEAKEN,
    memory::RESIZE,
    memory::ADDRESS,
];

/// Un sitio donde se guarda algo.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Place {
    /// Una variable, un parámetro o lo que devuelve una función, por donde se declara.
    Name(Origin),
    /// El campo con ese nombre, de cualquier estructura.
    Field(String),
}

/// Un trozo del texto de un archivo, por sus símbolos.
type Written = (usize, Range<usize>);

/// De dónde sale un valor.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Source {
    Unknown,
    /// Es un puntero a esa estructura.
    Structure(Origin),
    /// Es lo que haya en ese sitio.
    Place(Place),
}

/// Las estructuras que puede haber delante de un punto.
#[derive(Debug)]
pub struct Pointed {
    /// Dónde se declara cada una.
    pub structures: HashSet<Origin>,
    /// Si no puede ser ninguna otra.
    pub is_complete: bool,
}

/// Lo que se guarda en cada sitio de un documento y de los archivos que incluye.
#[derive(Debug)]
pub struct PointedStructures {
    /// Nada, si no se sabe qué se guarda.
    sources: HashMap<Place, Vec<Option<Written>>>,
}

impl PointedStructures {
    pub fn new(document: &Reading) -> Self {
        let mut known = Self {
            sources: HashMap::new(),
        };

        for file in 0..=document.files.len() {
            Files { document }.collect(file, &mut known.sources);
        }
        known
    }

    /// Las de lo que va delante de un punto del documento, siguiendo de dónde sale cada cosa.
    pub fn before(&self, document: &Reading, dot: &Token) -> Pointed {
        let files = Files { document };
        let statement = document.statement_with(dot).tokens.clone();
        let written = (
            0,
            files.expression_before(0, &statement, document.index_of(dot)),
        );
        let mut found = Pointed {
            structures: HashSet::new(),
            is_complete: true,
        };
        let mut seen = HashSet::new();
        let mut pending = files.read(&written);

        while let Some(source) = pending.pop() {
            match source {
                Source::Unknown => found.is_complete = false,
                Source::Structure(structure) => {
                    found.structures.insert(structure);
                }
                Source::Place(place) => match self.sources.get(&place) {
                    _ if seen.contains(&place) => {}
                    None => {
                        found.is_complete = false;
                        seen.insert(place);
                    }
                    Some(stored) => {
                        for written in stored {
                            match written {
                                Some(written) => pending.extend(files.read(written)),
                                None => pending.push(Source::Unknown),
                            }
                        }
                        seen.insert(place);
                    }
                },
            }
        }
        found
    }
}

/// El documento y los archivos que incluye. El cero es el documento.
#[derive(Clone, Copy)]
struct Files<'a> {
    document: &'a Reading,
}

impl<'a> Files<'a> {
    fn reading(self, file: usize) -> &'a Reading {
        file.checked_sub(1)
            .map_or(self.document, |index| &self.document.files[index].reading)
    }

    fn all(self) -> impl Iterator<Item = (usize, &'a Reading)> {
        (0..=self.document.files.len()).map(move |file| (file, self.reading(file)))
    }

    /// Dónde se declara un nombre. Los de una lectura se cuentan desde ella.
    fn origin(file: usize, name: &Name) -> Origin {
        (
            if name.source == 0 { file } else { name.source },
            name.token.start,
        )
    }

    fn structures(self) -> impl Iterator<Item = (usize, &'a Reading, &'a Name)> {
        self.all().flat_map(|(file, reading)| {
            reading
                .structures()
                .into_iter()
                .map(move |structure| (file, reading, reading.name(structure)))
        })
    }

    /// Un nombre del programa. Un archivo incluido se leyó solo: lo que él incluye está en otra lectura.
    fn find(self, file: usize, token: &Token) -> Option<(usize, NameId)> {
        let reading = self.reading(file);

        reading.find(token).map(|name| (file, name)).or_else(|| {
            let text = reading.text(token);

            if Library::of(text).is_some() {
                return None;
            }
            self.all()
                .find_map(|(other, reading)| Some((other, reading.own(super::PROGRAM, text)?)))
        })
    }

    fn name(self, (file, id): (usize, NameId)) -> &'a Name {
        self.reading(file).name(id)
    }

    // ---- Lo que se guarda en algún sitio

    fn collect(self, file: usize, sources: &mut HashMap<Place, Vec<Option<Written>>>) {
        let reading = self.reading(file);
        let mut add = |place: Place, written: Option<Written>| {
            sources.entry(place).or_default().push(written);
        };

        for statement in &reading.statements {
            let range = &statement.tokens;
            let tokens = &reading.tokens[range.clone()];
            let part = |start: usize, end: usize| (file, range.start + start..range.start + end);

            if tokens[0].kind == Kind::Return {
                if let Some(owner) = reading.scope(reading.scope(statement.scope).region).owner {
                    add(
                        Place::Name(Self::origin(file, reading.name(owner))),
                        Some(part(1, tokens.len())),
                    );
                }
            } else if let Some((_, name)) = statement.target {
                let start = tokens
                    .iter()
                    .position(|token| token.kind == Kind::Assignment)
                    .map_or(0, |index| index + 1);
                let end = if is_assignment(tokens) {
                    None
                } else {
                    tokens
                        .iter()
                        .position(|token| matches!(token.kind, Kind::To | Kind::Downto))
                }
                .unwrap_or(tokens.len());

                add(
                    Place::Name(Self::origin(file, reading.name(name))),
                    Some(part(start, end.max(start))),
                );
            } else if statement.declares.is_none()
                && let Some(position) = find_outside(tokens, |kind| kind == Kind::Assignment)
                && position > 1
                && tokens[position - 2].kind == Kind::Dot
            {
                add(
                    Place::Field(reading.text(&tokens[position - 1]).to_owned()),
                    Some(part(position + 1, tokens.len())),
                );
            }
            if statement.declares.is_none() {
                self.collect_calls(file, range, &mut add);
            }
        }
    }

    /// Lo que recibe cada parámetro.
    fn collect_calls(
        self,
        file: usize,
        range: &Range<usize>,
        add: &mut impl FnMut(Place, Option<Written>),
    ) {
        let reading = self.reading(file);
        let tokens = &reading.tokens[range.clone()];
        let calls = read_calls(tokens).all;

        for call in &calls {
            let opening = reading.index_of(&call.callee) + 1;
            let values = split_arguments(&reading.tokens[..range.end], opening);

            for function in self.functions_called(file, &call.callee) {
                let owner = self.reading(function.0);
                let parameters = self
                    .name(function)
                    .parameter_names
                    .iter()
                    .map(|&id| owner.name(id))
                    // `este` no está entre los argumentos.
                    .filter(|name| !name.is_receiver);

                // Lo que falta es NULO.
                for (index, parameter) in parameters.enumerate().take(call.arguments.len()) {
                    add(
                        Place::Name(Self::origin(function.0, parameter)),
                        Some((file, values.get(index).cloned().unwrap_or(opening..opening))),
                    );
                }
            }
        }

        // Una función que se guarda o se pasa a otra: no se sabe con qué se la llama.
        for token in tokens {
            if token.kind != Kind::Identifier
                || calls.iter().any(|call| call.callee.start == token.start)
                || reading.is_member_name(token)
            {
                continue;
            }
            if let Some(name) = self.find(file, token) {
                let owner = self.reading(name.0);

                for &parameter in &self.name(name).parameter_names {
                    add(
                        Place::Name(Self::origin(name.0, owner.name(parameter))),
                        None,
                    );
                }
            }
        }
    }

    fn functions_called(self, file: usize, callee: &Token) -> Vec<(usize, NameId)> {
        let reading = self.reading(file);

        if reading.is_member_name(callee) {
            let text = reading.text(callee);

            return self
                .structures()
                .flat_map(|(file, reading, structure)| {
                    structure
                        .methods
                        .iter()
                        .filter(|&&method| reading.name(method).text == text)
                        .map(move |&method| (file, method))
                })
                .collect();
        }
        self.find(file, callee)
            .filter(|&name| is_function(self.name(name)))
            .into_iter()
            .collect()
    }

    // ---- De dónde sale un valor

    /// De dónde sale el valor de una expresión. Nada, si no es un puntero.
    fn read(self, (file, range): &Written) -> Vec<Source> {
        let file = *file;
        let all = &self.reading(file).tokens;
        let range = without_group(all, range.clone());
        let tokens = &all[range.clone()];
        let part =
            |start: usize, end: usize| self.read(&(file, range.start + start..range.start + end));
        let both = |place: usize| {
            let mut sources = part(0, place);

            sources.extend(part(place + 1, tokens.len()));
            sources
        };
        let Some(first) = tokens.first() else {
            return Vec::new();
        };

        if let Some(choice) = find_outside(tokens, |kind| matches!(kind, Kind::Or | Kind::And)) {
            return both(choice);
        }
        match first.kind {
            Kind::Not => return Vec::new(),
            // `*p`, si apunta a estructuras, es una de ellas.
            Kind::Multiply => return part(1, tokens.len()),
            _ => {}
        }
        // Lo que da un número o un valor lógico, y nunca un puntero.
        if find_outside(tokens, |kind| {
            kind.is_comparison()
                || matches!(
                    kind,
                    Kind::Multiply | Kind::Divide | Kind::Mod | Kind::Power
                )
        })
        .is_some()
        {
            return Vec::new();
        }
        if let Some(sum) = find_outside(tokens, |kind| matches!(kind, Kind::Plus | Kind::Minus)) {
            return if sum == 0 { Vec::new() } else { both(sum) };
        }

        match first.kind {
            // Lo que guarda un arreglo no se sigue.
            Kind::LBracket => vec![Source::Unknown],
            Kind::Identifier | Kind::LParen => self.read_chain(file, &range),
            _ => Vec::new(),
        }
    }

    /// `nombre`, `F(x)` o `(…)` con lo que se selecciona después: manda lo último.
    fn read_chain(self, file: usize, range: &Range<usize>) -> Vec<Source> {
        let tokens = &self.reading(file).tokens[range.clone()];
        let kind_at = |index: usize| tokens.get(index).map(|token| token.kind);
        let (mut sources, mut index) = if tokens[0].kind == Kind::LParen {
            let closing = closing_of(tokens, 0);

            (
                self.read(&(file, range.start + 1..range.start + closing.max(1))),
                closing,
            )
        } else if kind_at(1) == Some(Kind::LParen) {
            (self.read_call(file, range), closing_of(tokens, 1))
        } else {
            (self.read_name(file, &tokens[0]), 0)
        };

        index += 1;
        while index < tokens.len() {
            match tokens[index].kind {
                Kind::LBracket => index = closing_of(tokens, index),
                Kind::Dot => {
                    let Some(member) = tokens
                        .get(index + 1)
                        .filter(|member| member.kind == Kind::Identifier)
                    else {
                        // Todavía se está escribiendo.
                        return Vec::new();
                    };

                    if kind_at(index + 2) == Some(Kind::LParen) {
                        sources = self
                            .functions_called(file, member)
                            .into_iter()
                            .map(|method| {
                                Source::Place(Place::Name(Self::origin(
                                    method.0,
                                    self.name(method),
                                )))
                            })
                            .collect();
                        index = closing_of(tokens, index + 2);
                    } else {
                        sources = self.read_field(self.reading(file).text(member));
                        index += 1;
                    }
                }
                _ => return vec![Source::Unknown],
            }
            index += 1;
        }
        sources
    }

    fn read_name(self, file: usize, token: &Token) -> Vec<Source> {
        let Some(found) = self.find(file, token) else {
            return if memory::is_type(self.reading(file).text(token)) {
                Vec::new()
            } else {
                vec![Source::Unknown]
            };
        };
        let name = self.name(found);
        let origin = Self::origin(found.0, name);

        if name.is_receiver {
            return vec![name.structure.map_or(Source::Unknown, |structure| {
                let structure = self.reading(found.0).name(structure);

                Source::Structure(Self::origin(found.0, structure))
            })];
        }
        match name.kind {
            // `Nodo.clave`, en `Desplazamiento`.
            NameKind::Structure => vec![Source::Structure(origin)],
            _ if is_function(name) => Vec::new(),
            _ => vec![Source::Place(Place::Name(origin))],
        }
    }

    /// Un campo que no guarda punteros no lleva a ninguna estructura.
    fn read_field(self, text: &str) -> Vec<Source> {
        let mut types = self
            .structures()
            .flat_map(|(_, reading, structure)| {
                structure.fields.iter().map(|&field| reading.name(field))
            })
            .filter(|field| field.text == text)
            .map(|field| field.value_type.as_str())
            .peekable();
        let is_known = types.peek().is_some();

        if is_known && types.all(|value_type| value_type != Type::Pointer.name()) {
            Vec::new()
        } else {
            vec![Source::Place(Place::Field(text.to_owned()))]
        }
    }

    fn read_call(self, file: usize, range: &Range<usize>) -> Vec<Source> {
        let reading = self.reading(file);
        let callee = reading.tokens[range.start];

        if let Some(found) = self.find(file, &callee) {
            let name = self.name(found);

            return vec![if is_function(name) {
                Source::Place(Place::Name(Self::origin(found.0, name)))
            } else {
                Source::Unknown
            }];
        }

        let text = reading.text(&callee);
        let first = split_arguments(&reading.tokens[..range.end], range.start + 1)
            .into_iter()
            .next()
            .unwrap_or(range.start..range.start);

        if RESERVES.contains(&text) {
            let structure = (first.len() == 1)
                .then(|| self.find(file, &reading.tokens[first.start]))
                .flatten()
                .filter(|&found| self.name(found).kind == NameKind::Structure);

            // Lo que hay en un bloque de punteros no se sigue.
            return if let Some(found) = structure {
                vec![Source::Structure(Self::origin(found.0, self.name(found)))]
            } else if !first.is_empty()
                && reading.text(&reading.tokens[first.start]) == Type::Pointer.name()
            {
                vec![Source::Unknown]
            } else {
                Vec::new()
            };
        }
        if SAME_POINTER.contains(&text) {
            return self.read(&(file, first));
        }
        if Library::of(text).is_none() {
            vec![Source::Unknown]
        } else {
            Vec::new()
        }
    }

    /// Lo que se selecciona con un punto: desde ahí hacia atrás.
    fn expression_before(self, file: usize, statement: &Range<usize>, dot: usize) -> Range<usize> {
        let tokens = &self.reading(file).tokens[statement.clone()];
        let end = dot - statement.start;
        let mut begin = end;

        loop {
            let mut name = begin.checked_sub(1);

            while let Some(index) = name
                && tokens[index].kind.closes_group()
            {
                name = opening_of(tokens, index).checked_sub(1);
            }

            // Un paréntesis sin nombre delante es un grupo, y ahí empieza.
            let Some(index) = name.filter(|&index| tokens[index].kind == Kind::Identifier) else {
                return statement.start + name.map_or(0, |index| index + 1)..dot;
            };

            if index == 0 || tokens[index - 1].kind != Kind::Dot {
                return statement.start + index..dot;
            }
            begin = index - 1;
        }
    }
}

const fn is_function(name: &Name) -> bool {
    matches!(name.kind, NameKind::Function | NameKind::Method)
}

/// El primer símbolo de una clase que no está dentro de `()` ni de `[]`.
fn find_outside(tokens: &[Token], accepts: impl Fn(Kind) -> bool) -> Option<usize> {
    let mut index = 0;

    while index < tokens.len() {
        if accepts(tokens[index].kind) {
            return Some(index);
        }
        if tokens[index].kind.opens_group() {
            index = closing_of(tokens, index);
        }
        index += 1;
    }
    None
}

/// Dónde se cierra una apertura; si no se cierra, el final.
fn closing_of(tokens: &[Token], start: usize) -> usize {
    let mut depth = 0_i32;

    for (index, token) in tokens.iter().enumerate().skip(start) {
        depth += i32::from(token.kind.opens_group()) - i32::from(token.kind.closes_group());
        if depth == 0 {
            return index;
        }
    }
    tokens.len()
}

/// Dónde se abre lo que se cierra en un lugar; si no se abre, el comienzo.
fn opening_of(tokens: &[Token], end: usize) -> usize {
    let mut depth = 0_i32;

    for index in (0..=end).rev() {
        let kind = tokens[index].kind;

        depth += i32::from(kind.closes_group()) - i32::from(kind.opens_group());
        if depth == 0 {
            return index;
        }
    }
    0
}

/// Los argumentos de la llamada cuyo paréntesis está en `opening`.
fn split_arguments(tokens: &[Token], opening: usize) -> Vec<Range<usize>> {
    let end = closing_of(tokens, opening);
    let mut parts = Vec::new();
    let mut start = opening + 1;

    while start < end {
        let comma = find_outside(&tokens[start..end], |kind| kind == Kind::Comma);
        let stop = comma.map_or(end, |comma| start + comma);

        parts.push(start..stop);
        start = stop + 1;
    }
    parts
}

fn without_group(tokens: &[Token], range: Range<usize>) -> Range<usize> {
    let mut inner = range;

    while !inner.is_empty()
        && tokens[inner.start].kind == Kind::LParen
        && closing_of(&tokens[inner.clone()], 0) == inner.len() - 1
    {
        inner = inner.start + 1..inner.end - 1;
    }
    inner
}
