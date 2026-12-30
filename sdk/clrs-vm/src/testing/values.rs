//! Cómo se comparan y se muestran los valores en una prueba.

use std::collections::HashSet;

use bytecode::Program;
use catalogo::number_text;
use catalogo::values::Kind;

use super::accents::without_accents;
use crate::convert::is_equal;
use crate::heap::Heap;
use crate::library::texts::lowercase;
use crate::show::{push_quoted, value_text};
use crate::text::Units;
use crate::value::{ArrayRef, TextRef, Value};

/// Hasta dónde se muestra un valor: las letras de una cadena, y los elementos y los niveles de un arreglo.
const TEXT_LIMIT: usize = 200;
const ITEM_LIMIT: usize = 30;
const DEPTH_LIMIT: usize = 8;

/// Las cadenas cortas se comparan de un vistazo.
const SHORT_TEXT: usize = 12;

/// Los valores de un programa.
pub(crate) struct Values<'a> {
    pub heap: &'a mut Heap,
    /// Sabe cómo se llaman sus funciones.
    pub program: &'a Program,
}

/// La primera diferencia entre dos valores, y las posiciones que llevan a ella.
pub(crate) struct Difference {
    path: Vec<usize>,
    kind: DifferenceKind,
}

enum DifferenceKind {
    /// Dos arreglos con otra cantidad de elementos.
    Lengths(usize, usize),
    /// El valor esperado y el obtenido.
    Values(Value, Value),
}

/// Dos arreglos que se están comparando, y la posición por la que van.
struct Pair {
    expected: ArrayRef,
    actual: ArrayRef,
    next: usize,
}

