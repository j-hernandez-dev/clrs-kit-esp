//! Lo que un programa necesita para probarse.
//!
//! - `AfirmarError` es una función más del programa, porque llama a otra que puede fallar: ver [`assert_error`].
//! - Un archivo que se compila para ejecutar sus pruebas no llama a `Principal`, y al terminar da las funciones que hay que
//!   llamar. Cada función y cada vuelta de un ciclo miran si se agotó el tiempo.
//! - Si además se mide la cobertura, cada punto del código que se prueba cuenta las veces que se pasa por él.

use std::collections::{HashMap, HashSet};

use bytecode::{
    Constant, Instruction, Label, Operand, Place, Point, PointId, PointKind, Register, Test, TextId,
};
use catalogo::Library;
use catalogo::testing::{ASSERT_ERROR, cases_of, is_cases, is_test, is_test_file};

use super::builder::place_of;
use super::expressions::Row;
use super::{Generated, Generator};
use crate::ast::{Function, StatementKind};
use crate::location::{FileId, Location, size};
use crate::program::Program;
use crate::semantics::symbols::SymbolId;

/// Para qué se compila un programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Mode {
    /// Para ejecutarlo.
    Run,
    /// Para ejecutar sus pruebas.
    Test { measures_coverage: bool },
}

/// El código cuya cobertura se mide.
pub(super) struct Coverage {
    /// Los archivos que incluye, que es lo que se prueba. Nada, si no incluye ninguno.
    included: HashSet<FileId>,
    /// Las pruebas y las funciones que dan sus casos. Si lo que se prueba está en el mismo archivo, no se miden.
    tests: Vec<Location>,
    points: HashMap<(PointKind, Place, Option<TextId>), PointId>,
}

impl Coverage {
    pub fn new(program: &Program) -> Self {
        Self {
            included: (0..)
                .map(FileId)
                .zip(program.paths())
                .filter(|&(id, path)| id != FileId::MAIN && !is_test_file(path))
                .map(|(id, _)| id)
                .collect(),
            tests: functions_of(program)
                .filter(|(function, _)| {
                    is_test(&function.name.text) || is_cases(&function.name.text)
                })
                .map(|(_, place)| place)
                .collect(),
            points: HashMap::new(),
        }
    }

    fn measures(&self, place: Location) -> bool {
        if !self.included.is_empty() {
            return self.included.contains(&place.file);
        }

        let start = (place.start_line, place.start_column);

        place.file == FileId::MAIN
            && !self.tests.iter().any(|test| {
                start >= (test.start_line, test.start_column)
                    && start <= (test.end_line, test.end_column)
            })
    }
}

/// Las funciones del archivo principal y lo que abarca cada una, sin los métodos.
fn functions_of(program: &Program) -> impl Iterator<Item = (&Function, Location)> {
    program
        .main()
        .statements
        .iter()
        .filter_map(|statement| match &statement.kind {
            StatementKind::Function(function) if function.structure.is_none() => {
                Some((&**function, statement.location))
            }
            _ => None,
        })
}

/// `AfirmarError(funcion, argumentos)`: da el mensaje del error, o falla si no hay ninguno.
pub(super) fn assert_error(name: TextId) -> bytecode::Function {
    let [callee, arguments, result] = [0, 1, 2].map(Register);

    bytecode::Function {
        name,
        parameters: 2,
        code: vec![
            Instruction::CallGuarded {
                target: result,
                callee: Operand::register(callee),
                arguments: Operand::register(arguments),
                to: Label(2),
            },
            Instruction::RejectSuccess {
                callee: Operand::register(callee),
                result: Operand::register(result),
            },
            Instruction::Return {
                value: Operand::register(result),
            },
        ],
        ..bytecode::Function::default()
    }
}

impl<'a> Generator<'a> {
    /// Si se compila para ejecutar sus pruebas.
    pub(super) const fn is_test(&self) -> bool {
        self.program.is_test
    }

