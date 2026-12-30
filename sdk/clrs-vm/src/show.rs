//! Los valores como texto: lo que hace `escribir`.

use bytecode::Program;
use catalogo::number_text;

use crate::heap::Heap;
use crate::library::native_at;
use crate::value::{ArrayRef, Value};

/// Hasta qué ancho se escribe una matriz en una sola línea.
const LINE_WIDTH: usize = 72;

/// Cuántos arreglos se escriben, uno dentro de otro.
const MAXIMUM_DEPTH: usize = 500;

/// El nombre de una función del programa.
pub(crate) fn function_name(program: &Program, id: u32) -> &str {
    let name = program.functions[id as usize].name;

    &program.texts[name.0 as usize]
}

/// Un valor como texto. Una cadena es ella misma, sin comillas.
pub(crate) fn push_text(heap: &mut Heap, program: &Program, value: Value, text: &mut String) {
    if let Value::Text(content) = value {
        heap.units(content).push_to(text);
    } else {
        push_value(heap, program, value, text, &mut Vec::new());
    }
}

/// Un valor como se escribe en CLRS.
pub(crate) fn value_text(heap: &mut Heap, program: &Program, value: Value) -> String {
    let mut text = String::new();

    push_value(heap, program, value, &mut text, &mut Vec::new());
    text
}

fn push_value(
    heap: &mut Heap,
    program: &Program,
    value: Value,
    text: &mut String,
    open: &mut Vec<ArrayRef>,
) {
    match value {
        Value::Null | Value::Unset | Value::Cell(_) | Value::Type(_) => text.push_str("NULO"),
        Value::Pointer(_) | Value::Tracked(_) => {
            if let Some(pointer) = heap.memory.view(value) {
                text.push_str(&heap.memory.pointer_text(&pointer));
            }
        }
        Value::Boolean(true) => text.push_str("VERDAD"),
        Value::Boolean(false) => text.push_str("FALSO"),
        Value::Number(number) => text.push_str(&number_text(number)),
        Value::Text(content) => {
            let mut inside = String::new();

            heap.units(content).push_to(&mut inside);
            push_quoted(&inside, text);
        }
        Value::Function(function) => push_function(function_name(program, function), text),
        Value::Library(function) => push_function(native_at(function).name, text),
        Value::Closure(closure) => {
            push_function(function_name(program, heap.closure(closure).function), text)
        }
        Value::Array(array) => push_array(heap, program, array, text, open),
    }
}

fn push_function(name: &str, text: &mut String) {
    text.push_str("[función ");
    text.push_str(name);
    text.push(']');
}

pub(crate) fn push_quoted(content: &str, text: &mut String) {
    text.push('"');
    for character in content.chars() {
        match character {
            '"' => text.push_str("\\\""),
            '\n' => text.push_str("\\n"),
            '\r' => text.push_str("\\r"),
            '\t' => text.push_str("\\t"),
            '\u{8}' => text.push_str("\\b"),
            _ => text.push(character),
        }
    }
    text.push('"');
}

/// Una matriz que no cabe en una línea lleva una fila en cada una.
fn push_array(
    heap: &mut Heap,
    program: &Program,
    array: ArrayRef,
    text: &mut String,
    open: &mut Vec<ArrayRef>,
) {
    if open.contains(&array) || open.len() >= MAXIMUM_DEPTH {
        text.push_str("[…]");
        return;
    }

    open.push(array);

    let start = text.len();
    // Dónde empieza cada elemento después del primero, por si van en líneas distintas.
    let mut separators = Vec::new();
    let mut is_matrix = false;

    text.push('[');
    for index in 0..heap.array(array).len() {
        let item = heap.array(array).get(index).value();

        if index > 0 {
            separators.push(text.len());
            text.push_str(", ");
        }
        is_matrix |= matches!(item, Value::Array(_));
        push_value(heap, program, item, text, open);
    }
    text.push(']');

    let written = &text[start..];

    if is_matrix && (written.contains('\n') || width(written) > LINE_WIDTH) {
        let mut lines = String::with_capacity(written.len() + separators.len() * open.len());
        let mut last = start;

        for separator in separators {
            lines.push_str(&text[last..separator]);
            lines.push_str(",\n");
            lines.extend(std::iter::repeat_n(' ', open.len()));
            last = separator + 2;
        }
        lines.push_str(&text[last..]);
        text.truncate(start);
        text.push_str(&lines);
    }
    open.pop();
}

/// Cuántas columnas ocupa un texto. Si pasa del límite, basta con saber eso.
fn width(text: &str) -> usize {
    if text.len() <= LINE_WIDTH {
        return text.len();
    }
    text.encode_utf16().take(LINE_WIDTH + 1).count()
}

#[cfg(test)]
mod tests {
    use bytecode::{Function, Program, TextId};

    use super::value_text;
    use crate::heap::Heap;
    use crate::value::{Packed, Value};

    fn show(heap: &mut Heap, value: Value) -> String {
        let program = Program {
            texts: vec!["Sumar".to_owned()],
            functions: vec![Function {
                name: TextId(0),
                ..Function::default()
            }],
            ..Program::default()
        };

        value_text(heap, &program, value)
    }

    #[test]
    fn a_text_has_quotes_inside_an_array() {
        let mut heap = Heap::new();
        let text = heap.text_value("di \"ñ\"\n");
        let array = Value::Array(heap.add_array(vec![
            text.into(),
            Value::Unset.into(),
            Value::Boolean(false).into(),
            Value::Number(-0.0).into(),
            Value::Function(0).into(),
        ]));

        assert_eq!(
            show(&mut heap, array),
            r#"["di \"ñ\"\n", NULO, FALSO, 0, [función Sumar]]"#
        );
    }

    #[test]
    fn a_wide_matrix_has_a_row_in_each_line() {
        let mut heap = Heap::new();
        let mut matrix = |count: usize| {
            let rows = (0..3)
                .map(|_| Value::Array(heap.add_array(vec![Packed::number(1234.0); count])).into())
                .collect();

            Value::Array(heap.add_array(rows))
        };
        let (small, large) = (matrix(3), matrix(5));
        let outer = Value::Array(heap.add_array(vec![large.into(), Value::Null.into()]));
        let row = "[1234, 1234, 1234, 1234, 1234]";

        assert!(!show(&mut heap, small).contains('\n'));
        assert_eq!(show(&mut heap, large), format!("[{row},\n {row},\n {row}]"));
        assert_eq!(
            show(&mut heap, outer),
            format!("[[{row},\n  {row},\n  {row}],\n NULO]")
        );
    }

    #[test]
    fn an_array_inside_itself_is_shortened() {
        let mut heap = Heap::new();
        let own = heap.add_array(vec![Value::Number(1.0).into()]);

        heap.set_item(own, 1, Value::Array(own).into());
        assert_eq!(show(&mut heap, Value::Array(own)), "[1, […]]");
    }
}
