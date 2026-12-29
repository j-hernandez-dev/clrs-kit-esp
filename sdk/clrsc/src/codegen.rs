//! Genera el bytecode de un programa sin errores.
//!
//! Cada variable tiene un registro mientras dura su bloque, y los resultados intermedios van en los siguientes. Con
//! muchas variables, o una expresión muy anidada, los demás datos van a las casillas lejanas de la función.
//!
//! Las variables del nivel principal se quedan en los registros del programa, y las funciones las leen de ahí. Una
//! variable de una función que otra usa dentro de ella va en una caja, que las dos comparten: ver `captures`.

mod builder;
mod captures;
mod expressions;
mod statements;

use std::collections::{HashMap, HashSet};

use bytecode::{FunctionId, LibraryId, TextId};
use catalogo::Library;

use crate::ast::Function;
use crate::errors::{Code, Error};
use crate::location::{Location, size};
use crate::semantics::Meaning;
use crate::semantics::symbols::{Names, SymbolId};
use builder::Builder;
use captures::Captures;

/// Cuántos parámetros admite una función y cuántos índices seguidos, una posición.
const MAXIMUM_PARTS: usize = 100;

/// Por qué no se pudo generar el bytecode.
#[derive(Debug, Clone, PartialEq)]
pub enum Failure {
    /// El programa tiene errores.
    Errors(Vec<Error>),
    /// Usa algo que el SDK todavía no sabe ejecutar. Desaparece al terminar las bibliotecas.
    NotYet(&'static str),
}

type Generated<T> = Result<T, Box<Failure>>;

/// El bytecode de un programa que ya se analizó y no tiene errores.
pub(crate) fn generate(meaning: &Meaning<'_>) -> Result<bytecode::Program, Failure> {
    let names = &meaning.names;
    let mut generator = Generator {
        names,
        captures: Captures::find(meaning),
        functions: HashMap::new(),
        closures: HashSet::new(),
        program: bytecode::Program {
            files: names.program.runtime_names(),
            ..bytecode::Program::default()
        },
        texts: HashMap::new(),
        library: HashMap::new(),
        builders: Vec::new(),
    };

    if names.program.structures().next().is_some() {
        return Err(Failure::NotYet("las estructuras"));
    }

    // El principal es la primera, y las demás van en el orden en que se declaran.
    generator.program.functions =
        vec![bytecode::Function::default(); meaning.usages.functions.len() + 1];
    for (index, function) in meaning.usages.functions.iter().enumerate() {
        if let Some(symbol) = names.at(function.name.location) {
            let id = FunctionId(size(index + 1));

            generator.functions.insert(symbol, id);
            if generator.captures.is_closure(names.scope_of(function)) {
                generator.closures.insert(id);
            }
        }
    }

    generator.main().map_err(|failure| *failure)?;
    debug_assert!(
        generator.program.is_valid(),
        "el bytecode generado es válido"
    );
    Ok(generator.program)
}

struct Generator<'a> {
    names: &'a Names<'a>,
    captures: Captures,
    /// La función que declara cada símbolo.
    functions: HashMap<SymbolId, FunctionId>,
    /// Las que usan variables de otra, y hay que crear al ejecutar.
    closures: HashSet<FunctionId>,
    program: bytecode::Program,
    texts: HashMap<String, TextId>,
    /// Las funciones de biblioteca que ya usa.
    library: HashMap<SymbolId, LibraryId>,
    /// La función que se genera, precedida por las que la contienen.
    builders: Vec<Builder>,
}

impl<'a> Generator<'a> {
    fn main(&mut self) -> Generated<()> {
        let name = self.text("<programa>");

        self.builders.push(Builder::new(name, Names::PROGRAM));

        let statements: Vec<_> = self.names.program.statements().collect();

        self.block(&statements)?;
        self.finish(FunctionId(0));
        Ok(())
    }

    /// Genera una función declarada en la que está en curso.
    fn function(&mut self, id: FunctionId, function: &'a Function) -> Generated<()> {
        if function.structure.is_some() {
            return Err(Box::new(Failure::NotYet("los métodos")));
        }
        if function.parameters.len() > MAXIMUM_PARTS {
            return Err(too_large(
                function.name.location,
                &format!(
                    "«{}» tiene {} parámetros, y una función admite hasta {MAXIMUM_PARTS}.",
                    function.name.text,
                    function.parameters.len()
                ),
            ));
        }

        let name = self.text(&function.full_name());
        let mut builder = Builder::new(name, self.names.scope_of(function));

        builder.set_parameters(function.parameters.len());
        self.builders.push(builder);
        for (index, parameter) in function.parameters.iter().enumerate() {
            let symbol = self.symbol_at(parameter.name.location);

            self.declare_parameter(symbol, index);
        }

        let statements: Vec<_> = function.body.statements.iter().collect();

        self.block(&statements)?;
        self.finish(id);
        Ok(())
    }

    /// Termina la función en curso, que devuelve NULO si no hizo otra cosa.
    fn finish(&mut self, id: FunctionId) {
        if !self.builder().ends_with_return() {
            let null = self.constant_operand(bytecode::Constant::Null);

            self.emit(bytecode::Instruction::Return { value: null });
        }

        let builder = self.builders.pop().expect("hay una función en curso");

        self.program.functions[id.0 as usize] = builder.finish();
    }

    fn builder(&mut self) -> &mut Builder {
        self.builders.last_mut().expect("hay una función en curso")
    }

    /// Un texto del programa. Los que se repiten se guardan una vez.
    fn text(&mut self, text: &str) -> TextId {
        if let Some(&id) = self.texts.get(text) {
            return id;
        }

        let id = TextId(size(self.program.texts.len()));

        self.program.texts.push(text.to_owned());
        self.texts.insert(text.to_owned(), id);
        id
    }

    /// La función de biblioteca que nombra un símbolo, si es una.
    fn library_function(&mut self, id: SymbolId) -> Generated<Option<LibraryId>> {
        let symbol = self.names.symbol(id);

        match symbol.library {
            None => return Ok(None),
            Some(Library::Standard) => {}
            Some(Library::Memory) => return Err(Box::new(Failure::NotYet("la memoria"))),
            Some(Library::Testing) => return Err(Box::new(Failure::NotYet("las pruebas"))),
            Some(Library::Gui) => return Err(Box::new(Failure::NotYet("las ventanas"))),
        }
        if let Some(&known) = self.library.get(&id) {
            return Ok(Some(known));
        }

        let function = LibraryId(
            u16::try_from(self.program.library.len()).expect("las bibliotecas no son tan grandes"),
        );

        self.program.library.push(symbol.name.clone());
        self.library.insert(id, function);
        Ok(Some(function))
    }

    /// El símbolo del nombre que está en un lugar. Un programa sin errores los tiene todos.
    fn symbol_at(&self, place: Location) -> SymbolId {
        self.names.at(place).expect("el programa no tiene errores")
    }
}

fn too_large(place: Location, message: &str) -> Box<Failure> {
    Box::new(Failure::Errors(vec![Error::new(
        Code::TooLarge,
        message,
        place,
    )]))
}
