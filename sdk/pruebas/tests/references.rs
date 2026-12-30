//! El SDK da lo mismo que la 3.0.0 en todo lo que ya sabe hacer, y la comparación nota cualquier
//! diferencia.

use pruebas::{Aspect, Case, Count, Finished, Outcome, Report, Results, check_all, fingerprint};

const CASE: &str = r#"{"id":"x/1","files":{"/p/a.clrs":"escribir 1"},"input":"5\n","tree":"85944171f73967e8","errors":[],"run":{"status":0,"output":"1\n","error":""},"steps":"85944171f73967e8","stops":"85944171f73967e8","tests":{"points":[],"results":[]}}"#;
const RUN: &str = r#"{"status":0,"output":"1\n","error":""}"#;
const TESTS: &str = r#"{"points":[],"results":[]}"#;

/// Con todos los resultados iguales a los de `CASE`; «foobar» son los que se guardan como huella.
fn same_results() -> Results {
    let mut results = Results::default();

    results.set(Aspect::Tree, "foobar".to_owned());
    results.set(Aspect::Steps, "foobar".to_owned());
    results.set(Aspect::Stops, "foobar".to_owned());
    results.set(Aspect::Errors, "[]".to_owned());
    results.set(Aspect::Run, RUN.to_owned());
    results.set(Aspect::Tests, TESTS.to_owned());
    results
}

#[test]
fn the_sdk_matches_every_saved_case() {
    let report = check_all().unwrap_or_else(|problem| panic!("{problem}"));

    assert!(!report.counts.is_empty(), "no hay casos guardados");
    assert!(
        report.problems.is_empty(),
        "{} problemas. Los primeros:\n\n{}\n\n{report}",
        report.problems.len(),
        report.problems[..report.problems.len().min(10)].join("\n\n")
    );
}

#[test]
fn a_case_keeps_the_program_and_its_input() {
    let case = Case::read(CASE).unwrap();

    assert_eq!(case.id, "x/1");
    assert_eq!(
        case.program.files,
        [("/p/a.clrs".into(), "escribir 1".into())]
    );
    assert_eq!(case.program.input, "5\n");
    assert!(!case.program.is_fragment);
    assert!(
        Case::read(r#"{"files":{"/a":"x"},"fragment":true}"#)
            .unwrap()
            .program
            .is_fragment
    );
    for broken in ["{}", r#"{"files":{}}"#, r#"{"files":{"/a":1}}"#, "{"] {
        assert!(Case::read(broken).is_err(), "{broken}");
    }
}

#[test]
fn each_result_is_equal_pending_or_different() {
    let case = Case::read(CASE).unwrap();
    let same = same_results();

    for aspect in Aspect::ALL {
        assert_eq!(case.compare(aspect, &same), Outcome::Equal);
        assert_eq!(case.compare(aspect, &Results::default()), Outcome::Pending);

        let mut changed = same.clone();

        changed.set(aspect, "null".to_owned());
        assert!(matches!(
            case.compare(aspect, &changed),
            Outcome::Different { .. }
        ));
    }

    let mut other = same;

    other.set(Aspect::Run, RUN.replace("1\\n", "2\\n"));
    assert_eq!(
        case.compare(Aspect::Run, &other),
        Outcome::Different {
            expected: RUN.to_owned(),
            actual: RUN.replace("1\\n", "2\\n")
        }
    );
}

#[test]
fn a_program_that_was_not_run_has_nothing_to_compare() {
    let case = Case::read(r#"{"id":"x/2","files":{"/a":"x ="},"tree":null,"errors":[1]}"#).unwrap();
    let mut results = Results::default();

    results.set(Aspect::Tree, "null".to_owned());
    assert_eq!(
        case.aspects().collect::<Vec<_>>(),
        [Aspect::Tree, Aspect::Errors]
    );
    assert_eq!(case.compare(Aspect::Tree, &results), Outcome::Equal);
}

#[test]
fn a_finished_result_cannot_be_missing() {
    let case = Case::read(CASE).unwrap();
    let finished: Finished<'_> = &[(Aspect::Tree, &["x"])];
    let count = |report: &Report, aspect| report.counts[&("x".to_owned(), aspect)];
    let mut report = Report::default();

    report.add("x", &case, &same_results(), finished);
    assert!(report.problems.is_empty());
    report.add("x", &case, &Results::default(), finished);
    assert_eq!(report.problems, ["x/1: falta su resultado de árbol"]);
    assert_eq!(
        count(&report, Aspect::Tree),
        Count {
            equal: 1,
            pending: 1,
            different: 0
        }
    );
    assert_eq!(count(&report, Aspect::Run).pending, 1);
}

#[test]
fn the_fingerprint_is_the_standard_one() {
    // Valores publicados de FNV-1a de 64 bits.
    assert_eq!(fingerprint(""), "cbf29ce484222325");
    assert_eq!(fingerprint("a"), "af63dc4c8601ec8c");
    assert_eq!(fingerprint("foobar"), "85944171f73967e8");
}

#[test]
fn the_answer_of_the_sdk_leaves_out_what_is_pending() {
    let mut results = Results::default();

    assert_eq!(results.to_json(), "{}");
    results.set(Aspect::Run, "null".to_owned());
    results.set(Aspect::Tree, "{\"a\":1}".to_owned());
    assert_eq!(results.to_json(), r#"{"tree":"{\"a\":1}","run":"null"}"#);
}
