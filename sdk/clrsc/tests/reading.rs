//! Lo que los programas de referencia no comprueban: los límites, y la forma del árbol a simple vista.

use clrsc::ast::{BinaryOperator, Expression, ExpressionKind, StatementKind};
use clrsc::{Error, MAXIMUM_LEVELS, Phase, read_fragment, read_program, with_deep_stack};

/// Una expresión con todos sus paréntesis: `1 + 2 * 3` es `(1 + (2 * 3))`.
fn shape(value: &Expression) -> String {
    match &value.kind {
        ExpressionKind::Number { value, .. } => value.to_string(),
        ExpressionKind::Variable(name) => name.clone(),
        ExpressionKind::Group(inside) => shape(inside),
        ExpressionKind::Not(operand) => format!("(no {})", shape(operand)),
        ExpressionKind::Dereference(pointer) => format!("(*{})", shape(pointer)),
        ExpressionKind::Sign {
            is_negative,
            operand,
        } => format!(
            "({}{})",
            if *is_negative { '-' } else { '+' },
            shape(operand)
        ),
        ExpressionKind::Field { object, field, .. } => {
            format!("({}.{})", shape(object), field.text)
        }
        ExpressionKind::Binary {
            operator,
            left,
            right,
        } => {
            let symbol = match operator {
                BinaryOperator::Or => "o",
                BinaryOperator::And => "y",
                BinaryOperator::Equal => "==",
                BinaryOperator::LessThan => "<",
                BinaryOperator::Add => "+",
                BinaryOperator::Subtract => "-",
                BinaryOperator::Multiply => "*",
                BinaryOperator::Power => "^",
                _ => "?",
            };

            format!("({} {symbol} {})", shape(left), shape(right))
        }
        other => format!("{other:?}"),
    }
}

fn shape_of(expression: &str) -> String {
    let program = read_program(&format!("x = {expression}")).unwrap();
    let StatementKind::Assignment { value, .. } = &program.statements[0].kind else {
        panic!("es una asignación");
    };

    shape(value)
}

#[test]
fn operations_are_done_in_their_order() {
    for (expression, expected) in [
        ("1 + 2 * 3 - 4", "((1 + (2 * 3)) - 4)"),
        ("2 ^ 3 ^ 2", "(2 ^ (3 ^ 2))"),
        ("-2 ^ 2", "(-(2 ^ 2))"),
        ("2 ^ -1 * 3", "((2 ^ (-1)) * 3)"),
        ("a o b y no c == d", "(a o (b y (no (c == d))))"),
        ("no a y b", "((no a) y b)"),
        ("(a o b) y c", "((a o b) y c)"),
        ("a < b y b < c o d", "(((a < b) y (b < c)) o d)"),
        ("*p.x ^ 2", "((*(p.x)) ^ 2)"),
        ("- - + a", "(-(-(+a)))"),
        ("a - -b", "(a - (-b))"),
    ] {
        assert_eq!(shape_of(expression), expected, "{expression}");
    }
}

/// Programas con tantos niveles como se pida, uno por cada forma de anidar.
fn nested(levels: usize) -> Vec<(&'static str, String)> {
    let around =
        |open: &str, close: &str| format!("x = {}1{}", open.repeat(levels), close.repeat(levels));
    let mut blocks = String::new();

    for level in 0..levels.min(6_000) {
        blocks += &format!("{}si 1\n", " ".repeat(level));
    }
    blocks += &format!("{}x = 1", " ".repeat(levels.min(6_000)));

    vec![
        ("paréntesis", around("(", ")")),
        ("arreglos", around("[", "]")),
        ("llamadas", around("F(", ")")),
        ("índices", around("a[", "]")),
        ("potencias", around("2 ^ ", "")),
        ("signos", around("- ", "")),
        ("negaciones", around("no ", "")),
        ("punteros", around("*", "")),
        ("sumas", around("", " + 1")),
        ("condiciones", around("", " y 1")),
        ("campos", format!("x = p{}", ".q".repeat(levels))),
        ("destinos", format!("{}p = 1", "*".repeat(levels))),
        ("bloques", blocks),
    ]
}

#[test]
fn deep_programs_are_read_up_to_the_limit() {
    // La 3.0.0 leía desde 158 paréntesis hasta unas 4000 sumas, según cómo estuviera su pila.
    for (form, source) in nested(1_000) {
        assert!(with_deep_stack(|| read_program(&source).is_ok()), "{form}");
    }

    let sums = format!("x = 1{}", " + 1".repeat(MAXIMUM_LEVELS - 10));

    assert!(with_deep_stack(|| read_program(&sums).is_ok()));
}

#[test]
fn deeper_programs_fail_with_a_clear_error() {
    for (form, source) in nested(100_000) {
        let error = with_deep_stack(|| read_program(&source).unwrap_err());

        assert!(error.message.contains("demasiados niveles"), "{form}");
        assert_eq!((error.location, error.details.len()), (None, 0), "{form}");
    }
}

fn error_of(source: &str) -> Error {
    read_program(source).unwrap_err()
}

#[test]
fn a_number_out_of_range_is_a_clear_error() {
    let error = error_of("x = 1e308\nz = 1e309 + 1\nescribir 2e999");
    let places: Vec<_> = error
        .details
        .iter()
        .map(|detail| (detail.location.start_line, detail.location.start_column))
        .collect();

    assert_eq!(error.phase, Phase::Syntax);
    assert_eq!(places, [(2, 5), (3, 10)]);
    assert!(error.message.starts_with("El número es demasiado grande"));
    // Uno demasiado pequeño es cero, como en cualquier cálculo.
    assert!(read_program("x = 1e-999").is_ok());
}

#[test]
fn an_error_after_a_line_points_to_what_is_written() {
    let error = error_of("x = 1 +\nz = 2");
    let place = error.location.unwrap();

    assert_eq!((place.start_line, place.start_column), (1, 7));
    assert!(error.message.contains("el final de la línea"));
}

#[test]
fn a_long_symbol_is_shortened_without_splitting_a_character() {
    let error = error_of(&format!("x = 1 \"{}\"", "😀".repeat(30)));

    // Las comillas y 19 emojis ocupan 39 columnas; el siguiente no cabe entero.
    assert!(error.message.contains(&format!("«\"{}…»", "😀".repeat(19))));
}

#[test]
fn a_fragment_keeps_the_indentation_it_had() {
    let lines = "        x = 1\n        si x\n            x = 2\n";

    assert_eq!(read_fragment(lines).unwrap().statements.len(), 2);
    assert_eq!(error_of(lines).phase, Phase::Syntax);
}

#[test]
fn an_empty_program_is_valid() {
    for source in ["", "\n\n", "// nota", "  /* nota\n */  "] {
        let program = read_program(source).unwrap();

        assert_eq!(program.location, None);
        assert!(program.statements.is_empty());
    }
}
