//! Un documento leído por sus símbolos: qué nombres declara, desde dónde se ven y qué llamadas contiene. Responde igual con
//! errores que sin ellos, así que es lo que se usa mientras se escribe.
//!
//! Sigue las reglas de ámbito del compilador, y la sangría decide dónde termina cada bloque.

mod pointed;
pub mod statements;

use std::borrow::Cow;
use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use catalogo::RECEIVER;
use clrsc::{Token, TokenKind as Kind, is_empty_function};

use crate::text::{Position, as_u32, indentation, start_of, touches};
use pointed::PointedStructures;
use statements::{
    Call, WrittenParameter, is_assignment, is_field, is_method_header, read_calls, read_parameters,
    split_statements,
};

/// Las columnas de una tabulación, como en el compilador.
const TAB: u32 = 4;

/// Lo que puede nombrar un nombre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NameKind {
    /// Una función.
    Function,
    /// Una variable.
    Variable,
    /// Un parámetro.
    Parameter,
    /// Una estructura.
    Structure,
    /// Un campo de una estructura.
    Field,
    /// Un método de una estructura.
    Method,
}

/// Uno de los nombres de una lectura.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct NameId(usize);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct ScopeId(usize);

/// Un nombre que declara el programa.
#[derive(Debug, Clone)]
pub struct Name {
    /// Cómo se llama.
    pub text: String,
    /// Qué es.
    pub kind: NameKind,
    /// Dónde se declara.
    pub token: Token,
    /// Los parámetros de una función o de un método, con sus corchetes.
    pub parameters: Vec<String>,
    /// Un parámetro con sus corchetes.
    pub label: Option<String>,
    /// La función de un parámetro o, de un campo o un método, su estructura.
    pub owner: String,
    /// La estructura de un campo, un método o `este`, si se conoce.
    pub structure: Option<NameId>,
    /// Los parámetros de una función o un método, como nombres. En un método, también `este`.
    pub parameter_names: Vec<NameId>,
    /// Si es `este`, que no se escribe entre los parámetros.
    pub is_receiver: bool,
    /// Los campos de una estructura.
    pub fields: Vec<NameId>,
    /// Los métodos de una estructura.
    pub methods: Vec<NameId>,
    /// El tipo de un campo.
    pub value_type: String,
    /// El archivo incluido que lo declara, como se nombra desde el documento.
    pub file: Option<Rc<str>>,
    /// Qué archivo es: cero es el propio.
    source: usize,
    /// La instrucción que lo declara.
    statement: usize,
}

/// Lo que identifica un nombre entre todos los archivos: el suyo y su lugar en él.
type Origin = (usize, usize);

impl Name {
    /// Cómo se llama. Un método, con su estructura delante.
    fn full_text(&self) -> String {
        if self.kind == NameKind::Method {
            format!("{}.{}", self.owner, self.text)
        } else {
            self.text.clone()
        }
    }

    fn new(text: &str, kind: NameKind, token: Token, statement: usize) -> Self {
        Self {
            text: text.to_owned(),
            kind,
            token,
            parameters: Vec::new(),
            label: None,
            owner: String::new(),
            structure: None,
            parameter_names: Vec::new(),
            is_receiver: false,
            fields: Vec::new(),
            methods: Vec::new(),
            value_type: String::new(),
            file: None,
            source: 0,
            statement,
        }
    }
}

/// Un bloque.
#[derive(Debug)]
struct Scope {
    parent: Option<ScopeId>,
    indent: u32,
    /// La función o el programa al que pertenece.
    region: ScopeId,
    /// En el orden en que se declaran.
    names: Vec<NameId>,
    by_text: HashMap<String, NameId>,
    /// Lo que asigna una función en cualquiera de sus bloques.
    assigned: HashSet<String>,
    /// La estructura de la que este bloque tiene los campos.
    structure: Option<NameId>,
    /// La función de la que es el cuerpo.
    owner: Option<NameId>,
}

/// Una instrucción o un encabezado.
#[derive(Debug)]
struct Statement {
    /// Sus símbolos.
    tokens: Range<usize>,
    /// Las columnas de sangría de su línea.
    indent: u32,
    scope: ScopeId,
    /// El bloque que abre.
    body: Option<ScopeId>,
    /// El símbolo al que da un valor y su nombre.
    target: Option<(usize, NameId)>,
    /// El campo que declara.
    field: Option<NameId>,
    /// La función, el método o la estructura que declara.
    declares: Option<NameId>,
}

/// Un archivo incluido, ya leído.
#[derive(Debug, Clone)]
pub struct IncludedReading {
    /// Cómo se nombra desde el documento.
    pub name: Rc<str>,
    /// Su lectura.
    pub reading: Rc<Reading>,
}

