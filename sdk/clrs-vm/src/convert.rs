//! Lo que hacen las operaciones con valores de cualquier clase.
//!
//! Dos números se operan sin más. Lo demás sigue las reglas de la 3.0.0: `VERDAD` cuenta como uno, `NULO` y una cadena vacía
//! como cero, y una cadena, como el número que tenga escrito.

use std::cmp::Ordering;

use catalogo::{number_text, read_number};

use crate::heap::Heap;
use crate::memory::NOT_A_NUMBER;
use crate::text::Units;
use crate::value::{ArrayRef, TextRef, Value};

/// Cuántos arreglos, uno dentro de otro, se escriben como texto en una operación.
const MAXIMUM_DEPTH: usize = 1_000;

/// Por qué no se puede hacer una operación.
pub(crate) type Problem = &'static str;

pub(crate) const TOO_LONG: Problem = "El programa utilizó un valor fuera del rango permitido.";

/// Un valor como número. Falla con un puntero, que no lo es.
pub(crate) fn to_number(heap: &mut Heap, value: Value) -> Result<f64, Problem> {
    let mut value = value;
    let mut depth = 0;

    loop {
        return Ok(match value {
            Value::Number(number) => number,
            Value::Boolean(value) => f64::from(u8::from(value)),
            Value::Null | Value::Unset => 0.0,
            // Dentro de un arreglo cuenta como el texto de su dirección.
            Value::Pointer(_) | Value::Tracked(_) if depth > 0 => {
                read_number(&pointer_text(heap, value)).unwrap_or(f64::NAN)
            }
            Value::Pointer(_) | Value::Tracked(_) => return Err(NOT_A_NUMBER),
            Value::Text(text) => {
                let mut content = String::new();

                heap.units(text).push_to(&mut content);
                read_number(&content).unwrap_or(f64::NAN)
            }
            Value::Function(_)
            | Value::Library(_)
            | Value::Closure(_)
            | Value::Cell(_)
            | Value::Type(_) => f64::NAN,
            Value::Array(array) => match heap.array(array).len() {
                0 => 0.0,
                // Con uno solo cuenta su elemento, pero un valor lógico dentro de un arreglo no es un número.
                1 => match heap.array(array).get(0).value() {
                    Value::Boolean(_) => f64::NAN,
                    item => {
                        depth += 1;
                        // Uno que se contiene a sí mismo no tiene nada escrito.
                        if depth > MAXIMUM_DEPTH {
                            return Ok(0.0);
                        }
                        value = item;
                        continue;
                    }
                },
                _ => f64::NAN,
            },
        });
    }
}

/// Lo que muestra `escribir` de un puntero.
fn pointer_text(heap: &Heap, value: Value) -> String {
    heap.memory
        .view(value)
        .map_or_else(String::new, |pointer| heap.memory.pointer_text(&pointer))
}

/// Si un valor cuenta como verdadero en una condición.
#[inline]
pub(crate) fn is_true(heap: &Heap, value: Value) -> bool {
    match value {
        Value::Boolean(value) => value,
        Value::Null | Value::Unset => false,
        Value::Number(number) => number != 0.0 && !number.is_nan(),
        Value::Text(text) => heap.text_length(text) > 0,
        Value::Array(_)
        | Value::Function(_)
        | Value::Library(_)
        | Value::Closure(_)
        | Value::Cell(_)
        | Value::Pointer(_)
        | Value::Tracked(_)
        | Value::Type(_) => true,
    }
}

/// Si dos valores son iguales. Dos arreglos lo son si son el mismo, y dos punteros, si apuntan al mismo sitio.
#[inline]
pub(crate) fn is_equal(heap: &mut Heap, left: Value, right: Value) -> bool {
    match (left, right) {
        (Value::Number(left), Value::Number(right)) => left == right,
        (Value::Text(left), Value::Text(right)) => {
            left == right
                || (heap.text_length(left) == heap.text_length(right) && {
                    let (left, right) = heap.both_units(left, right);

                    left.is_same(right)
                })
        }
        (Value::Pointer(_) | Value::Tracked(_), Value::Pointer(_) | Value::Tracked(_)) => {
            heap.memory.is_same(left, right)
        }
        _ => left.or_null() == right.or_null(),
    }
}

