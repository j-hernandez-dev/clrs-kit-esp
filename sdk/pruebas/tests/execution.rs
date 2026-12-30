//! Programas que llevan al límite lo que genera clrsc y lo que ejecuta CLRS VM.

use std::cell::RefCell;
use std::fmt::Write;
use std::io;

use bytecode::{Constant, Instruction, LibraryId, Register};
use clrs_vm::{Console, Environment};
use clrsc::{CompileFailure, CompileOptions, Sources, compile, with_deep_stack};

struct NoFiles;

impl Sources for NoFiles {
    fn find(&self, _path: &str) -> Option<String> {
        None
    }

    fn read(&self, _path: &str) -> io::Result<String> {
        Err(io::ErrorKind::NotFound.into())
    }
}

#[derive(Default)]
struct Recorded {
    input: RefCell<Vec<String>>,
    output: String,
}

impl Console for Recorded {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        writeln!(self.output, "{line}").map_err(io::Error::other)
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(self.input.borrow_mut().pop())
    }
}

/// Lo que escribe un programa y, si se detiene, su error y su línea.
fn run_with(source: &str, input: &[&str]) -> (String, Option<(String, u32)>) {
    with_deep_stack(|| {
        let program = compile("/p/a.clrs", source, &NoFiles, CompileOptions::default())
            .unwrap_or_else(|failure| {
                panic!(
                    "no compila: {failure:?}\n{}",
                    &source[..source.len().min(500)]
                )
            });
        // Guardarlo y leerlo no cambia nada.
        let program = bytecode::Program::from_bytes(&program.to_bytes()).unwrap();
        let mut console = Recorded {
            input: RefCell::new(input.iter().rev().map(ToString::to_string).collect()),
            output: String::new(),
        };
        let error = clrs_vm::run(&program, Environment::new(&mut console))
            .err()
            .map(|error| {
                (
                    error.message,
                    error.place.map_or(0, |place| place.start_line),
                )
            });

        (console.output, error)
    })
}

fn output(source: &str) -> String {
    let (output, error) = run_with(source, &[]);

    assert_eq!(error, None);
    output
}

fn error(source: &str) -> (String, u32) {
    run_with(source, &[]).1.expect("el programa se detiene")
}

#[test]
fn many_variables_do_not_mix() {
    let mut source = String::from("Sumar(a, b)\n    retornar a + b\nF(p)\n");
    let count = 700;

    for index in 0..count {
        writeln!(source, "    v{index} = p + {index}").unwrap();
    }
    source += "    para i = 1 hasta 3\n        v650 = Sumar(v650, v0 * i)\n        A = [v1, v699, v650]\n";
    source += "    G()\n        retornar v5 + v640 + total\n";
    source += "    v640 = v640 * 2\n    retornar [G(), v650, v699, v0, Sumar(v98, v99)]\n";
    source += "total = 1000\nescribir F(10)\n";
    for index in 0..count {
        writeln!(source, "w{index} = {index}").unwrap();
    }
    // Una función lee variables del programa que están lejos y cerca.
    source += "H()\n    retornar w3 + w600 * w699\nescribir H(), w0, w95, w96, w97, w699\n";

    let v650 = 10 + 650 + 10 * 6;

    assert_eq!(
        output(&source),
        format!(
            "[{}, {v650}, 709, 10, {}]\n{} 0 95 96 97 699\n",
            15 + 650 * 2 + 1000,
            108 + 109,
            3 + 600 * 699
        )
    );
}

#[test]
fn deep_expressions_have_the_right_value() {
    let n = 1_500;
    let nested = |open: &str, inside: &str, close: &str| {
        format!("{}{inside}{}", open.repeat(n), close.repeat(n))
    };
    let number = n.to_string();

    for (expression, expected) in [
        (nested("(1 + ", "0", ")"), number.clone()),
        (nested("(x + ", "0", ")"), number.clone()),
        (nested("(F(1) + ", "0", ")"), number.clone()),
        (nested("(", "0", " + F(1))"), number.clone()),
        (nested("F(", "7", ")"), "7".to_owned()),
        (nested("Suma(1, ", "0", ")"), number.clone()),
        (nested("Suma(", "0", ", 1)"), number.clone()),
        (nested("Suma(F(1), F(", "0", "))"), number.clone()),
        (nested("cero[", "0", "]"), "0".to_owned()),
        (nested("cero[F(", "0", ")]"), "0".to_owned()),
        (nested("- ", "x", ""), "1".to_owned()),
        (nested("no ", "x", ""), "VERDAD".to_owned()),
        (nested("(0 o ", "5", ")"), "5".to_owned()),
        (nested("(x y ", "5", ")"), "5".to_owned()),
        (nested("(1 == ", "1", ")"), "FALSO".to_owned()),
        (nested("matriz[0][", "1", "]"), "1".to_owned()),
    ] {
        let source = format!(
            "F(a)\n    retornar a\nSuma(a, b)\n    retornar a + b\nx = 1\ncero = [0]\nmatriz = [[0, 1]]\n\
             Dentro()\n    retornar {expression}\nescribir {expression}, Dentro()\n"
        );

        assert_eq!(
            output(&source),
            format!("{expected} {expected}\n"),
            "{}",
            &expression[..40]
        );
    }

    // Arreglos, uno dentro de otro, con muchos elementos cada uno.
    let wide = (0..60).map(|index| index.to_string()).collect::<Vec<_>>();
    let source = format!(
        "a = {}\nn = 0\nmientras a[60] != NULO\n    a = a[60]\n    n = n + a[59]\nescribir n\n",
        nested(&format!("[{}, ", wide.join(", ")), "[7]", "]")
    );

    assert_eq!(output(&source), format!("{}\n", 59 * (n - 1)));
}