/// Los campos y los métodos que puede haber detrás de un punto.
#[derive(Debug, Default)]
pub struct Members {
    /// Los de las estructuras a las que apunta lo que hay delante.
    pub likely: Vec<NameId>,
    /// Los demás, si no se sabe con seguridad.
    pub others: Vec<NameId>,
}

/// Un nombre que se puede usar en una posición.
#[derive(Debug)]
pub struct Visible<'a> {
    /// Cuál.
    pub name: Cow<'a, Name>,
    /// Si es de la función actual.
    pub is_local: bool,
}

/// Un documento leído.
#[derive(Debug)]
pub struct Reading {
    source: String,
    /// Dónde empieza y termina cada línea, sin su salto.
    lines: Vec<Range<usize>>,
    tokens: Vec<Token>,
    comments: Vec<Token>,
    statements: Vec<Statement>,
    names: Vec<Name>,
    scopes: Vec<Scope>,
    files: Vec<IncludedReading>,
    pointed: OnceCell<PointedStructures>,
}

const INCLUDED: ScopeId = ScopeId(0);
const PROGRAM: ScopeId = ScopeId(1);

impl Reading {
    /// Lee un texto. `files` son los archivos que incluye, en el orden en que se ejecutan: si dos repiten un nombre, vale el
    /// primero.
    pub fn new(source: &str, files: Vec<IncludedReading>) -> Self {
        let (tokens, comments) = clrsc::scan(source);
        let mut reading = Self {
            source: source.to_owned(),
            lines: split_lines(source),
            tokens,
            comments,
            statements: Vec::new(),
            names: Vec::new(),
            scopes: Vec::new(),
            files,
            pointed: OnceCell::new(),
        };

        reading.open_scope(None, 0, None);
        reading.open_scope(Some(INCLUDED), 0, None);
        reading.adopt_included();
        reading.read_names();
        reading
    }

    /// El texto de un símbolo.
    pub fn text(&self, token: &Token) -> &str {
        token.text(&self.source)
    }

    /// Todos los símbolos.
    pub fn tokens(&self) -> &[Token] {
        &self.tokens
    }

    /// Los símbolos de cada instrucción y su sangría.
    pub fn statements(&self) -> impl Iterator<Item = (&[Token], u32)> {
        self.statements
            .iter()
            .map(|statement| (&self.tokens[statement.tokens.clone()], statement.indent))
    }

    /// En qué función está el código de cada línea. Sólo las líneas en las que cambia: vale hasta la siguiente.
    pub fn functions_by_line(&self) -> Vec<(u32, Option<String>)> {
        let mut lines: Vec<(u32, Option<String>)> = Vec::new();

        for statement in &self.statements {
            let line = self.tokens[statement.tokens.start].location.start_line;
            let declared = statement.declares.map(|id| self.name(id));
            let function = match declared {
                // Los campos de una estructura no son de ninguna función.
                Some(name) if name.kind == NameKind::Structure => None,
                Some(name) => Some(name),
                None => {
                    let region = self.scope(statement.scope).region;

                    self.scope(region).owner.map(|id| self.name(id))
                }
            }
            .map(Name::full_text);

            lines.pop_if(|(known, _)| *known == line);
            if lines.last().is_none_or(|(_, known)| *known != function) {
                lines.push((line, function));
            }
        }
        lines
    }

    /// Un nombre.
    pub fn name(&self, id: NameId) -> &Name {
        &self.names[id.0]
    }

    /// Todas las llamadas, en orden.
    pub fn calls(&self) -> impl Iterator<Item = Call> {
        self.statements
            .iter()
            .filter(|statement| statement.declares.is_none())
            .flat_map(|statement| read_calls(&self.tokens[statement.tokens.clone()]).all)
    }

    /// La llamada que se está escribiendo en una posición.
    pub fn call_at(&self, position: Position) -> Option<Call> {
        let statement = &self.statements[self.statement_before(position)?];
        let tokens = &self.tokens[statement.tokens.clone()];
        let written = tokens.partition_point(|token| starts_before(token, position));
        let mut calls = read_calls(&tokens[..written]);

        Some(calls.all.swap_remove(*calls.open.last()?))
    }

    /// La palabra de una posición, también si el cursor está justo después.
    pub fn word_at(&self, position: Position) -> Option<Token> {
        let next = self
            .tokens
            .partition_point(|token| start_of(token.location) <= position);

        [next.checked_sub(1), next.checked_sub(2)]
            .into_iter()
            .flatten()
            .map(|index| self.tokens[index])
            .find(|token| {
                self.text(token)
                    .starts_with(|first: char| first.is_ascii_alphabetic() || first == '_')
                    && token.location.start_line == position.line
                    && touches(token.location, position)
            })
    }

