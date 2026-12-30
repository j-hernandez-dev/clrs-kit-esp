//! El cambio de nombre de algo en todo un documento, sin cambiar lo que hace el programa. Si no se puede, se dice por qué.

use std::collections::HashSet;

use clrsc::{
    FileId, Index, Location, Program, ScopeId, ScopeKind, SymbolId, Token, TokenKind, scan,
};

use crate::describe::names_of;
use crate::document::Document;
use crate::navigation::{mention_at, places_of};
use crate::reading::{Members, NameId, Reading};
use crate::text::Position;

/// Un cambio de nombre.
#[derive(Debug, PartialEq, Eq)]
pub struct Renaming {
    /// Dónde está escrito el nombre en el documento.
    pub places: Vec<Location>,
    /// Lo que conviene saber después: los archivos que incluyen a éste no cambian.
    pub notice: Option<String>,
}

/// Lo que se puede renombrar en una posición: su nombre y su lugar.
pub fn prepare_renaming(
    document: &Document,
    position: Position,
) -> Result<(String, Location), String> {
    if let Some(member) = find_member(document, position)? {
        let reading = document.reading();

        return Ok((reading.name(member.id).text.clone(), member.word.location));
    }

    let target = Target::find(document, position)?;

    Ok((target.name().to_owned(), target.place))
}

/// Cambia el nombre de lo que hay en una posición.
pub fn rename(document: &Document, position: Position, new_name: &str) -> Result<Renaming, String> {
    if let Some(member) = find_member(document, position)? {
        return rename_member(document.reading(), &member, new_name);
    }

    let target = Target::find(document, position)?;

    check_name(new_name, false)?;
    if new_name == target.name() {
        return Ok(Renaming {
            places: Vec::new(),
            notice: None,
        });
    }
    target.check_collisions(new_name)?;

    let is_global = target.index.symbol(target.symbol).scope == Index::PROGRAM;

    Ok(Renaming {
        places: places_of(target.index, target.symbol)
            .filter(|place| place.file == FileId::MAIN)
            .collect(),
        // Un nombre global puede usarse en archivos que incluyen a éste.
        notice: is_global.then(|| describe_other_files(target.name(), new_name)),
    })
}

fn describe_other_files(old_name: &str, new_name: &str) -> String {
    format!(
        "Se renombró «{old_name}» a «{new_name}» en este archivo. Si otros archivos lo incluyen, actualiza allí sus usos."
    )
}

/// `is_member`: un campo o un método también se puede llamar `y` u `o`.
fn check_name(name: &str, is_member: bool) -> Result<(), String> {
    let is_valid = name.starts_with(|first: char| first.is_ascii_alphabetic() || first == '_')
        && name
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '_');

    if !is_valid {
        return Err(format!("«{name}» no es un identificador CLRS válido."));
    }

    let written = if is_member {
        format!("a.{name}")
    } else {
        name.to_owned()
    };

    if scan(&written)
        .0
        .last()
        .is_some_and(|token| token.kind == TokenKind::Identifier)
    {
        Ok(())
    } else {
        Err(format!(
            "«{name}» es una palabra reservada de CLRS y no puede usarse como nombre."
        ))
    }
}

fn explain_collision(name: &str) -> String {
    format!(
        "El nombre «{name}» ya identifica otro símbolo visible y el renombrado cambiaría el comportamiento del programa."
    )
}

fn explain_foreign(name: &str, file: &str) -> String {
    format!("«{name}» está declarado en {file}; renómbralo desde ese archivo.")
}

/// Un símbolo del programa que se puede renombrar.
struct Target<'a> {
    program: &'a Program,
    index: &'a Index,
    symbol: SymbolId,
    place: Location,
}

impl<'a> Target<'a> {
    fn find(document: &'a Document, position: Position) -> Result<Self, String> {
        let (program, index) = document
            .meaning()
            .filter(|_| document.is_correct())
            .ok_or("Corrige los errores del documento antes de realizar el renombrado.")?;
        let mention = mention_at(index, position)
            // `este` es siempre `este`.
            .filter(|mention| !index.symbol(mention.symbol).is_receiver)
            .ok_or("No hay un símbolo que pueda renombrarse en esta posición.")?;
        let symbol = index.symbol(mention.symbol);
        let definition = symbol.definition().ok_or_else(|| {
            format!(
                "El símbolo predefinido «{}» no puede renombrarse.",
                symbol.name
            )
        })?;

        if definition.file != FileId::MAIN {
            return Err(explain_foreign(
                &symbol.name,
                &program.name(definition.file),
            ));
        }
        Ok(Self {
            program,
            index,
            symbol: mention.symbol,
            place: mention.place,
        })
    }

    fn name(&self) -> &str {
        &self.index.symbol(self.symbol).name
    }