#[test]
fn deep_pointers_have_the_right_value() {
    let n = 500;
    let nested = |open: &str, inside: &str, close: &str| {
        format!("{}{inside}{}", open.repeat(n), close.repeat(n))
    };
    let number = n.to_string();

    for (expression, expected) in [
        (nested("", "p", ".sig") + ".clave", "5"),
        (nested("", "p", ".Yo()") + ".clave", "5"),
        (nested("*", "q", "") + " == q", "VERDAD"),
        (nested("Direccion(*", "p", ")") + " == p", "VERDAD"),
        (nested("Direccion(v[", "0", "] ) - v"), "0"),
        (nested("v[", "0", "].clave"), "0"),
        (nested("Mismo(", "p", ")") + ".clave", "5"),
        (nested("(p.clave - ", "0", ")"), "0"),
        (nested("(1 + ", "v[0].clave", ")"), number.as_str()),
        (nested("Prestar(", "a", ")") + ".clave", "7"),
        (nested("Mismo(", "Crear(9)", ")") + ".clave", "9"),
        (nested("(NULO o ", "Crear(9)", ")") + ".clave", "9"),
        (nested("(Crear(1) y ", "Crear(9)", ")") + ".clave", "9"),
        (nested("(Crear(1).clave + ", "0", ")"), number.as_str()),
    ] {
        let source = format!(
            "incluir \"clrs.lib.mem\"\nNodo\n    clave: Entero32\n    sig: Puntero\n\
             Nodo.Yo()\n    retornar este\nMismo(x)\n    retornar x\n\
             Crear(c)\n    x = ReservarConPropiedad(Nodo)\n    x.clave = c\n    retornar x\n\
             p = Reservar(Nodo)\np.clave = 5\np.sig = p\nq = Reservar(Puntero)\n*q = q\n\
             v = ReservarEnCero(Nodo, 2)\na = Crear(7)\nuso = MemoriaEnUso()\n\
             Dentro()\n    retornar {expression}\nescribir {expression}, Dentro()\n\
             escribir MemoriaEnUso() - uso\n"
        );
        let (output, error) = run_with(&source, &[]);

        // Lo que nadie guardó termina con su instrucción.
        assert_eq!(error, None, "{}", &expression[..40]);
        assert_eq!(
            output,
            format!("{expected} {expected}\n0\n"),
            "{}",
            &expression[..40]
        );
    }
}

#[test]
fn many_values_keep_their_order() {
    let values = (0..1_000)
        .map(|index| format!("{index}"))
        .collect::<Vec<_>>();
    let parameters = (0..100)
        .map(|index| format!("p{index}"))
        .collect::<Vec<_>>();
    let source = format!(
        "F({})\n    retornar [p0, p50, p99]\nescribir {}\nA = [{}]\nescribir A[999], A[500]\n\
         escribir F({})\nf = F\nescribir f({})\n",
        parameters.join(", "),
        values.join(", "),
        values.join(", "),
        values[..100].join(", "),
        values[100..200].join(", ")
    );

    assert_eq!(
        output(&source),
        format!(
            "{}\n999 500\n[0, 50, 99]\n[100, 150, 199]\n",
            values.join(" ")
        )
    );
}