    /// Si después de una palabra vienen los paréntesis de su llamada.
    pub fn has_arguments(&self, word: &Token) -> bool {
        self.tokens
            .get(self.index_of(word) + 1)
            .is_some_and(|next| {
                next.kind == Kind::LParen && next.location.start_line == word.location.start_line
            })
    }

    /// Si una palabra es el nombre en una línea que sólo es `Nombre(a, b)`, o `Estructura.Nombre(a, b)`: una llamada o el
    /// encabezado de una función.
    pub fn is_header(&self, word: &Token) -> bool {
        let tokens = self.tokens_with(word);

        name_token(tokens).start == word.start
            && read_parameters(tokens).is_some_and(|parameters| {
                read_calls(tokens)
                    .all
                    .first()
                    .is_some_and(|call| call.arguments.len() == parameters.len())
            })
    }

    /// Si una posición está dentro de un comentario o de una cadena: ahí no hay código.
    pub fn is_text(&self, position: Position) -> bool {
        let before = |tokens: &[Token]| {
            tokens
                .partition_point(|token| starts_before(token, position))
                .checked_sub(1)
                .map(|index| tokens[index])
        };
        let token = before(&self.tokens);
        let comment = before(&self.comments);
        // Un comentario sin cerrar llega hasta el final del documento.
        let covers = |item: &Token| {
            item.kind == Kind::UnclosedComment
                || (item.location.end_line, item.location.end_column)
                    >= (position.line, position.column)
        };

        if comment.as_ref().is_some_and(covers)
            || token.is_some_and(|token| {
                matches!(token.kind, Kind::Text | Kind::UnclosedText) && covers(&token)
            })
            || token.is_some_and(|token| {
                token.kind == Kind::UnclosedText && token.location.start_line == position.line
            })
        {
            return true;
        }

        // Entre dos símbolos, `//` sólo puede empezar un comentario.
        let Some(line) = self.lines.get(position.line as usize - 1) else {
            return false;
        };
        let from = [token, comment]
            .into_iter()
            .flatten()
            .filter(|item| item.location.end_line == position.line)
            .map(|item| item.end)
            .fold(line.start, usize::max);
        let mut end = line.start;
        let mut column = 1;

        for character in self.source[line.clone()].chars() {
            if column >= position.column {
                break;
            }
            column += as_u32(character.len_utf16());
            end += character.len_utf8();
        }
        from < end && self.source[from..end].contains("//")
    }

    /// Si un símbolo es el nombre de un campo o de un método: lo que sigue a un punto o empieza una línea de una estructura.
    pub fn is_member_name(&self, token: &Token) -> bool {
        self.dot_before(token).is_some()
            || self
                .statement_with(token)
                .field
                .is_some_and(|field| self.name(field).token.start == token.start)
    }

    /// El punto que va delante de un símbolo en su instrucción.
    pub fn dot_before(&self, token: &Token) -> Option<Token> {
        self.token_before(token).filter(|dot| {
            dot.kind == Kind::Dot
                && self.statement_with(dot).tokens == self.statement_with(token).tokens
        })
    }

    /// Los campos y los métodos que se pueden escribir en una posición, o nada si no va detrás de un punto. Detrás del de un
    /// número van sus decimales: ninguno.
    pub fn members_at(&self, position: Position) -> Option<Members> {
        let dot = match self.word_at(position) {
            Some(word) => self.token_before(&word),
            None => self
                .tokens
                .partition_point(|token| starts_before(token, position))
                .checked_sub(1)
                .map(|index| self.tokens[index]),
        }
        .filter(|dot| dot.kind == Kind::Dot && dot.location.start_line == position.line)?;
        let owner = self.token_before(&dot);

        if owner.is_some_and(|owner| owner.kind == Kind::Number) {
            return Some(Members::default());
        }

        let name = owner
            .filter(|owner| owner.kind == Kind::Identifier && !self.is_member_name(owner))
            .and_then(|owner| self.find(&owner))
            .map(|name| self.name(name));

        // Detrás de su nombre no hay ninguna estructura con la que llamar a un método.
        if let Some(name) = name
            && name.kind == NameKind::Structure
        {
            return Some(Members {
                likely: name.fields.clone(),
                others: Vec::new(),
            });
        }

        let Members { likely, others } = self.structures_before(&dot);
        let list = |structures: Vec<NameId>| {
            structures
                .into_iter()
                .flat_map(|structure| {
                    let Name {
                        fields, methods, ..
                    } = self.name(structure);

                    fields.iter().chain(methods).copied()
                })
                .collect()
        };

        Some(Members {
            likely: list(likely),
            others: list(others),
        })
    }

