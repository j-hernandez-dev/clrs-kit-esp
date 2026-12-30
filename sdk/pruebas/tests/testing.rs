//! Cómo se ejecutan las pruebas de un archivo: cuáles, en qué orden, con qué límites y qué pasa si alguien las cancela.

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use clrs_vm::{SelectedTest, TestEvent, TestResult, TestSettings, TestStatus, run_tests};
use clrsc::{CompileOptions, Sources, compile, with_deep_stack};

const TESTS: CompileOptions = CompileOptions {
    tests: true,
    coverage: false,
    steps: false,
};

struct NoFiles;

impl Sources for NoFiles {
    fn find(&self, _path: &str) -> Option<String> {
        None
    }

    fn read(&self, _path: &str) -> io::Result<String> {
        Err(io::ErrorKind::NotFound.into())
    }
}

/// Los resultados de unas pruebas, y si alguien las canceló.
fn run(source: &str, settings: &TestSettings<'_>) -> (Vec<TestResult>, bool) {
    let source = format!("incluir \"clrs.lib.tst\"\nincluir \"clrs.lib.std\"\n{source}");
    let program = compile("/p/a.prueba.clrs", &source, &NoFiles, TESTS)
        .unwrap_or_else(|failure| panic!("no compila: {failure:?}"));
    // Guardarlo y leerlo no cambia nada.
    let program = bytecode::Program::from_bytes(&program.to_bytes()).unwrap();
    let mut results = Vec::new();
    let outcome = run_tests(&program, settings, &mut |event| {
        if let TestEvent::Finished(result) = event {
            results.push(result);
        }
    })
    .unwrap();

    (results, outcome.is_cancelled)
}

/// Cada resultado en una línea: su nombre, su caso, cómo terminó y su mensaje.
fn summary(results: &[TestResult]) -> Vec<String> {
    results
        .iter()
        .map(|result| {
            let case = result
                .case
                .as_ref()
                .map_or_else(String::new, |case| format!(" · {}", case.name));
            let message = result
                .message
                .as_ref()
                .map_or_else(String::new, |message| format!(": {message}"));

            format!("{}{case} {:?}{message}", result.title, result.status)
        })
        .collect()
}

fn short(step: u64) -> TestSettings<'static> {
    TestSettings {
        step_limit: Duration::from_millis(step),
        ..TestSettings::default()
    }
}

fn select(tests: &[(&str, Option<&[usize]>)]) -> TestSettings<'static> {
    TestSettings {
        selection: Some(
            tests
                .iter()
                .map(|(name, cases)| SelectedTest {
                    name: (*name).to_owned(),
                    cases: cases.map(<[usize]>::to_vec),
                })
                .collect(),
        ),
        ..TestSettings::default()
    }
}

const THREE: &str = "CasosSuma()
    retornar [[1, 2], [2, 4], [1, 2], [5, 5]]
ProbarSuma(a, doble)
    AfirmarIgual(doble, a * 2)
ProbarNada()
    escribir \"nada\"