#[test]
fn what_does_not_fit_is_an_error_of_the_program() {
    let parameters = (0..101)
        .map(|index| format!("p{index}"))
        .collect::<Vec<_>>();

    for source in [
        format!("F({})\n    retornar 1\n", parameters.join(", ")),
        format!("F(A)\n    retornar A{}\n", "[0]".repeat(101)),
        format!("F(g)\n    retornar g({})\n", vec!["1"; 101].join(", ")),
        format!(
            "incluir \"clrs.lib.mem\"\nNodo\n    sig: Puntero\nF(p)\n    retornar p.sig{}\n",
            "[0]".repeat(101)
        ),
    ] {
        let Err(CompileFailure::Errors(errors)) =
            compile("/p/a.clrs", &source, &NoFiles, CompileOptions::default())
        else {
            panic!("no cabe");
        };

        assert!(errors[0].message.contains("hasta 100"), "{errors:?}");
    }
}

#[test]
fn a_function_remembers_the_variables_of_its_turn() {
    let source = "\
Contador(inicio)
    caja = [inicio]
    Siguiente()
        caja[0] = caja[0] + 1
        retornar caja[0]
    retornar Siguiente
a = Contador(10)
b = Contador(20)
escribir a(), a(), b(), a()
guardadas = []
para i = 1 hasta 3
    doble = i * 2
    Decir()
        retornar [i, doble]
    guardadas[i] = Decir
primera = guardadas[1]
tercera = guardadas[3]
escribir primera(), tercera(), Decir2()
Decir2()
    retornar guardadas[2]
Exterior(n)
    Par(k)
        si k == 0
            retornar \"par de \" + n
        retornar Impar(k - 1)
    Impar(k)
        si k == 0
            retornar \"impar de \" + n
        retornar Par(k - 1)
    retornar Par(n)
escribir Exterior(7), Exterior(10)
";

    assert_eq!(
        output(source),
        "11 12 21 13\n[1, 2] [3, 6] [función Decir]\nimpar de 7 par de 10\n"
    );
}

#[test]
fn a_variable_shared_by_functions_can_be_far_or_nested() {
    let mut source = String::from("F(p)\n");

    for index in 0..150 {
        writeln!(source, "    v{index} = p + {index}").unwrap();
    }
    source += "    guardadas = []\n    para i = 1 hasta 2\n        G(q)\n            H()\n";
    source += "                retornar [v149, v0, p, q, i]\n            retornar H\n";
    source += "        h = G(i * 100)\n        escribir h()\n        guardadas[i] = h\n";
    source += "    v149 = 0\n    g = guardadas[1]\n    retornar g()\nescribir F(1)\n";

    assert_eq!(
        output(&source),
        "[150, 1, 1, 100, 1]\n[150, 1, 1, 200, 2]\n[0, 1, 1, 100, 1]\n"
    );
}

#[test]
fn endless_recursion_stops_with_an_explanation() {
    let (message, line) = error("F(n)\n    retornar F(n + 1) + 1\nescribir F(1)\n");

    assert!(
        message.contains("se llamó a sí misma demasiadas veces"),
        "{message}"
    );
    assert_eq!(line, 2);
    // Una recursión larga que termina no es un error.
    assert_eq!(
        output(
            "F(n)\n    si n == 0\n        retornar 0\n    retornar F(n - 1) + 1\nescribir F(90000)\n"
        ),
        "90000\n"
    );
}

#[test]
fn circular_data_does_not_fill_the_memory() {
    // Cada vuelta deja un arreglo que se apunta a sí mismo: sin buscarlos, ocuparían varios gigabytes.
    let source = "\
A = []
para i = 1 hasta 100
    A = []
    para j = 0 hasta 100000
        A[j] = A
    texto = \"\"
    para j = 1 hasta 2000
        texto = texto + \"línea \" + j
escribir A[5] == A
";

    assert_eq!(output(source), "VERDAD\n");
}

#[test]
fn an_old_pointer_still_says_what_happened_to_its_block() {
    // El almacén se limpia varias veces, y la ficha de un bloque se vuelve a usar si nada lleva a él.
    let garbage = ["i"; 64].join(", ");
    let source = |last: &str| {
        format!(
            "incluir \"clrs.lib.mem\"\np = Reservar(Entero32)\nguardado = Reservar(Puntero)\n\
             *guardado = Reservar(Entero32, 2)\nLiberar(p)\nLiberar(*guardado)\nvivo = Reservar(Entero32)\n\
             *vivo = 3\npara i = 1 hasta 90000\n    otro = Reservar(Entero32)\n    *otro = i\n    \
             Liberar(otro)\n    basura = [{garbage}]\nescribir *vivo\n{last}\n"
        )
    };

    for (last, line) in [("escribir *p", 5), ("escribir **guardado", 6)] {
        let (output, error) = run_with(&source(last), &[]);
        let (message, place) = error.expect("ese bloque ya no existe");

        assert_eq!(output, "3\n");
        assert_eq!(place, 15);
        assert!(
            message.contains(&format!("se liberó en la línea {line}")),
            "{message}"
        );
    }
}