    /// Las estructuras a las que puede apuntar lo que hay delante de un punto. Si no se sabe nada, son todas.
    pub fn structures_before(&self, dot: &Token) -> Members {
        let known = self
            .pointed
            .get_or_init(|| PointedStructures::new(self))
            .before(self, dot);
        let all = self.structures();
        let (likely, others): (Vec<_>, Vec<_>) = all
            .iter()
            .copied()
            .partition(|&id| known.structures.contains(&self.origin(self.name(id))));

        if likely.is_empty() {
            Members {
                likely: all,
                others: Vec::new(),
            }
        } else {
            Members {
                likely,
                others: if known.is_complete {
                    Vec::new()
                } else {
                    others
                },
            }
        }
    }

    /// Si lo que se escribe en una posición es el tipo de un campo.
    pub fn expects_field_type(&self, position: Position) -> bool {
        self.statement_before(position).is_some_and(|index| {
            let tokens = &self.tokens[self.statements[index].tokens.clone()];

            is_field(tokens)
                && tokens[1].location.start_line == position.line
                && starts_before(&tokens[1], position)
        })
    }

    /// Las estructuras que se pueden usar.
    pub fn structures(&self) -> Vec<NameId> {
        [PROGRAM, INCLUDED]
            .into_iter()
            .flat_map(|scope| &self.scope(scope).names)
            .copied()
            .filter(|&id| self.name(id).kind == NameKind::Structure)
            .collect()
    }

    /// A qué campos, o a qué métodos si se le llama, se refiere un símbolo: puede haber uno en cada estructura.
    pub fn members_for(&self, token: &Token) -> Vec<NameId> {
        if let Some(declared) = self.statement_with(token).declares
            && self.name(declared).kind == NameKind::Method
            && self.name(declared).token.start == token.start
        {
            return vec![declared];
        }

        let Members { likely, others } = match self.dot_before(token) {
            Some(dot) => self.structures_before(&dot),
            None => Members {
                likely: self.structures(),
                others: Vec::new(),
            },
        };
        let mut found = self.named_like(token, &likely);

        // Si no es de ninguna de ésas, al menos se explica el que hay con ese nombre.
        if others.is_empty() {
            if found.is_empty() {
                found = self.named_like(token, &self.structures());
            }
        } else {
            found.extend(self.named_like(token, &others));
        }
        found
    }

    /// Los campos, o los métodos si se le llama, que se llaman como un símbolo.
    pub fn named_like(&self, token: &Token, structures: &[NameId]) -> Vec<NameId> {
        let is_call = self.has_arguments(token);
        let text = self.text(token);

        structures
            .iter()
            .flat_map(|&structure| {
                let structure = self.name(structure);

                if is_call {
                    &structure.methods
                } else {
                    &structure.fields
                }
            })
            .copied()
            .filter(|&member| self.name(member).text == text)
            .collect()
    }

    /// El campo o el método que un símbolo declara.
    pub fn declared_member(&self, token: &Token) -> Option<NameId> {
        let statement = self.statement_with(token);

        [statement.field, statement.declares]
            .into_iter()
            .flatten()
            .find(|&id| {
                let name = self.name(id);

                matches!(name.kind, NameKind::Field | NameKind::Method)
                    && name.token.start == token.start
            })
    }

    /// Si un símbolo es el nombre al que su instrucción da un valor.
    pub fn is_assigned(&self, token: &Token) -> bool {
        self.statement_with(token)
            .target
            .is_some_and(|(target, _)| self.tokens[target].start == token.start)
    }

    /// Si un símbolo es donde se declara un nombre.
    pub fn is_declaration(&self, name: NameId, token: &Token) -> bool {
        let name = self.name(name);

        name.source == 0 && name.token.start == token.start
    }

    /// A qué nombre del programa se refiere un símbolo. Un campo puede ser de varias estructuras, y un método también: ver
    /// `members_for`.
    pub fn find(&self, token: &Token) -> Option<NameId> {
        let statement = self.statement_with(token);

        if self.is_member_name(token) {
            return statement
                .field
                .filter(|&field| self.name(field).token.start == token.start)
                .or_else(|| self.members_for(token).first().copied());
        }
        if let Some((target, name)) = statement.target
            && self.tokens[target].start == token.start
        {
            return Some(name);
        }

        let text = self.text(token);

        if let Some(declared) = statement.declares {
            let is_first = self.tokens[statement.tokens.start].start == token.start;

            return if !is_first {
                self.own(statement.body?, text)
            } else if self.name(declared).kind == NameKind::Method {
                self.structures()
                    .into_iter()
                    .find(|&structure| self.name(structure).text == text)
            } else {
                Some(declared)
            };
        }
        self.look_up(
            text,
            self.scope_within(statement),
            self.index_of_statement(token),
        )
    }

