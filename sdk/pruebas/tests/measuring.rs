//! Lo que se mide de un programa, con las cuentas hechas a mano.

use clrs::json::{Object, parse};
use pruebas::measure;

/// Pide medir un programa y da los campos de la respuesta que se indican, tal como se escriben.
fn ask(source: &str, limits: &[(&str, &str)], fields: &[&str]) -> Vec<String> {
    let request = limits.iter().fold(
        Object::new().text("source", source),
        |request, (key, value)| request.field(key, *value),
    );
    let answer = clrsc::with_deep_stack(|| measure(&request.end())).expect("se puede medir");
    let answer = parse(&answer).expect("es JSON");

    fields
        .iter()
        .map(|field| {
            answer
                .get(field)
                .map_or_else(String::new, |value| value.raw.to_owned())
        })
        .collect()
}

/// Recorre `n` elementos, y copia un arreglo de otros tantos.
const PROGRAM: &str = "incluir \"clrs.lib.std\"\nRecorrer(A[], n)\n    para i = 1 hasta n\n        escribir i\nCopiarlo(A[])\n    \
                       B = Copiar(A)\n    retornar B\n";

#[test]
fn the_steps_of_the_last_call_are_counted() {
    let steps = |count: usize| {
        let source =
            format!("{PROGRAM}escribir \"antes\"\nRecorrer([], {count})\nescribir \"después\"\n");
        let answer = ask(&source, &[("budget", "1000")], &["status", "steps", "work"]);

        assert_eq!(
            (answer[0].as_str(), answer[2].as_str()),
            ("\"returned\"", "0")
        );
        answer[1].parse::<u64>().expect("es un número")
    };

    // Cada vuelta, lo mismo: comprobar, escribir y avanzar. Lo de fuera de la llamada no cuenta.
    assert_eq!(steps(20) - steps(10), 30);
    assert_eq!(steps(11) - steps(10), 3);
}

#[test]
fn the_work_of_the_libraries_is_counted_apart() {
    let ask = |values: &str| {
        ask(
            &format!("{PROGRAM}Copiarlo({values})\n"),
            &[("budget", "1000")],
            &["steps", "work"],
        )
    };

    assert_eq!(ask("[1, 2, 3]"), ["2", "3"]);
    assert_eq!(ask("[1, 2, 3, 4, 5, 6]"), ["2", "6"]);
}

#[test]
fn a_program_that_spends_too_much_is_stopped() {
    let endless = "Girar()\n    mientras VERDAD\n        x = 1\nGirar()\n";
    let deep = "Bajar(n)\n    retornar Bajar(n + 1)\nBajar(1)\n";
    let status = |source, limits| ask(source, limits, &["status"]);

    assert_eq!(status(endless, &[("budget", "500")]), ["\"budget\""]);
    assert_eq!(
        status(deep, &[("budget", "100000"), ("depth", "50")]),
        ["\"depth\""]
    );
}

#[test]
fn only_what_is_between_two_marks_counts() {
    let source = "Marca()\n    retornar 0\nMedir()\n    a = 1\n    Marca()\n    b = 2\n    c = 3\n    Marca()\n    d = 4\nMedir()\n";
    let steps = |limits| {
        ask(source, limits, &["steps"])[0]
            .parse::<u64>()
            .expect("es un número")
    };
    let whole = steps(&[("budget", "1000")]);
    let between = steps(&[("budget", "1000"), ("marker", "\"Marca\"")]);

    // El `retornar` de la primera, las dos asignaciones y la segunda llamada.
    assert_eq!(between, 4);
    assert!(whole > between);
}

#[test]
fn errors_and_what_it_writes_are_told() {
    let fields = ["status", "written", "error"];

    assert_eq!(
        ask(
            "F()\n    retornar 7\nescribir F()\n",
            &[("budget", "100")],
            &fields
        ),
        ["\"returned\"", "[\"7\"]", "\"\""]
    );

    let [status, _, message] = &ask("escribir (", &[("budget", "100")], &fields)[..] else {
        unreachable!("se piden tres campos");
    };

    assert_eq!(status, "\"error\"");
    assert!(message.len() > 10, "{message}");
    assert!(measure("{}").is_err());
}