    fn check_collisions(&self, new_name: &str) -> Result<(), String> {
        let own = self.index.symbol(self.symbol).scope;
        let scopes: HashSet<ScopeId> = self
            .index
            .mentions()
            .iter()
            .filter(|mention| mention.symbol == self.symbol && mention.place.file == FileId::MAIN)
            .map(|mention| mention.scope)
            .chain([own])
            .collect();
        let is_taken = scopes.iter().any(|&scope| {
            self.index
                .resolve(scope, new_name)
                .is_some_and(|other| other != self.symbol && self.is_available(other))
        });

        // Tampoco puede existir en un bloque interno de la misma función: su asignación reasignaría la variable renombrada en
        // lugar de declarar otra. Y otra función que usa el símbolo y asigna el nuevo nombre en cualquiera de sus bloques lo
        // hace local en toda ella: dejaría de leer el de fuera.
        let own_region = self.index.owner(own);
        let mut blocks = self.blocks_inside(own);

        for region in scopes
            .iter()
            .map(|&scope| self.index.owner(scope))
            .collect::<HashSet<_>>()
        {
            if region != own_region {
                blocks.extend(self.blocks_inside(region));
            }
        }

        let is_hidden = blocks.into_iter().any(|scope| {
            self.index
                .scope(scope)
                .own(new_name)
                .is_some_and(|other| other != self.symbol)
        });

        if is_taken || is_hidden {
            Err(explain_collision(new_name))
        } else {
            Ok(())
        }
    }

    /// El nombre de una función de biblioteca está libre en un archivo que no ve esa biblioteca.
    fn is_available(&self, symbol: SymbolId) -> bool {
        self.index
            .symbol(symbol)
            .library
            .is_none_or(|library| self.program.uses(FileId::MAIN, library))
    }

    fn blocks_inside(&self, scope: ScopeId) -> Vec<ScopeId> {
        let mut blocks = Vec::new();
        let mut pending = vec![scope];

        while let Some(current) = pending.pop() {
            for inside in self.index.inside(current) {
                if self.index.scope(inside).kind == ScopeKind::Block {
                    blocks.push(inside);
                    pending.push(inside);
                }
            }
        }
        blocks
    }
}

// ---- Los campos y los métodos

/// Un campo o un método. No son símbolos del compilador, porque varias estructuras pueden tener uno que se llame igual: hay
/// que saber a cuál se refiere cada uso. Si no se sabe, no se cambia nada.
struct Member {
    id: NameId,
    word: Token,
}

/// El que hay en una posición.
fn find_member(document: &Document, position: Position) -> Result<Option<Member>, String> {
    let reading = document.reading();
    let Some(word) = reading
        .word_at(position)
        .filter(|_| document.is_correct() && document.meaning().is_some())
        .filter(|word| word.kind == TokenKind::Identifier && reading.is_member_name(word))
    else {
        return Ok(None);
    };
    let (members, is_certain) = read_use(reading, &word);
    let Some(&id) = members.first() else {
        return Ok(None);
    };

    if members.len() > 1 || !is_certain {
        return Err(explain_ambiguous(reading, &word, &members));
    }

    let member = reading.name(id);

    if let Some(file) = &member.file {
        return Err(explain_foreign(&member.text, file));
    }
    Ok(Some(Member { id, word }))
}

fn rename_member(reading: &Reading, member: &Member, new_name: &str) -> Result<Renaming, String> {
    let name = reading.name(member.id);

    check_name(new_name, true)?;
    if new_name == name.text {
        return Ok(Renaming {
            places: Vec::new(),
            notice: None,
        });
    }

    let structure = name.structure.map(|structure| reading.name(structure));
    let is_taken = structure.is_some_and(|structure| {
        structure
            .fields
            .iter()
            .chain(&structure.methods)
            .any(|&other| reading.name(other).text == new_name)
    });

    if is_taken {
        return Err(explain_collision(new_name));
    }

    let mut places = Vec::new();

    for token in reading.tokens() {
        if token.kind != TokenKind::Identifier
            || reading.text(token) != name.text
            || !reading.is_member_name(token)
        {
            continue;
        }

        let (members, is_certain) = read_use(reading, token);

        if !members.contains(&member.id) {
            continue;
        }
        if members.len() > 1 || !is_certain {
            return Err(explain_ambiguous(reading, token, &members));
        }
        places.push(token.location);
    }

    Ok(Renaming {
        places,
        notice: Some(describe_other_files(&name.text, new_name)),
    })
}

/// De qué estructuras puede ser lo que se nombra en un sitio, y si no puede ser de otras.
fn read_use(reading: &Reading, token: &Token) -> (Vec<NameId>, bool) {
    if let Some(declared) = reading.declared_member(token) {
        return (vec![declared], true);
    }

    let all = reading.named_like(token, &reading.structures());

    // Con una sola estructura que lo tenga, no puede ser otro.
    if all.len() < 2 {
        return (all, true);
    }

    let Some(dot) = reading.dot_before(token) else {
        return (all, false);
    };
    let Members { likely, others } = reading.structures_before(&dot);
    let is_certain = others.is_empty();
    let structures: Vec<_> = likely.into_iter().chain(others).collect();

    (reading.named_like(token, &structures), is_certain)
}

fn explain_ambiguous(reading: &Reading, word: &Token, members: &[NameId]) -> String {
    let owners: Vec<_> = names_of(reading, members)
        .iter()
        .map(|member| format!("«{}»", member.owner))
        .collect();
    let (last, others) = owners.split_last().expect("hay al menos uno");

    format!(
        "No se puede renombrar «{}»: en la línea {} no se sabe si es de {} o de {last}.",
        reading.text(word),
        word.location.start_line,
        others.join(", ")
    )
}