    /// Los nombres que se pueden usar en una posición, del ámbito más cercano al más lejano.
    pub fn visible_at(&self, position: Position) -> Vec<Visible<'_>> {
        let (scope, index, parameters) = self.place_at(position);
        let mut seen = HashSet::new();
        let mut visible = Vec::new();
        // Con el cuerpo de una función que todavía no tiene instrucciones, el ámbito es de la que la contiene.
        let region = parameters.is_none().then_some(self.scope(scope).region);

        for name in parameters.into_iter().flatten() {
            if seen.insert(name.text.clone()) {
                visible.push(Visible {
                    name: Cow::Owned(name),
                    is_local: true,
                });
            }
        }

        let mut next = Some(scope);

        while let Some(current) = next {
            let is_own = region == Some(self.scope(current).region);

            for &id in &self.scope(current).names {
                let name = self.name(id);
                let exists = if is_own {
                    name.kind != NameKind::Variable || name.statement < index
                } else {
                    // La función asigna ese nombre: el de fuera no se puede leer en ella.
                    region.is_none_or(|region| {
                        region == PROGRAM || !self.scope(region).assigned.contains(&name.text)
                    })
                };

                if exists && seen.insert(name.text.clone()) {
                    visible.push(Visible {
                        name: Cow::Borrowed(name),
                        is_local: is_own && region != Some(PROGRAM),
                    });
                }
            }
            next = self.scope(current).parent;
        }
        visible
    }

    // ---- Lo que se construye al leer

    fn scope(&self, id: ScopeId) -> &Scope {
        &self.scopes[id.0]
    }

    fn own(&self, scope: ScopeId, text: &str) -> Option<NameId> {
        self.scope(scope).by_text.get(text).copied()
    }

    fn open_scope(
        &mut self,
        parent: Option<ScopeId>,
        indent: u32,
        region: Option<ScopeId>,
    ) -> ScopeId {
        let id = ScopeId(self.scopes.len());

        self.scopes.push(Scope {
            parent,
            indent,
            region: region.unwrap_or(id),
            names: Vec::new(),
            by_text: HashMap::new(),
            assigned: HashSet::new(),
            structure: None,
            owner: None,
        });
        id
    }

    fn add(&mut self, name: Name) -> NameId {
        self.names.push(name);
        NameId(self.names.len() - 1)
    }

    /// Pone un nombre en un ámbito. De dos iguales queda el último, en el lugar del primero.
    fn put(&mut self, scope: ScopeId, id: NameId) {
        let text = self.name(id).text.clone();
        let Scope { names, by_text, .. } = &mut self.scopes[scope.0];

        if let Some(previous) = by_text.insert(text, id) {
            for known in names.iter_mut().filter(|known| **known == previous) {
                *known = id;
            }
        } else {
            names.push(id);
        }
    }

    /// Los nombres globales de los archivos incluidos.
    fn adopt_included(&mut self) {
        for index in 0..self.files.len() {
            let IncludedReading { name, reading } = self.files[index].clone();

            for &global in &reading.scope(PROGRAM).names {
                if self.own(INCLUDED, &reading.name(global).text).is_none() {
                    let id = self.adopt(&reading, global, index + 1, &name, None);

                    self.put(INCLUDED, id);
                }
            }
        }
    }

    /// Copia un nombre de otro archivo. Los campos y los métodos de una estructura son de la copia.
    fn adopt(
        &mut self,
        other: &Self,
        id: NameId,
        source: usize,
        file: &Rc<str>,
        structure: Option<NameId>,
    ) -> NameId {
        let original = other.name(id);
        let adopted = self.add(Name {
            source,
            structure,
            file: Some(Rc::clone(file)),
            parameter_names: Vec::new(),
            fields: Vec::new(),
            methods: Vec::new(),
            ..original.clone()
        });
        let owner = if original.kind == NameKind::Structure {
            Some(adopted)
        } else {
            structure
        };
        let mut adopt_all = |ids: &[NameId]| {
            ids.iter()
                .map(|&id| self.adopt(other, id, source, file, owner))
                .collect::<Vec<_>>()
        };
        let parameter_names = adopt_all(&original.parameter_names);
        let fields = adopt_all(&original.fields);
        let methods = adopt_all(&original.methods);
        let copy = &mut self.names[adopted.0];

        copy.parameter_names = parameter_names;
        copy.fields = fields;
        copy.methods = methods;
        adopted
    }

    fn read_names(&mut self) {
        let source = self.source.clone();
        let lines: Vec<_> = source.split('\n').collect();
        let mut open = vec![(PROGRAM, 0)];

        for tokens in split_statements(&self.tokens) {
            let line = self.tokens[tokens.start].location.start_line;
            let indent = indentation(self.line(line), TAB);
            let levels = open.len();
            let index = self.statements.len();

            while open.len() > 1 && open.last().is_some_and(|&(_, level)| indent < level) {
                open.pop();
            }

            let (scope, level) = *open.last().expect("siempre queda el del programa");

            self.statements.push(Statement {
                tokens,
                indent,
                scope,
                body: None,
                target: None,
                field: None,
                declares: None,
            });
            if indent > level {
                // Una sangría que no abre la instrucción anterior es un error: sigue el mismo bloque.
                let inside = if open.len() == levels && index > 0 {
                    self.open_structure(index - 1, index)
                        .unwrap_or_else(|| self.open_body(index - 1, indent))
                } else {
                    scope
                };

                open.push((inside, indent));
                self.statements[index].scope = inside;
            }
            self.read_statement(index, &lines);
        }
        self.place_methods();
    }

    /// Un método puede ir antes que su estructura. De dos con el mismo nombre vale el primero.
    fn place_methods(&mut self) {
        let methods: Vec<_> = self
            .statements
            .iter()
            .filter_map(|statement| statement.declares)
            .filter(|&id| self.name(id).kind == NameKind::Method)
            .collect();

        for method in methods {
            let Some(structure) = self
                .own(PROGRAM, &self.name(method).owner)
                .filter(|&id| self.name(id).kind == NameKind::Structure)
            else {
                continue;
            };

            self.names[method.0].structure = Some(structure);
            for parameter in self.names[method.0].parameter_names.clone() {
                self.names[parameter.0].structure = Some(structure);
            }
            if !self
                .name(structure)
                .methods
                .iter()
                .any(|&known| self.name(known).text == self.name(method).text)
            {
                self.names[structure.0].methods.push(method);
            }
        }
    }

    fn read_statement(&mut self, index: usize, lines: &[&str]) {
        let Statement {
            tokens: range,
            indent,
            scope,
            ..
        } = &self.statements[index];
        let (range, indent, scope) = (range.clone(), *indent, *scope);
        let tokens = self.tokens[range.clone()].to_vec();
        let first = tokens[0];

        if let Some(structure) = self.scope(scope).structure {
            // Mientras se escribe, una línea puede no ser todavía un campo.
            if is_field(&tokens) {
                let mut field = Name::new(self.text(&first), NameKind::Field, first, index);

                field.structure = Some(structure);
                field.owner.clone_from(&self.name(structure).text);
                field.value_type = tokens
                    .get(2)
                    .map_or_else(String::new, |token| self.text(token).to_owned());

                let field = self.add(field);

                self.statements[index].field = Some(field);
                self.names[structure.0].fields.push(field);
            }
        } else if first.kind == Kind::For {
            // La variable de control pertenece al ciclo, también en el encabezado.
            let body = self.open_scope(Some(scope), indent + 1, Some(self.scope(scope).region));

            self.statements[index].body = Some(body);
            if tokens
                .get(1)
                .is_some_and(|token| token.kind == Kind::Identifier)
            {
                let name = self.assign(&tokens[1], body, index);

                self.statements[index].target = Some((range.start + 1, name));
            }
        } else if is_assignment(&tokens) {
            let name = self.assign(&first, scope, index);

            self.statements[index].target = Some((range.start, name));
        } else if first.kind == Kind::Identifier
            && tokens.last().is_some_and(|last| last.kind == Kind::RParen)
            && is_empty_function(
                lines,
                first.location.start_line,
                tokens[tokens.len() - 1].location.end_line,
            )
        {
            self.open_body(index, indent + 1);
        }
    }

    /// El cuerpo de una estructura: un nombre solo en su línea y, debajo, un campo.
    fn open_structure(&mut self, header: usize, first_field: usize) -> Option<ScopeId> {
        let Statement { tokens, scope, .. } = &self.statements[header];
        let (scope, tokens) = (*scope, &self.tokens[tokens.clone()]);
        let token = tokens[0];

        if scope != PROGRAM
            || tokens.len() != 1
            || token.kind != Kind::Identifier
            || !is_field(&self.tokens[self.statements[first_field].tokens.clone()])
        {
            return None;
        }

        let text = self.text(&token).to_owned();
        let is_known = self.own(PROGRAM, &text).is_some();
        let structure = self.add(Name::new(&text, NameKind::Structure, token, header));

        // De dos con el mismo nombre vale la primera; la segunda es un error.
        if !is_known {
            self.put(PROGRAM, structure);
        }

        let indent = self.statements[first_field].indent;
        let body = self.open_scope(Some(scope), indent, Some(self.scope(scope).region));

        self.scopes[body.0].structure = Some(structure);
        self.statements[header].declares = Some(structure);
        self.statements[header].body = Some(body);
        Some(body)
    }

    /// El ámbito del bloque que sigue a un encabezado; sin encabezado, el mismo.
    fn open_body(&mut self, header: usize, indent: u32) -> ScopeId {
        let Statement {
            tokens,
            scope,
            body: known,
            ..
        } = &self.statements[header];
        let (scope, known) = (*scope, *known);
        let tokens = self.tokens[tokens.clone()].to_vec();
        let body = if let Some(parameters) = read_parameters(&tokens) {
            let function = self.declare_function(header, &tokens, &parameters);
            let body = self.open_scope(Some(scope), indent, None);
            let names: Vec<_> = self
                .parameters_of(&tokens, &parameters, header)
                .into_iter()
                .map(|name| self.add(name))
                .collect();

            for &name in &names {
                self.put(body, name);
            }
            self.names[function.0].parameter_names = self.scope(body).names.clone();
            self.scopes[body.0].owner = Some(function);
            self.statements[header].declares = Some(function);
            body
        } else if matches!(tokens[0].kind, Kind::Else | Kind::If | Kind::While) {
            self.open_scope(Some(scope), indent, Some(self.scope(scope).region))
        } else if let Some(known) = known {
            known
        } else {
            return scope;
        };

        self.scopes[body.0].indent = indent;
        self.statements[header].body = Some(body);
        body
    }

    fn declare_function(
        &mut self,
        header: usize,
        tokens: &[Token],
        parameters: &[WrittenParameter],
    ) -> NameId {
        let token = *name_token(tokens);
        let scope = self.statements[header].scope;
        let is_method = token.start != tokens[0].start;
        let mut declared = Name::new(
            self.text(&token),
            if is_method {
                NameKind::Method
            } else {
                NameKind::Function
            },
            token,
            header,
        );

        declared.parameters = parameters
            .iter()
            .map(|parameter| self.label_of(parameter))
            .collect();

        // Un método sólo se alcanza con un punto: no es un nombre del programa.
        if is_method {
            self.text(&tokens[0]).clone_into(&mut declared.owner);
            return self.add(declared);
        }

        match self.own(scope, &declared.text) {
            None => {
                let id = self.add(declared);

                self.put(scope, id);
                id
            }
            Some(known) if self.name(known).kind == NameKind::Function => self.add(declared),
            // Una variable con el nombre de una función del mismo bloque es la función.
            Some(known) => {
                self.names[known.0] = declared;
                known
            }
        }
    }

    fn label_of(&self, parameter: &WrittenParameter) -> String {
        self.text(&parameter.name).to_owned() + &"[]".repeat(parameter.dimensions)
    }

    /// Los nombres que hay en el cuerpo de una función por su encabezado.
    fn parameters_of(
        &self,
        tokens: &[Token],
        parameters: &[WrittenParameter],
        statement: usize,
    ) -> Vec<Name> {
        let owner = self.text(name_token(tokens));
        let describe = |token: Token, text: &str, label: String| {
            let mut name = Name::new(text, NameKind::Parameter, token, statement);

            owner.clone_into(&mut name.owner);
            name.label = Some(label);
            name
        };
        let mut names = Vec::new();

        if is_method_header(tokens) {
            let mut receiver = describe(tokens[0], RECEIVER, RECEIVER.to_owned());

            receiver.is_receiver = true;
            self.text(&tokens[0]).clone_into(&mut receiver.owner);
            names.push(receiver);
        }
        names.extend(parameters.iter().map(|parameter| {
            describe(
                parameter.name,
                self.text(&parameter.name),
                self.label_of(parameter),
            )
        }));
        names
    }

    /// Cambia la variable visible en la misma función o declara una nueva en el bloque.
    fn assign(&mut self, token: &Token, scope: ScopeId, statement: usize) -> NameId {
        let text = self.text(token).to_owned();
        let region = self.scope(scope).region;
        let outside = self.scope(region).parent;
        let mut next = Some(scope);

        while let Some(current) = next.filter(|_| next != outside) {
            if let Some(known) = self.own(current, &text)
                && self.name(known).kind != NameKind::Function
            {
                return known;
            }
            next = self.scope(current).parent;
        }

        let known = self.own(scope, &text).or_else(|| {
            (region == PROGRAM)
                .then(|| self.own(INCLUDED, &text))
                .flatten()
        });

        known.unwrap_or_else(|| {
            let id = self.add(Name::new(&text, NameKind::Variable, *token, statement));

            self.put(scope, id);
            self.scopes[region.0].assigned.insert(text);
            id
        })
    }

    // ---- Búsquedas

    /// Busca hacia fuera. Una variable que su función asigna más adelante es local, no la de fuera.
    fn look_up(&self, text: &str, scope: ScopeId, statement: usize) -> Option<NameId> {
        let region = self.scope(scope).region;
        let mut later = None;
        let mut next = Some(scope);

        while let Some(current) = next {
            if let Some(found) = self.own(current, text) {
                if self.scope(current).region != region {
                    return later.or(Some(found));
                }

                let name = self.name(found);

                if name.kind != NameKind::Variable || name.statement < statement {
                    return Some(found);
                }
                later = later.or(Some(found));
            }
            next = self.scope(current).parent;
        }
        later
    }

    /// El ámbito de una posición, la instrucción que se escribe en ella y, si está en el cuerpo todavía vacío de una
    /// función, los nombres que tendría ahí.
    fn place_at(&self, position: Position) -> (ScopeId, usize, Option<Vec<Name>>) {
        let Some(index) = self.statement_before(position) else {
            return (PROGRAM, 0, None);
        };
        let statement = &self.statements[index];

        if position.line <= self.tokens[statement.tokens.end - 1].location.end_line {
            return (self.scope_within(statement), index, None);
        }

        // Una línea en blanco pertenece al bloque que indica su sangría.
        let written: String = self
            .line(position.line)
            .chars()
            .take(position.column as usize - 1)
            .collect();
        let indent = indentation(&written, TAB);

        if indent > statement.indent {
            if let Some(body) = statement.body {
                if self.scope(body).indent <= indent {
                    return (self.scope_around(body, indent), index + 1, None);
                }
            } else {
                let tokens = &self.tokens[statement.tokens.clone()];

                if let Some(parameters) = read_parameters(tokens) {
                    return (
                        statement.scope,
                        index + 1,
                        Some(self.parameters_of(tokens, &parameters, index)),
                    );
                }
            }
        }
        (self.scope_around(statement.scope, indent), index + 1, None)
    }

    /// El ámbito más cercano que admite una sangría.
    fn scope_around(&self, scope: ScopeId, indent: u32) -> ScopeId {
        let mut current = scope;

        while self.scope(current).indent > indent {
            let Some(parent) = self.scope(current).parent else {
                break;
            };

            current = parent;
        }
        current
    }

    /// El ámbito en que se leen los nombres de una instrucción: en un `para`, el del ciclo.
    fn scope_within(&self, statement: &Statement) -> ScopeId {
        if self.tokens[statement.tokens.start].kind == Kind::For {
            statement.body.unwrap_or(statement.scope)
        } else {
            statement.scope
        }
    }

    fn line(&self, number: u32) -> &str {
        self.lines
            .get(number as usize - 1)
            .map_or("", |line| &self.source[line.clone()])
    }

    fn token_before(&self, token: &Token) -> Option<Token> {
        self.index_of(token)
            .checked_sub(1)
            .map(|index| self.tokens[index])
    }

    fn index_of(&self, token: &Token) -> usize {
        self.tokens
            .partition_point(|other| other.start < token.start)
    }

    fn index_of_statement(&self, token: &Token) -> usize {
        let index = self.index_of(token);

        self.statements
            .partition_point(|statement| statement.tokens.start <= index)
            - 1
    }

    fn statement_with(&self, token: &Token) -> &Statement {
        &self.statements[self.index_of_statement(token)]
    }

    /// Los símbolos de la instrucción a la que pertenece uno.
    pub fn tokens_with(&self, token: &Token) -> &[Token] {
        &self.tokens[self.statement_with(token).tokens.clone()]
    }

    fn statement_before(&self, position: Position) -> Option<usize> {
        self.statements
            .partition_point(|statement| {
                starts_before(&self.tokens[statement.tokens.start], position)
            })
            .checked_sub(1)
    }

    fn origin(&self, name: &Name) -> Origin {
        (name.source, name.token.start)
    }
}

/// El nombre que declara un encabezado: en `Persona.CumplirAnios()`, el del método.
fn name_token(tokens: &[Token]) -> &Token {
    &tokens[if is_method_header(tokens) { 2 } else { 0 }]
}

fn starts_before(token: &Token, position: Position) -> bool {
    start_of(token.location) < position
}

/// Las líneas que cuenta el compilador, sin su salto.
fn split_lines(source: &str) -> Vec<Range<usize>> {
    let mut start = 0;

    source
        .split('\n')
        .map(|line| {
            let range = start..start + line.len();

            start = range.end + 1;
            range
        })
        .collect()
}
