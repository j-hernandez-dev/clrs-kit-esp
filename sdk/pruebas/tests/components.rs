//! Compara la biblioteca gráfica con lo que hizo la 3.0.0 con GTK.
//!
//! Se grabó con GTK 4.22 en Windows. Cómo, y qué guarda cada archivo, se explica en `docs/sdk/programas-de-referencia.md`.

use pruebas::components::{compare, compare_program};

/// Los problemas de cada línea de un archivo, que se reparten entre varios hilos.
fn check(text: &str, compare: impl Fn(&str) -> Result<(), String> + Sync) -> Vec<String> {
    const THREADS: usize = 4;

    let lines: Vec<_> = text.lines().collect();

    std::thread::scope(|scope| {
        let workers: Vec<_> = (0..THREADS)
            .map(|first| {
                let (lines, compare) = (&lines, &compare);

                scope.spawn(move || {
                    clrsc::with_deep_stack(|| {
                        lines
                            .iter()
                            .skip(first)
                            .step_by(THREADS)
                            .filter_map(|line| compare(line).err())
                            .collect::<Vec<_>>()
                    })
                })
            })
            .collect();

        workers
            .into_iter()
            .flat_map(|worker| worker.join().expect("ninguna comparación falla"))
            .collect()
    })
}

#[test]
fn components_answer_as_with_gtk() {
    let problems = check(include_str!("../ventanas/operaciones.jsonl"), |line| {
        compare(line).map(drop)
    });

    assert!(problems.is_empty(), "{}", problems.join("\n\n"));
}

#[test]
fn programs_do_the_same_as_with_gtk() {
    let problems = check(include_str!("../ventanas/programas.jsonl"), compare_program);

    assert!(problems.is_empty(), "{}", problems.join("\n\n"));
}