ProbarOmitida()
    OmitirPrueba(\"después\")
";

#[test]
fn only_the_chosen_tests_run() {
    let run = |settings: TestSettings<'_>| summary(&run(THREE, &settings).0);
    let bad = "Suma · 5 Failed: Se esperaba  5\nSe obtuvo    10";

    assert_eq!(
        run(TestSettings::default()),
        [
            "Suma · 1 Passed",
            "Suma · 2 Passed",
            "Suma · 1 (2) Passed",
            bad,
            "Nada Passed",
            "Omitida Skipped: después"
        ]
    );
    // Van en el orden del archivo. Los casos de una prueba que no los recibe no cuentan.
    assert_eq!(
        run(select(&[
            ("ProbarNada", Some(&[3])),
            ("ProbarSuma", Some(&[3, 0])),
            ("ProbarOtra", None)
        ])),
        ["Suma · 1 Passed", bad, "Nada Passed"]
    );
    assert_eq!(run(select(&[("ProbarSuma", Some(&[]))])), [""; 0]);
    assert_eq!(
        run(select(&[("ProbarSuma", Some(&[9]))])),
        ["Suma · posición 9 Errored: «CasosSuma» ya no retorna este caso: ahora son 4."]
    );
}

#[test]
fn each_test_is_announced_before_it_runs() {
    let source = format!("incluir \"clrs.lib.tst\"\n{THREE}");
    let program = compile("/p/a.prueba.clrs", &source, &NoFiles, TESTS).unwrap();
    let mut events = Vec::new();

    run_tests(
        &program,
        &select(&[("ProbarSuma", Some(&[0, 2]))]),
        &mut |event| {
            events.push(match event {
                TestEvent::Started { name, case } => {
                    format!("empieza {name} {}", case.map_or("", |case| &case.name))
                }
                TestEvent::Finished(result) => format!("termina {}", result.name),
                TestEvent::Debug(event) => format!("{event:?}"),
            });
        },
    )
    .unwrap();
    assert_eq!(
        events,
        [
            "empieza ProbarSuma 1",
            "termina ProbarSuma",
            "empieza ProbarSuma 1 (2)",
            "termina ProbarSuma"
        ]
    );
}

#[test]
fn a_test_that_never_ends_only_loses_itself() {
    let endless = "CasosSinFin()\n    mientras VERDAD\n        x = 1\nProbarSinFin(a)\n    x = a\n\
        F(n)\n    si n > 0\n        F(n - 1)\n        F(n - 1)\n\
        CasosDos()\n    retornar [[1], [2], [3]]\n\
        ProbarDos(n)\n    escribir n\n    mientras n == 2\n        x = 1\n\
        ProbarPara()\n    para i = 1 hasta 1 / 0\n        x = 1\n\
        ProbarRecursiva()\n    F(60)\n\
        ProbarUltima()\n    AfirmarIgual(1, 1)\n";
    let (results, _) = run(endless, &short(150));
    let late = "superó 0.15 segundos y se detuvo. Revisa si hay un ciclo que no termina.";

    assert_eq!(
        summary(&results),
        [
            format!("Sin fin TimedOut: «CasosSinFin», que da los casos, {late}"),
            "Dos · 1 Passed".to_owned(),
            format!("Dos · 2 TimedOut: La prueba {late}"),
            "Dos · 3 Passed".to_owned(),
            format!("Para TimedOut: La prueba {late}"),
            format!("Recursiva TimedOut: La prueba {late}"),
            "Ultima Passed".to_owned(),
        ]
    );
    assert_eq!(results[2].output, "");
    assert_eq!(results[3].output, "3");

    let (results, _) = run(
        "mientras VERDAD\n    x = 1\nProbarA()\n    x = 1\nProbarB()\n    x = 1\n",
        &short(150),
    );

    assert_eq!(results.len(), 2);
    for result in results {
        assert_eq!(result.status, TestStatus::TimedOut);
        assert_eq!(
            result.message.unwrap(),
            format!(
                "El código escrito fuera de las funciones, que se ejecuta al cargar el archivo, {late}"
            )
        );
    }
}

#[test]
fn a_file_has_a_limit_too() {
    let settings = TestSettings {
        file_limit: Duration::ZERO,
        ..TestSettings::default()
    };
    let (results, is_cancelled) = run(THREE, &settings);

    assert!(!is_cancelled);
    assert_eq!(results.len(), 3);
    for result in results {
        assert_eq!(result.status, TestStatus::Errored);
        assert_eq!(result.case, None);
        assert_eq!(
            result.message.unwrap(),
            "No se ejecutó: las pruebas de este archivo superaron 0 minutos."
        );
    }
}

#[test]
fn somebody_can_cancel_them() {
    let cancelled = AtomicBool::new(false);
    let settings = TestSettings {
        step_limit: Duration::from_secs(60),
        cancelled: Some(&cancelled),
        ..TestSettings::default()
    };
    let source = "ProbarA()\n    x = 1\nProbarB()\n    mientras VERDAD\n        x = 1\nProbarC()\n    x = 1\n";
    let started = Instant::now();

    let (results, is_cancelled) = thread::scope(|scope| {
        scope.spawn(|| {
            thread::sleep(Duration::from_millis(200));
            cancelled.store(true, Ordering::Relaxed);
        });
        run(source, &settings)
    });

    // La que estaba en marcha no tiene resultado.
    assert_eq!(summary(&results), ["A Passed"]);
    assert!(is_cancelled);
    assert!(started.elapsed() < Duration::from_secs(30));

    let (results, is_cancelled) = run(source, &settings);

    assert!(results.is_empty() && is_cancelled);
}

#[test]
fn an_error_can_be_expected_anywhere() {
    with_deep_stack(|| {
        let source = "F(n)
    retornar F(n + 1) + 1
Falla(a, b, c)
    LanzarError(a + b + c)
Suma()
    total = 0
    para i = 1 hasta 20000
        total = total + Longitud(AfirmarError(Falla, [i, \"x\", [i]]))
    retornar total
ProbarHondo()
    para i = 1 hasta 3
        AfirmarContiene(\"demasiadas veces\", AfirmarError(F, [1]))
ProbarMuchos()
    AfirmarIgual(237788, Suma())
Dentro(n)
    si n == 0
        LanzarError(\"fondo\")
    mensaje = AfirmarError(Dentro, [n - 1])
    LanzarError(mensaje + n)
ProbarAnidados()
    AfirmarIgual(\"fondo12345\", AfirmarError(Dentro, [5]))
ProbarCien()
    a = []
    para i = 0 hasta 99
        a[i] = i
    AfirmarIgual(\"mal\", AfirmarError(Cien, a))
";
        let parameters: Vec<_> = (0..100).map(|index| format!("p{index}")).collect();
        let source = format!(
            "{source}Cien({})\n    si p99 == 99 y p0 == 0\n        LanzarError(\"mal\")\n",
            parameters.join(", ")
        );
        let (results, _) = run(&source, &TestSettings::default());

        assert_eq!(
            summary(&results),
            [
                "Hondo Passed",
                "Muchos Passed",
                "Anidados Passed",
                "Cien Passed"
            ]
        );
    });
}

#[test]
fn a_normal_program_has_no_tests() {
    let program = compile(
        "/p/a.clrs",
        "ProbarA()\n    x = 1\n",
        &NoFiles,
        CompileOptions::default(),
    )
    .unwrap();
    let mut count = 0;

    run_tests(&program, &TestSettings::default(), &mut |_| count += 1).unwrap();
    assert_eq!(count, 0);
}

#[test]
fn a_window_error_shows_its_code_but_does_not_give_it() {
    let source = r#"incluir "clrs.lib.gui"
Repetir()
    Etiqueta("a", "")
    Etiqueta("a", "")
ProbarUno()
    Repetir()
ProbarDos()
    FallarPrueba(AfirmarError(Repetir, []))
"#;
    let text = "Ya existe un componente con ese identificador en esta ejecución.";

    assert_eq!(
        summary(&run(source, &TestSettings::default()).0),
        [
            format!("Uno Errored: [CLRS_GUI_DUPLICATE_ID] {text}"),
            format!("Dos Failed: {text}")
        ]
    );
}