/// El orden de dos valores. Nada, si alguno no es un número ni se puede comparar como texto. Dos punteros se ordenan dentro
/// de su bloque.
pub(crate) fn compare(
    heap: &mut Heap,
    left: Value,
    right: Value,
) -> Result<Option<Ordering>, String> {
    if let (Some(left), Some(right)) = (heap.memory.view(left), heap.memory.view(right)) {
        return Ok(Some(heap.memory.span(&left, &right)?.cmp(&0)));
    }

    let (left, right) = (array_as_text(heap, left), array_as_text(heap, right));

    if let (Value::Text(left), Value::Text(right)) = (left, right) {
        let (left, right) = heap.both_units(left, right);

        return Ok(Some(left.compare(right)));
    }

    let left = to_number(heap, left)?;

    Ok(left.partial_cmp(&to_number(heap, right)?))
}

/// Un arreglo se compara como si fuera un texto.
fn array_as_text(heap: &mut Heap, value: Value) -> Value {
    if let Value::Array(array) = value {
        let mut content = String::new();

        push_array(heap, array, &mut content, &mut Vec::new());
        heap.text_value(&content)
    } else {
        value
    }
}

/// La suma que hacen la variable de un `para` y las funciones de biblioteca. Con números, los suma; si alguno es un texto
/// o un arreglo, une los dos como textos. Falla si el resultado es demasiado largo o alguno es un puntero.
pub(crate) fn add(heap: &mut Heap, left: Value, right: Value) -> Result<Value, Problem> {
    let (left, right) = (array_as_text(heap, left), array_as_text(heap, right));

    // Una función no es un número: también se une como texto.
    let is_text = |value| {
        matches!(
            value,
            Value::Text(_) | Value::Function(_) | Value::Library(_) | Value::Closure(_)
        )
    };

    if [left, right].into_iter().any(is_pointer) {
        return Err(NOT_A_NUMBER);
    }
    if !is_text(left) && !is_text(right) {
        let left = to_number(heap, left)?;

        return Ok(Value::Number(left + to_number(heap, right)?));
    }

    let [left, right] = [left, right].map(|value| plain_text(heap, value));

    heap.join(left, right).map(Value::Text).ok_or(TOO_LONG)
}

const fn is_pointer(value: Value) -> bool {
    matches!(value, Value::Pointer(_) | Value::Tracked(_))
}

/// Un valor como cuenta en una operación con textos, que no es como lo escribe `escribir`.
pub(crate) fn plain_text(heap: &mut Heap, value: Value) -> TextRef {
    match array_as_text(heap, value) {
        Value::Text(text) => text,
        value => {
            let mut content = String::new();

            push_simple(heap, value, &mut content);
            heap.add_text(Units::from(content.as_str()))
        }
    }
}

/// Los elementos de un arreglo separados por comas, sin corchetes. Un NULO no ocupa nada.
fn push_array(heap: &mut Heap, array: ArrayRef, text: &mut String, open: &mut Vec<ArrayRef>) {
    if open.contains(&array) || open.len() >= MAXIMUM_DEPTH {
        return;
    }

    open.push(array);
    for index in 0..heap.array(array).len() {
        if index > 0 {
            text.push(',');
        }
        match heap.array(array).get(index).value() {
            Value::Array(inner) => push_array(heap, inner, text, open),
            Value::Null | Value::Unset => {}
            item => push_simple(heap, item, text),
        }
    }
    open.pop();
}

/// Un valor que no es un arreglo.
fn push_simple(heap: &mut Heap, value: Value, text: &mut String) {
    match value {
        Value::Text(content) => heap.units(content).push_to(text),
        Value::Number(number) => text.push_str(&number_text(number)),
        Value::Boolean(value) => text.push_str(if value { "true" } else { "false" }),
        Value::Null | Value::Unset => text.push_str("null"),
        Value::Pointer(_) | Value::Tracked(_) => text.push_str(&pointer_text(heap, value)),
        Value::Array(_)
        | Value::Function(_)
        | Value::Library(_)
        | Value::Closure(_)
        | Value::Cell(_)
        | Value::Type(_) => text.push_str("función"),
    }
}