impl Values<'_> {
    // ---- Mostrar

    /// Un valor como se escribe en CLRS, recortado si es muy largo.
    pub fn describe(&mut self, value: Value) -> String {
        if let Some(pointer) = self.heap.memory.view(value) {
            return self.heap.memory.describe_pointer(&pointer);
        }

        let mut text = String::new();

        self.push(value, &mut text, &mut Vec::new(), &mut ITEM_LIMIT.clone());
        text
    }

    fn push(
        &mut self,
        value: Value,
        text: &mut String,
        open: &mut Vec<ArrayRef>,
        available: &mut usize,
    ) {
        match value {
            Value::Text(content) => {
                let units = self.heap.units(content);
                let length = units.len();
                let mut inside = String::new();

                units.slice(0..length.min(TEXT_LIMIT)).push_to(&mut inside);
                push_quoted(&inside, text);
                if length > TEXT_LIMIT {
                    text.push_str(&format!("… ({length} caracteres)"));
                }
            }
            Value::Array(array) => self.push_array(array, text, open, available),
            _ => text.push_str(&value_text(self.heap, self.program, value)),
        }
    }

    fn push_array(
        &mut self,
        array: ArrayRef,
        text: &mut String,
        open: &mut Vec<ArrayRef>,
        available: &mut usize,
    ) {
        if open.contains(&array) || open.len() >= DEPTH_LIMIT {
            text.push_str("[…]");
            return;
        }

        let length = self.heap.array(array).len();

        open.push(array);
        text.push('[');
        for index in 0..length {
            if index > 0 {
                text.push_str(", ");
            }
            if *available == 0 {
                text.push_str(&format!("… {} más", length - index));
                break;
            }
            *available -= 1;
            self.push(self.item(array, index), text, open, available);
        }
        text.push(']');
        open.pop();
    }

    /// Una posición sin valor es NULO.
    pub fn item(&self, array: ArrayRef, index: usize) -> Value {
        self.heap.array(array).get(index).or_null().value()
    }

    // ---- Comparar

    /// La primera diferencia, en el orden en que se leen los elementos. No es recursiva, para admitir listas enlazadas largas,
    /// y admite arreglos que se contienen.
    pub fn find_difference(&mut self, expected: Value, actual: Value) -> Option<Difference> {
        let mut compared = HashSet::new();
        let mut pending: Vec<Pair> = Vec::new();
        let mut next = Some((expected.or_null(), actual.or_null()));

        loop {
            if let Some((expected, actual)) = next.take() {
                match (expected, actual) {
                    (Value::Array(left), Value::Array(right)) => {
                        if left != right && compared.insert((left, right)) {
                            pending.push(Pair {
                                expected: left,
                                actual: right,
                                next: 0,
                            });
                        }
                    }
                    _ if self.is_same(expected, actual) => {}
                    _ => {
                        return Some(Difference {
                            path: path_of(&pending),
                            kind: DifferenceKind::Values(expected, actual),
                        });
                    }
                }
            }

            let current = pending.last_mut()?;
            let index = current.next;
            let (left, right) = (current.expected, current.actual);
            let lengths = (self.heap.array(left).len(), self.heap.array(right).len());

            current.next += 1;
            if index < lengths.0.min(lengths.1) {
                next = Some((self.item(left, index), self.item(right, index)));
            } else {
                pending.pop();
                if lengths.0 != lengths.1 {
                    return Some(Difference {
                        path: path_of(&pending),
                        kind: DifferenceKind::Lengths(lengths.0, lengths.1),
                    });
                }
            }
        }
    }

    fn is_same(&mut self, left: Value, right: Value) -> bool {
        matches!((left, right), (Value::Number(left), Value::Number(right)) if left.is_nan() && right.is_nan())
            || is_equal(self.heap, left, right)
    }

    // ---- Explicar

    /// Las líneas que explican una diferencia, después de los dos valores.
    pub fn explain(&mut self, difference: &Difference) -> Vec<String> {
        let place = describe_path(&difference.path);

        match difference.kind {
            DifferenceKind::Lengths(expected, actual) => {
                let count = if expected == 1 {
                    "1 elemento".to_owned()
                } else {
                    format!("{expected} elementos")
                };
                let text = format!("l arreglo esperado tiene {count} y el obtenido, {actual}.");

                vec![match place {
                    Some(place) => format!("En la {place}, e{text}"),
                    None => format!("E{text}"),
                }]
            }
            DifferenceKind::Values(expected, actual) => {
                let first = place.map(|place| {
                    format!(
                        "Primera diferencia: {place}, se esperaba {} y se obtuvo {}.",
                        self.describe(expected),
                        self.describe(actual)
                    )
                });

                first
                    .into_iter()
                    .chain(self.explain_values(expected, actual))
                    .collect()
            }
        }
    }

    /// Lo que no se ve a simple vista entre dos valores distintos.
    fn explain_values(&mut self, expected: Value, actual: Value) -> Option<String> {
        if actual == Value::Null {
            return Some(
                "Una posición sin valor da NULO, y una función que no retorna nada también."
                    .to_owned(),
            );
        }

        let kinds = (expected.kind(), actual.kind());

        if kinds.0 != kinds.1 {
            return (kinds.0 != Kind::Null).then(|| {
                format!(
                    "Son de tipos distintos: se esperaba {} y se obtuvo {}.",
                    kinds.0.describe(),
                    kinds.1.describe()
                )
            });
        }
        match (expected, actual) {
            (Value::Number(expected), Value::Number(actual)) => {
                let size = expected.abs().max(actual.abs()).max(1.0);

                (size.is_finite() && (expected - actual).abs() <= size * 1e-9).then(|| {
                    "Sólo cambian los últimos decimales, que las operaciones no conservan exactos: \
                     usa AfirmarAproximado."
                        .to_owned()
                })
            }
            (Value::Text(expected), Value::Text(actual)) => self.explain_texts(expected, actual),
            _ => {
                let memory = &self.heap.memory;

                Some(memory.explain_different(&memory.view(expected)?, &memory.view(actual)?))
            }
        }
    }

    fn explain_texts(&mut self, expected: TextRef, actual: TextRef) -> Option<String> {
        let (expected, actual) = self.heap.both_units(expected, actual);

        if without_spaces(expected) == without_spaces(actual) {
            return Some("Sólo cambian los espacios.".to_owned());
        }
        if lowercase(expected).is_same(&lowercase(actual)) {
            return Some("Sólo cambian las mayúsculas y las minúsculas.".to_owned());
        }
        if without_accents(expected) == without_accents(actual) {
            return Some("Sólo cambian los acentos.".to_owned());
        }
        if expected.len().max(actual.len()) <= SHORT_TEXT {
            return None;
        }

        let same = expected
            .iter()
            .zip(actual.iter())
            .take_while(|(expected, actual)| expected == actual)
            .count();

        (same > 0).then(|| {
            format!(
                "Las cadenas son iguales hasta la posición {}.",
                number_text(same as f64 - 1.0)
            )
        })
    }
}

fn path_of(pending: &[Pair]) -> Vec<usize> {
    pending.iter().map(|pair| pair.next - 1).collect()
}

/// «posición 2» o «posición [2][0]». Nada, si la diferencia son los valores enteros.
fn describe_path(path: &[usize]) -> Option<String> {
    match path {
        [] => None,
        [index] => Some(format!("posición {index}")),
        _ => {
            let path: String = path.iter().map(|index| format!("[{index}]")).collect();

            Some(format!("posición {path}"))
        }
    }
}

fn without_spaces(text: &Units) -> Vec<u16> {
    text.iter()
        .filter(|&unit| !char::from_u32(u32::from(unit)).is_some_and(catalogo::is_space))
        .collect()
}