    /// Hace una sola instrucción desde otro lugar del programa. El error de una afirmación es de su llamada, que puede ser
    /// una parte de la instrucción.
    pub(super) fn emit_at(&mut self, place: Location, instruction: Instruction) {
        let previous = self.builder().place.replace(place_of(place));

        self.emit(instruction);
        self.builder().place = previous;
    }

    /// Llama a `AfirmarError`.
    pub(super) fn call_assert_error(&mut self, place: Location, target: Register, row: Row) {
        let function = self.assert_error.expect("el programa la usa");

        self.emit_at(
            place,
            Instruction::Call {
                target,
                function,
                first: row.first,
            },
        );
    }

    /// Si un símbolo es `AfirmarError`, que escribe el compilador.
    pub(super) fn is_assert_error(&self, id: SymbolId) -> bool {
        let symbol = self.names.symbol(id);

        symbol.library == Some(Library::Testing) && symbol.name == ASSERT_ERROR
    }

    /// Mira si se agotó el tiempo de la prueba.
    pub(super) fn check_stop(&mut self) {
        if self.is_test() {
            self.emit(Instruction::CheckStop {});
        }
    }

    // ---- Cobertura

    /// El punto que mide algo que está en un lugar, si se mide.
    pub(super) fn point(
        &mut self,
        kind: PointKind,
        place: Location,
        name: Option<&str>,
    ) -> Option<PointId> {
        if !self.coverage.as_ref()?.measures(place) {
            return None;
        }

        let name = name.map(|name| self.text(name));
        let place = place_of(place);
        let next = PointId(size(self.program.points.len()));
        let points = &mut self.coverage.as_mut()?.points;

        Some(*points.entry((kind, place, name)).or_insert_with(|| {
            self.program.points.push(Point { kind, name, place });
            next
        }))
    }

    /// Cuenta que se pasa por una instrucción o por una función.
    pub(super) fn count(&mut self, kind: PointKind, place: Location, name: Option<&str>) {
        if let Some(point) = self.point(kind, place, name) {
            self.emit(Instruction::CountPoint { point });
        }
    }

    // ---- Pruebas

    /// Termina el programa principal con las funciones que hay que llamar: de cada prueba, la suya y la que da sus casos.
    pub(super) fn return_tests(&mut self) -> Generated<()> {
        let tests: Vec<_> = functions_of(self.names.program)
            .map(|(function, _)| function)
            .filter(|function| is_test(&function.name.text))
            .collect();
        let null = self.constant_operand(Constant::Null);
        let array = self.temporary();
        let level = self.level();

        // Los registros que siguen a las variables están libres. Ellas no: las usan las pruebas.
        self.emit(Instruction::NewArray {
            target: array,
            first: array,
            count: bytecode::Count(0),
        });
        for function in tests {
            let name = self.text(&function.name.text);
            let has_cases = !function.parameters.is_empty();
            let cases = has_cases.then(|| cases_of(&function.name.text));
            let source = cases
                .as_deref()
                .and_then(|cases| self.function_named(cases));
            let first = self.next_register();

            for place in [Some(function.name.location), source] {
                let target = self.temporary();
                let source = match place {
                    Some(place) => self.name(place, Some(target))?,
                    None => null,
                };

                self.copy(target, source);
            }
            self.emit(Instruction::Extend {
                array,
                first,
                count: bytecode::Count(2),
            });
            self.release(level);

            let cases = cases.map(|cases| self.text(&cases));

            self.program.tests.push(Test {
                name,
                parameters: size(function.parameters.len()),
                cases,
                place: place_of(function.name.location),
            });
        }
        self.emit(Instruction::Return {
            value: Operand::register(array),
        });
        Ok(())
    }

    /// Dónde está el nombre de una función del nivel principal, de cualquier archivo.
    fn function_named(&self, name: &str) -> Option<Location> {
        self.names
            .program
            .statements()
            .filter_map(|statement| match &statement.kind {
                StatementKind::Function(function) if function.structure.is_none() => {
                    Some(&function.name)
                }
                _ => None,
            })
            .filter(|found| found.text == name)
            .last()
            .map(|found| found.location)
    }
}