#[cfg(test)]
mod tests {
    use std::cmp::Ordering;

    use super::{add, compare, is_equal, is_true, to_number};
    use crate::heap::Heap;
    use crate::value::Value;

    #[test]
    fn everything_counts_as_some_number() {
        let mut heap = Heap::new();
        let text = heap.text_value(" 2.5 ");
        let empty = heap.text_value("");
        let one = Value::Array(heap.add_array(vec![text.into()]));
        let nested = Value::Array(heap.add_array(vec![one.into()]));
        let two = Value::Array(heap.add_array(vec![text.into(), text.into()]));
        let none = Value::Array(heap.add_array(Vec::new()));
        let truth = Value::Array(heap.add_array(vec![Value::Boolean(true).into()]));

        for (value, number) in [
            (Value::Null, 0.0),
            (Value::Boolean(true), 1.0),
            (text, 2.5),
            (empty, 0.0),
            (none, 0.0),
            (nested, 2.5),
        ] {
            assert_eq!(to_number(&mut heap, value), Ok(number), "{value:?}");
        }
        for value in [two, truth, Value::Function(1)] {
            assert!(to_number(&mut heap, value).unwrap().is_nan(), "{value:?}");
        }
    }

    #[test]
    fn an_array_inside_itself_has_an_end() {
        let mut heap = Heap::new();
        let own = heap.add_array(vec![Value::Null.into()]);

        heap.set_item(own, 0, Value::Array(own).into());
        assert_eq!(to_number(&mut heap, Value::Array(own)), Ok(0.0));
        assert_eq!(
            compare(&mut heap, Value::Array(own), Value::Null),
            Ok(Some(Ordering::Equal))
        );
    }

    #[test]
    fn only_some_values_are_false() {
        let mut heap = Heap::new();
        let empty = heap.text_value("");
        let zero = heap.text_value("0");
        let array = Value::Array(heap.add_array(Vec::new()));

        for value in [
            Value::Null,
            Value::Number(0.0),
            Value::Number(-0.0),
            Value::Number(f64::NAN),
            empty,
        ] {
            assert!(!is_true(&heap, value), "{value:?}");
        }
        for value in [Value::Number(-1.0), zero, array, Value::Function(0)] {
            assert!(is_true(&heap, value), "{value:?}");
        }
    }

    #[test]
    fn texts_are_compared_as_texts_only_between_them() {
        let mut heap = Heap::new();
        let ten = heap.text_value("10");
        let nine = heap.text_value("9");
        let same = heap.text_value("10");
        let list = Value::Array(
            heap.add_array(vec![Value::Number(1.0).into(), Value::Number(2.0).into()]),
        );

        assert_eq!(compare(&mut heap, ten, nine), Ok(Some(Ordering::Less)));
        assert_eq!(
            compare(&mut heap, ten, Value::Number(9.0)),
            Ok(Some(Ordering::Greater))
        );
        // «1,2» con «10»: la coma va antes que el cero.
        assert_eq!(compare(&mut heap, list, ten), Ok(Some(Ordering::Less)));
        assert_eq!(compare(&mut heap, Value::Function(1), ten), Ok(None));
        assert!(is_equal(&mut heap, ten, same) && !is_equal(&mut heap, ten, Value::Number(10.0)));
    }

    #[test]
    fn a_loop_can_join_texts() {
        let mut heap = Heap::new();
        let five = heap.text_value("5");
        let joined = add(&mut heap, five, Value::Number(1.0)).unwrap();
        let expected = heap.text_value("51");

        assert!(is_equal(&mut heap, joined, expected));
        assert_eq!(
            add(&mut heap, Value::Boolean(true), Value::Number(1.0)),
            Ok(Value::Number(2.0))
        );
    }
}