#[test]
fn a_text_that_grows_forever_is_an_error() {
    let (message, _) = error("s = \"a\"\nmientras VERDAD\n    s = s + s\n");

    assert_eq!(
        message,
        "El programa utilizó un valor fuera del rango permitido."
    );
}

#[test]
fn reading_gives_a_value_of_its_kind() {
    let source = "a = 0\nA = [0, 0]\nleer a, A[1]\nescribir a, A\nmientras VERDAD\n    leer a\n    escribir [a]\n";
    let input = [
        " 3 ",
        "0x1F",
        "VERDAD",
        " VERDAD ",
        "verdad",
        "",
        "1e3",
        "ñandú 😀",
        "-Infinity",
    ];
    let (output, error) = run_with(source, &input);

    assert_eq!(
        output,
        "3 [0, 31]\n[VERDAD]\n[VERDAD]\n[\"verdad\"]\n[\"\"]\n[1000]\n[\"ñandú 😀\"]\n[-Infinity]\n"
    );
    assert_eq!(
        error,
        Some((
            "El programa pide un valor con «leer», pero la entrada ya terminó.".to_owned(),
            6
        ))
    );
}

#[test]
fn a_list_is_sorted_as_in_a_spanish_dictionary() {
    // Lo mismo en todos los equipos, sea cual sea su idioma.
    assert_eq!(
        output(
            "incluir \"clrs.lib.std\"\n\
             escribir Ordenar([\"ñandú\", \"nube\", \"oso\", \"Ñu\", \"él\", \"El\", \"el\", \"9\", \"10\", \"_\", \"nz\"])\n"
        ),
        "[\"_\", \"10\", \"9\", \"el\", \"El\", \"él\", \"nube\", \"nz\", \"ñandú\", \"Ñu\", \"oso\"]\n"
    );
}

#[test]
fn a_program_uses_the_files_of_its_folder() {
    let folder = std::env::temp_dir().join(format!("clrs-carpeta-{}", std::process::id()));
    let source = "incluir \"clrs.lib.std\"\nEscribirArchivo(\"nota.txt\", \"año \" + 1)\n";
    let program = compile("/p/a.clrs", source, &NoFiles, CompileOptions::default()).unwrap();
    let mut console = Recorded {
        input: RefCell::new(Vec::new()),
        output: String::new(),
    };

    std::fs::create_dir(&folder).unwrap();

    let result = clrs_vm::run(
        &program,
        Environment {
            console: &mut console,
            folder: Some(folder.clone()),
            seed: None,
            following: None,
        },
    );
    let written = std::fs::read_to_string(folder.join("nota.txt"));

    std::fs::remove_dir_all(&folder).unwrap();
    assert_eq!(result, Ok(None));
    assert_eq!(written.unwrap(), "año 1");
}

#[test]
fn a_damaged_call_to_a_library_does_not_run() {
    let source = "incluir \"clrs.lib.std\"\nescribir Piso(2.5)\nf = Piso\nescribir f(2.5)\n";
    let run = |change: fn(&mut bytecode::Program)| {
        let mut program =
            compile("/p/a.clrs", source, &NoFiles, CompileOptions::default()).unwrap();
        let mut console = Recorded {
            input: RefCell::new(Vec::new()),
            output: String::new(),
        };

        change(&mut program);
        clrs_vm::run(&program, Environment::new(&mut console)).map_err(|error| error.message)
    };

    assert_eq!(run(|_| {}), Ok(None));
    assert_eq!(
        run(|program| program.library[0] = "Techo".to_owned()).unwrap_err(),
        "El programa usa «Techo», que no existe en esta versión de CLRS."
    );

    // `Maximo` necesita dos argumentos, y las llamadas sólo tienen uno.
    let is_damaged = |change| run(change).unwrap_err().contains("está dañado");

    assert!(is_damaged(
        |program| program.library[0] = "Maximo".to_owned()
    ));
    // Tampoco si la función está en una variable y falta la instrucción que la revisa.
    assert!(is_damaged(|program| {
        program.library.push("Maximo".to_owned());
        for constant in &mut program.functions[0].constants {
            if matches!(constant, Constant::Library(_)) {
                *constant = Constant::Library(LibraryId(1));
            }
        }
        for instruction in &mut program.functions[0].code {
            if let Instruction::CheckCallable { callee, .. } = *instruction {
                *instruction = Instruction::Copy {
                    target: Register(200),
                    source: callee,
                };
            }
        }
    }));
}
