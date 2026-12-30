//! Lo que los programas de referencia no comprueban del significado: de dónde salen los archivos, los límites y
//! lo que cambia a propósito respecto a la 3.0.0.

use std::cell::RefCell;
use std::io;

use clrsc::{Analysis, Code, Data, MAXIMUM_LEVELS, Sources, analyze, with_deep_stack};

/// Unos archivos en memoria. Los que no tienen texto existen, pero no se pueden leer.
struct Files {
    files: Vec<(&'static str, Option<&'static str>)>,
    /// Lo que se ha leído, en orden.
    read: RefCell<Vec<String>>,
}

impl Files {
    fn new(files: &[(&'static str, Option<&'static str>)]) -> Self {
        Self {
            files: files.to_vec(),
            read: RefCell::default(),
        }
    }
}

impl Sources for Files {
    /// Como un disco de Windows: no distingue las mayúsculas.
    fn find(&self, path: &str) -> Option<String> {
        self.files
            .iter()
            .find(|(known, _)| known.eq_ignore_ascii_case(path))
            .map(|(known, _)| (*known).to_owned())
    }

    fn read(&self, path: &str) -> io::Result<String> {
        self.read.borrow_mut().push(path.to_owned());
        self.files
            .iter()
            .find(|(known, _)| *known == path)
            .and_then(|(_, source)| *source)
            .map(str::to_owned)
            .ok_or_else(|| io::ErrorKind::PermissionDenied.into())
    }
}

fn analyze_alone(source: &str) -> Analysis {
    analyze("/p/main.clrs", source, &Files::new(&[]))
}

fn codes(analysis: &Analysis) -> Vec<Code> {
    analysis.errors.iter().map(|error| error.code).collect()
}

fn messages(analysis: &Analysis) -> Vec<&str> {
    analysis
        .errors
        .iter()
        .map(|error| error.message.as_str())
        .collect()
}

#[test]
fn a_file_is_read_once_however_it_is_written() {
    let files = Files::new(&[
        (
            "/p/lib/Util.clrs",
            Some("incluir \"../base.clrs\"\nDoble(n)\n    retornar Base(n)"),
        ),
        ("/p/base.clrs", Some("Base(n)\n    retornar n")),
    ]);
    let source =
        "incluir \"./lib/util.clrs\"\nincluir \"./lib/../BASE.clrs\"\nescribir Doble(Base(2))";
    let analysis = analyze("/p/main.clrs", source, &files);

    assert_eq!(messages(&analysis), [""; 0]);
    assert_eq!(*files.read.borrow(), ["/p/lib/Util.clrs", "/p/base.clrs"]);
    // Lo que se incluye se ejecuta antes.
    assert_eq!(analysis.program.unwrap().statements().count(), 3);
}

#[test]
fn a_file_that_cannot_be_read_is_an_error_of_its_line() {
    let files = Files::new(&[("/p/cerrado.clrs", None)]);
    let source = "incluir \"clrs.lib.std\"\nincluir \"./cerrado.clrs\"\nescribir nada";
    let analysis = analyze("/p/main.clrs", source, &files);

    // Lo demás podría ser consecuencia del archivo que falta.
    assert_eq!(
        messages(&analysis),
        ["No se pudo leer el archivo «./cerrado.clrs»."]
    );
    assert_eq!(analysis.errors[0].location.unwrap().start_line, 2);
}

#[test]
fn the_errors_of_an_included_file_point_to_both_places() {
    let files = Files::new(&[
        ("/p/a.clrs", Some("incluir \"./b.clrs\"")),
        ("/p/b.clrs", Some("x = 1\nescribir y1, z1")),
    ]);
    let analysis = analyze("/p/main.clrs", "\nincluir \"./a.clrs\"", &files);
    let [error] = analysis.errors.as_slice() else {
        panic!("es un solo error");
    };
    let related: Vec<_> = error.details[0]
        .related
        .iter()
        .map(|related| related.location.unwrap())
        .map(|place| (place.file.index(), place.start_line, place.start_column))
        .collect();

    assert_eq!(error.code, Code::IncludedFile);
    assert_eq!(error.location.unwrap().start_line, 2);
    assert_eq!(related, [(2, 2, 10), (2, 2, 14)]);
}

#[test]
fn javascript_names_do_not_exist() {
    let analysis = analyze_alone("escribir parseInt(\"7\"), Math, undefined, Infinity");

    assert_eq!(codes(&analysis), [Code::UndefinedName; 4]);
}

#[test]
fn a_range_is_only_compared_if_both_ends_are_numbers() {
    let source = "incluir \"clrs.lib.gui\"\nCampoNumerico(\"a\", 5, 1, 1)\nCampoNumerico(\"b\", \"z\", \"a\", 1)";
    let analysis = analyze_alone(source);

    assert_eq!(
        messages(&analysis),
        [
            "El mínimo no puede superar al máximo del rango GUI.",
            "El argumento «minimo» no es válido para CampoNumerico.",
            "El argumento «maximo» no es válido para CampoNumerico.",
        ]
    );
}

#[test]
fn a_meter_needs_a_range() {
    let source = "incluir \"clrs.lib.gui\"\nMedidor(\"a\", 5, 5)\nMedidor(\"b\", 5, 1)\nMedidor(\"c\", -1, 1)\nCampoNumerico(\"d\", 5, 5, 1)";

    assert_eq!(
        messages(&analyze_alone(source)),
        ["El mínimo de un Medidor debe ser menor que su máximo."; 2]
    );
}

#[test]
fn a_correction_knows_the_similar_name() {
    let source = "incluir \"clrs.lib.mem\"\nPersona\n    edad: Entero8\np = Reservar(Persona)\nescribir p.edat";
    let analysis = analyze_alone(source);

    assert_eq!(
        analysis.errors[0].details[0].data,
        Some(Data::SimilarName {
            similar: "edad".to_owned()
        })
    );
}

#[test]
fn deep_programs_are_analyzed_up_to_the_limit() {
    let levels = MAXIMUM_LEVELS - 10;
    let around = |open: &str, close: &str| {
        format!(
            "a = [1]\nx = {}a{}",
            open.repeat(levels),
            close.repeat(levels)
        )
    };

    for source in [
        around("(", ")"),
        around("[", "]"),
        around("a[", "]"),
        around("- ", ""),
        around("", " + 1"),
        around("", " o a"),
    ] {
        with_deep_stack(|| {
            let analysis = analyze_alone(&source);

            assert!(analysis.program.is_some(), "{}", &source[..20]);
            drop(analysis);
        });
    }
}
