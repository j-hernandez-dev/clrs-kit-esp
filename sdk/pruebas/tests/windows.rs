//! Usa las ventanas de varios programas como lo haría una persona.

use std::time::Duration;

use pruebas::{Person, play};
use ventanas::Subject;
use ventanas::egui::accesskit::Role;
use ventanas::egui::{Key, Modifiers, PointerButton, Rect, vec2};

#[test]
fn a_button_is_used_twice() {
    let played = play(
        include_str!("../ventanas/primera-interfaz.clrs"),
        |person| {
            let window = person.window("Mi primera interfaz");

            person.expect_seen(window, Role::Label, "Pulsa el botón");
            assert_eq!(person.written(), "", "abrirla no ejecuta nada");
            person.click(window, Role::Button, "Saludar");
            person.expect("¡Hola, clase!\n");
            person.click(window, Role::Button, "Saludar");
            person.expect("¡Hola, clase!\n¡Hola, clase!\n");
            person.expect_seen(window, Role::Label, "¡Hola, clase!");
            person.viewer.close(window);
        },
    );

    assert_eq!(played.output, "¡Hola, clase!\n¡Hola, clase!\n");
    assert_eq!(played.error, None);
}

#[test]
fn a_form_is_filled() {
    let played = play(include_str!("../ventanas/reserva.clrs"), |person| {
        let window = person.window("Reservas");

        person.viewer.look();

        let is_checked = |person: &Person<'_>, name: &str| {
            person
                .viewer
                .find(window, Role::RadioButton, name)
                .and_then(|radio| radio.is_checked)
        };
        let value = |person: &Person<'_>, name: &str| {
            person
                .viewer
                .find(window, Role::SpinButton, name)
                .and_then(|field| field.value.clone())
        };

        assert_eq!(value(person, "Hora").as_deref(), Some("14"));
        assert_eq!(value(person, "Minuto").as_deref(), Some("30"));
        assert_eq!(is_checked(person, "Presencial"), Some(true));
        person.click(window, Role::RadioButton, "En línea");
        assert_eq!(is_checked(person, "Presencial"), Some(false));
        assert_eq!(is_checked(person, "En línea"), Some(true));

        // La ayuda se ve al detener el puntero.
        let confirm = person
            .viewer
            .find(window, Role::Button, "Confirmar")
            .expect("está el botón")
            .area
            .center();

        person.viewer.point(window, confirm);
        person.viewer.wait(1.0);
        assert!(
            person
                .all_seen(window)
                .contains("Registra esta reserva de ejemplo")
        );

        person.click(window, Role::TextInput, "Nombre");
        person.viewer.write(window, "Ana Núñez");
        person.click(window, Role::Button, "Confirmar");
        person.expect("Ana Núñez [14, 30]\n");
        person.expect_seen(window, Role::Label, "Reserva registrada");
        person.viewer.close(window);
    });

    assert_eq!(played.error, None);
}

#[test]
fn a_course_is_browsed() {
    let played = play(include_str!("../ventanas/curso.clrs"), |person| {
        let window = person.window("Curso");

        person.expect_seen(window, Role::Row, "Ana, Vespertino");
        person.click(window, Role::MenuItem, "Ver");
        person.click(window, Role::MenuItem, "Temario");
        person.expect_seen(window, Role::TreeItem, "Unidad 1");
        assert!(!person.all_seen(window).contains("Eventos"));

        // La flecha abre la unidad.
        let unit = person
            .viewer
            .find(window, Role::TreeItem, "Unidad 1")
            .expect("se acaba de ver")
            .area;

        person.viewer.click_at(
            window,
            unit.left_center() + vec2(12.0, 0.0),
            PointerButton::Primary,
        );
        person.expect_seen(window, Role::TreeItem, "Eventos");
        person.click(window, Role::MenuItem, "Ver");
        person.click(window, Role::MenuItem, "Grupo");
        person.expect_seen(window, Role::Row, "Ana, Vespertino");
        person.viewer.close(window);
    });

    assert_eq!(played.error, None);
}

#[test]
fn all_the_library_is_used() {
    let played = play(include_str!("../ventanas/inventario.clrs"), |person| {
        // Se maneja solo: basta con mirarlo hasta que termina.
        person.expect_written("cerrar ventana con");
    });

    assert_eq!(played.error, None);
    assert!(!played.output.contains(" mal "), "{}", played.output);
}

/// Un programa con una ventana, que escribe todo lo que ocurre en lo que contiene.
fn program(body: &str, connections: &[(&str, &str)]) -> String {
    let mut source = "incluir \"clrs.lib.gui\"\n\nAnotar(id, dato)\n    escribir id, dato\n\n\
                      AnotarDos(id, dato, otro)\n    escribir id, dato, otro\n\n\
                      AnotarNada(id)\n    escribir id\n\n\
                      Principal()\n    Ventana(\"v\", \"Prueba\")\n    Caja(\"c\", \"vertical\", 8)\n    \
                      Contener(\"v\", \"c\")\n"
        .to_owned();

    for line in body.trim().lines() {
        source.push_str("    ");
        source.push_str(line.strip_prefix("    ").unwrap_or(line));
        source.push('\n');
    }
    for (component, event) in connections {
        let function = match *event {
            "clic" | "activar" if matches!(*component, "boton" | "casilla" | "lista") => {
                "AnotarNada"
            }
            "clic" => "AnotarNada",
            "opcion_activada" | "elemento_activado" => "AnotarDos",
            "seleccion_cambiada" if matches!(*component, "lista" | "combo") => "AnotarDos",
            _ => "Anotar",
        };

        source.push_str(&format!(
            "    Conectar(\"{component}\", \"{event}\", {function})\n"
        ));
    }
    source.push_str("    Mostrar(\"v\")\n");
    source
}

/// Usa la ventana de un programa. Da lo que escribió.
fn use_window(source: &str, act: impl FnOnce(&mut Person<'_>, Subject)) -> String {
    let played = play(source, |person| {
        let window = person.window("Prueba");

        person.viewer.look();
        act(person, window);
        if person.viewer.subjects().contains(&window) {
            person.viewer.close(window);
        }
    });

    assert_eq!(played.error, None);
    played.output
}

fn area(person: &Person<'_>, window: Subject, role: Role, name: &str) -> Rect {
    person
        .viewer
        .find(window, role, name)
        .unwrap_or_else(|| panic!("no se ve «{name}», sino:\n{}", person.all_seen(window)))
        .area
}

fn value(person: &Person<'_>, window: Subject, role: Role, name: &str) -> String {
    person
        .viewer
        .find(window, role, name)
        .and_then(|seen| seen.value.clone())
        .unwrap_or_default()
}

fn press(person: &mut Person<'_>, window: Subject, keys: &[Key]) {
    for &key in keys {
        person.viewer.press(window, key, Modifiers::NONE);
    }
}

/// Lo más que se espera a que el programa haga algo.
const LIMIT: Duration = Duration::from_secs(5);

const COMMAND: Modifiers = Modifiers {
    ctrl: true,
    command: true,
    ..Modifiers::NONE
};

#[test]
fn text_is_written() {
    let source = program(
        r#"
    CampoEntrada("campo")
    Establecer("campo", "marcador", "Nombre")
    CampoContrasena("clave")
    AreaTexto("notas")
    Anexar("c", "campo")
    Anexar("c", "clave")
    Anexar("c", "notas")"#,
        &[
            ("campo", "cambio"),
            ("campo", "activar"),
            ("clave", "cambio"),
            ("notas", "cambio"),
        ],
    );
    let written = use_window(&source, |person, window| {
        // Al abrirse, el teclado está en el primer campo.
        person.viewer.write(window, "Añ");
        person.expect("campo A\ncampo Añ\n");
        press(person, window, &[Key::Backspace, Key::Enter, Key::Tab]);
        person.viewer.write(window, "x");
        press(person, window, &[Key::Tab]);
        person.viewer.write(window, "a");
        press(person, window, &[Key::Enter]);
        person.viewer.write(window, "b");
        person.expect(
            "campo A\ncampo Añ\ncampo A\ncampo A\nclave x\nnotas a\nnotas a\n\nnotas a\nb\n",
        );
        // La contraseña no se lee.
        assert!(
            !person.all_seen(window).contains("= x"),
            "{}",
            person.all_seen(window)
        );
        // Al llegar con el teclado, lo que se escribe sustituye a lo que había.
        person.viewer.press(window, Key::Tab, Modifiers::SHIFT);
        person.viewer.press(window, Key::Tab, Modifiers::SHIFT);
        person.viewer.write(window, "Z");
        person.expect_written("campo Z");
    });

    assert!(written.ends_with("campo Z\n"), "{written}");
}

#[test]
fn buttons_and_checks_are_used() {
    let source = program(
        r#"
    Boton("boton", "Guardar")
    Casilla("casilla", "Acepto")
    BotonAlternable("alterna", "Negrita")
    Interruptor("avisar")
    BotonRadio("uno", "Uno", "g")
    BotonRadio("dos", "Dos", "g")
    Boton("apagado", "Apagado")
    Establecer("apagado", "habilitado", FALSO)
    Anexar("c", "boton")
    Anexar("c", "casilla")
    Anexar("c", "alterna")
    Anexar("c", "avisar")
    Anexar("c", "uno")
    Anexar("c", "dos")
    Anexar("c", "apagado")"#,
        &[
            ("boton", "clic"),
            ("casilla", "alternado"),
            ("alterna", "alternado"),
            ("avisar", "alternado"),
            ("uno", "alternado"),
            ("dos", "alternado"),
            ("apagado", "clic"),
        ],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::Button, "Guardar");
        person.click(window, Role::CheckBox, "Acepto");
        person.click(window, Role::Button, "Negrita");
        person.click(window, Role::Switch, "avisar");
        person.click(window, Role::RadioButton, "Dos");
        person.click(window, Role::RadioButton, "Uno");
        person.click(window, Role::Button, "Apagado");

        let by_pointer = "boton\ncasilla VERDAD\nalterna VERDAD\navisar VERDAD\ndos VERDAD\n\
                          dos FALSO\nuno VERDAD\n";

        person.expect(by_pointer);
        // Lo mismo con el teclado.
        person.click(window, Role::Button, "Guardar");
        press(
            person,
            window,
            &[Key::Enter, Key::Tab, Key::Space, Key::Tab, Key::Space],
        );
        press(person, window, &[Key::Tab, Key::Space]);
        person.expect(&format!(
            "{by_pointer}boton\nboton\ncasilla FALSO\nalterna FALSO\navisar FALSO\n"
        ));
    });
}

#[test]
fn numbers_change() {
    let source = program(
        r#"
    CampoNumerico("numero", 0, 100, 5)
    Establecer("numero", "valor", 30)
    Deslizador("desliza", "horizontal", 0, 10, 1)
    BarraDesplazamiento("barra", "horizontal")
    Anexar("c", "numero")
    Anexar("c", "desliza")
    Anexar("c", "barra")"#,
        &[
            ("numero", "valor_cambiado"),
            ("desliza", "valor_cambiado"),
            ("barra", "valor_cambiado"),
        ],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::Button, "Sumar a numero");
        person.click(window, Role::Button, "Restar a numero");
        person.expect("numero 35\nnumero 30\n");
        person.click(window, Role::SpinButton, "numero");
        press(person, window, &[Key::ArrowUp, Key::ArrowDown]);
        person.viewer.press(window, Key::A, COMMAND);
        person.viewer.write(window, "72");
        press(person, window, &[Key::Enter]);
        person.expect("numero 35\nnumero 30\nnumero 35\nnumero 30\nnumero 72\n");
        press(person, window, &[Key::Tab, Key::ArrowRight, Key::End]);
        person.expect_written("desliza 1\ndesliza 10\n");

        let bar = area(person, window, Role::ScrollBar, "barra");

        person
            .viewer
            .drag(window, bar.left_center() + vec2(6.0, 0.0), bar.center());
        person.expect_written("barra ");
    });
}

#[test]
fn an_option_is_chosen() {
    let source = program(
        r#"
    ListaDesplegable("lista", ["Uno", "Dos", "Tres"])
    CuadroCombinado("combo", ["Cuba", "México", "Perú"])
    ListaDesplegable("busca", ["Rojo", "Verde", "Azul"])
    Establecer("busca", "busqueda", VERDAD)
    Anexar("c", "lista")
    Anexar("c", "combo")
    Anexar("c", "busca")"#,
        &[
            ("lista", "seleccion_cambiada"),
            ("combo", "seleccion_cambiada"),
            ("combo", "cambio"),
        ],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::ComboBox, "lista");
        person.click(window, Role::ListBoxOption, "Tres");
        person.expect("lista 2 Tres\n");
        // Con el teclado.
        press(person, window, &[Key::Enter, Key::ArrowUp, Key::Enter]);
        person.expect("lista 2 Tres\nlista 1 Dos\n");
        // `Escape` la cierra sin elegir, y no cierra la ventana.
        press(person, window, &[Key::Enter, Key::ArrowUp, Key::Escape]);
        assert_eq!(value(person, window, Role::ComboBox, "lista"), "Dos");

        press(person, window, &[Key::Tab]);
        person.viewer.write(window, "p");
        person.expect_seen(window, Role::ListBoxOption, "Perú");
        assert!(
            person
                .viewer
                .find(window, Role::ListBoxOption, "Cuba")
                .is_none()
        );
        press(person, window, &[Key::ArrowDown, Key::Enter]);
        person.expect("lista 2 Tres\nlista 1 Dos\ncombo p\ncombo Perú\ncombo 2 Perú\n");

        person.click(window, Role::ComboBox, "busca");
        person.viewer.write(window, "az");
        press(person, window, &[Key::Enter]);
        assert_eq!(value(person, window, Role::ComboBox, "busca"), "Azul");
    });
}

#[test]
fn a_date_and_a_time_are_chosen() {
    let source = program(
        r#"
    SelectorFecha("fecha")
    Establecer("fecha", "fecha", [2026, 2, 15])
    SelectorHora("hora")
    Establecer("hora", "valor", [23, 59])
    Anexar("c", "fecha")
    Anexar("c", "hora")"#,
        &[("fecha", "fecha_cambiada"), ("hora", "valor_cambiado")],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::Button, "20 de febrero de 2026");
        person.click(window, Role::Button, "Mes siguiente");
        person.click(window, Role::Button, "Año anterior");
        person.expect("fecha [2026, 2, 20]\nfecha [2026, 3, 20]\nfecha [2025, 3, 20]\n");
        person.click(window, Role::Button, "20 de marzo de 2025");
        press(person, window, &[Key::ArrowRight, Key::ArrowDown]);
        person.expect_written("fecha [2025, 3, 21]\nfecha [2025, 3, 28]\n");
        person.click(window, Role::Button, "Sumar a Minuto");
        person.expect_written("hora [23, 0]\n");
    });
}

#[test]
fn rows_are_chosen() {
    let source = program(
        r#"
    CuadroLista("dias")
    Etiqueta("lunes", "Lunes")
    Etiqueta("martes", "Martes")
    Anexar("dias", "lunes")
    Anexar("dias", "martes")
    Tabla("tabla", ["Nombre", "Nota"])
    Establecer("tabla", "datos", [["Ana", 9], ["Luis", 8], ["Eva", NULO], ["Leo", 7]])
    Establecer("tabla", "modo_seleccion", "multiple")
    Establecer("tabla", "reordenable", VERDAD)
    Anexar("c", "dias")
    Anexar("c", "tabla")"#,
        &[
            ("dias", "seleccion_cambiada"),
            ("dias", "fila_activada"),
            ("tabla", "seleccion_cambiada"),
            ("tabla", "fila_activada"),
        ],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::ListBoxOption, "Martes");
        person.expect("dias 1\ndias 1\n");
        press(person, window, &[Key::ArrowUp]);
        person.expect("dias 1\ndias 1\ndias 0\n");

        person.click(window, Role::Row, "Ana, 9");
        person.viewer.modifiers = Modifiers::SHIFT;
        person.click(window, Role::Row, "Eva, NULO");
        person.viewer.modifiers = COMMAND;
        person.click(window, Role::Row, "Luis, 8");
        person.viewer.modifiers = Modifiers::NONE;
        person.expect_written("tabla [0]\ntabla [0, 1, 2]\ntabla [0, 2]\n");
        person.viewer.double_click(window, Role::Row, "Leo, 7");
        person.expect_written("tabla [3]\ntabla 3\n");

        // Se arrastra una columna sobre la otra.
        let name = area(person, window, Role::ColumnHeader, "Nombre");
        let mark = area(person, window, Role::ColumnHeader, "Nota");

        person.viewer.drag(window, name.center(), mark.center());
        assert!(
            person.viewer.find(window, Role::Row, "9, Ana").is_some(),
            "{}",
            person.all_seen(window)
        );
    });
}

#[test]
fn a_tree_is_walked() {
    let source = program(
        r#"
    ListaJerarquica("arbol")
    Establecer("arbol", "datos", [["a", NULO, "Animales"], ["g", "a", "Gato"], ["p", "a", "Perro"], ["r", NULO, "Rocas"]])
    Anexar("c", "arbol")"#,
        &[
            ("arbol", "seleccion_cambiada"),
            ("arbol", "expansion_cambiada"),
            ("arbol", "elemento_activado"),
        ],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::TreeItem, "Animales");
        press(
            person,
            window,
            &[Key::ArrowRight, Key::ArrowRight, Key::ArrowDown, Key::Enter],
        );
        person.expect("arbol a\narbol [\"a\"]\narbol g\narbol p\narbol p Perro\n");
        press(person, window, &[Key::ArrowLeft, Key::ArrowLeft]);
        person.expect_written("arbol a\narbol []\n");
        assert!(person.viewer.find(window, Role::TreeItem, "Gato").is_none());
        person.viewer.double_click(window, Role::TreeItem, "Rocas");
        person.expect_written("arbol r\narbol r Rocas\n");
    });
}

#[test]
fn sections_open_and_close() {
    let source = program(
        r#"
    Pestanas("paginas")
    Etiqueta("p1", "Primera página")
    Etiqueta("p2", "Segunda página")
    AgregarSeccion("paginas", "Uno", "p1")
    AgregarSeccion("paginas", "Dos", "p2")
    Acordeon("acordeon")
    Etiqueta("a1", "Dentro de A")
    Etiqueta("a2", "Dentro de B")
    AgregarSeccion("acordeon", "A", "a1")
    AgregarSeccion("acordeon", "B", "a2")
    Expandible("mas", "Más")
    Etiqueta("m1", "Dentro de más")
    Contener("mas", "m1")
    Anexar("c", "paginas")
    Anexar("c", "acordeon")
    Anexar("c", "mas")"#,
        &[
            ("paginas", "seleccion_cambiada"),
            ("acordeon", "seleccion_cambiada"),
            ("mas", "alternado"),
        ],
    );

    use_window(&source, |person, window| {
        person.expect_seen(window, Role::Label, "Primera página");
        person.click(window, Role::Tab, "Dos");
        person.expect_seen(window, Role::Label, "Segunda página");
        press(person, window, &[Key::ArrowLeft]);
        person.expect("paginas 1\npaginas 0\n");
        person.click(window, Role::Button, "B");
        person.expect_seen(window, Role::Label, "Dentro de B");
        person.click(window, Role::Button, "B");
        person.click(window, Role::Button, "Más");
        person.expect_seen(window, Role::Label, "Dentro de más");
        person.expect("paginas 1\npaginas 0\nacordeon 1\nacordeon -1\nmas VERDAD\n");
    });
}

#[test]
fn menus_are_used() {
    let source = program(
        r#"
    BarraMenu("barra")
    Menu("archivo", "Archivo", ["Nuevo", "Abrir"])
    Menu("ver", "Ver", ["Zoom"])
    Anexar("barra", "archivo")
    Anexar("barra", "ver")
    MigasPan("migas", ["Inicio", "Curso", "Tema"])
    Etiqueta("texto", "Pulsa aquí")
    MenuContextual("menu", "texto", ["Copiar todo"])
    CampoEntrada("campo")
    Anexar("c", "barra")
    Anexar("c", "migas")
    Anexar("c", "texto")
    Anexar("c", "campo")"#,
        &[
            ("archivo", "opcion_activada"),
            ("ver", "opcion_activada"),
            ("migas", "elemento_activado"),
            ("menu", "opcion_activada"),
        ],
    );

    use_window(&source, |person, window| {
        person.click(window, Role::MenuItem, "Archivo");
        person.click(window, Role::MenuItem, "Abrir");
        person.expect("archivo 1 Abrir\n");
        // Con las flechas se pasa de un menú a otro.
        press(
            person,
            window,
            &[Key::Enter, Key::ArrowRight, Key::ArrowDown, Key::Enter],
        );
        person.expect("archivo 1 Abrir\nver 0 Zoom\n");
        person.click(window, Role::Link, "Curso");
        person.expect("archivo 1 Abrir\nver 0 Zoom\nmigas 1 Curso\n");

        let text = area(person, window, Role::Label, "Pulsa aquí").center();

        person
            .viewer
            .click_at(window, text, PointerButton::Secondary);
        person.click(window, Role::MenuItem, "Copiar todo");
        person.expect_written("menu 0 Copiar todo\n");

        // Un campo tiene sus opciones de edición.
        let field = person
            .viewer
            .seen(window)
            .iter()
            .find(|seen| seen.role == Role::TextInput)
            .expect("está el campo")
            .area
            .center();

        person
            .viewer
            .click_at(window, field, PointerButton::Secondary);
        person.expect_seen(window, Role::MenuItem, "Pegar");
        press(person, window, &[Key::Escape]);
        assert!(
            person
                .viewer
                .find(window, Role::MenuItem, "Pegar")
                .is_none()
        );
    });
}

#[test]
fn the_program_decides() {
    let source = r#"incluir "clrs.lib.gui"

intentos = [0]

AlCerrar(id)
    intentos[0] = intentos[0] + 1
    escribir "cerrar", intentos[0]
    retornar intentos[0] < 2

AlEscribir(id, tecla, codigo, modificadores)
    escribir tecla, modificadores
    retornar tecla == "space"

AlCambiar(id, texto)
    escribir "texto", texto

AlPulsar(id)
    respuesta = ElegirAlerta("alerta", "v")
    escribir "respuesta", respuesta

Principal()
    Ventana("v", "Prueba")
    Caja("c", "vertical", 8)
    Contener("v", "c")
    AreaTexto("notas")
    Boton("borrar", "Borrar")
    DialogoAlerta("alerta", "¿Borrar?")
    Establecer("alerta", "botones", ["No", "Sí"])
    Establecer("alerta", "boton_cancelar", 0)
    Anexar("c", "notas")
    Anexar("c", "borrar")
    Conectar("notas", "tecla_presionada", AlEscribir)
    Conectar("notas", "cambio", AlCambiar)
    Conectar("borrar", "clic", AlPulsar)
    Conectar("v", "cerrar", AlCerrar)
    Mostrar("v")
    Enfocar("notas")
"#;

    let written = use_window(source, |person, window| {
        // El espacio lo impide el programa.
        person.viewer.write(window, "a ñ");
        person.expect("a []\ntexto a\nspace []\nntilde []\ntexto añ\n");

        person.click(window, Role::Button, "Borrar");

        let alert = person.window("¿Borrar?");

        // Mientras se ve, la ventana de debajo no responde.
        person.viewer.click(window, Role::Button, "Borrar");
        person.click(alert, Role::Button, "Sí");
        person.expect_written("respuesta 1\n");
        person.click(window, Role::Button, "Borrar");

        let alert = person.window("¿Borrar?");

        press(person, alert, &[Key::Escape]);
        person.expect_written("respuesta 1\nrespuesta 0\n");
        // La primera vez no se deja cerrar.
        person.viewer.close(window);
        person.expect_written("cerrar 1\n");
        assert!(person.viewer.subjects().contains(&window));
    });

    assert!(written.ends_with("cerrar 1\ncerrar 2\n"), "{written}");
}

#[test]
fn a_dialog_blocks_its_window() {
    let source = r#"incluir "clrs.lib.gui"

Abrir(id)
    Mostrar("d")

Aceptar(id)
    escribir Obtener("nombre", "texto")
    Cerrar("d")

AlCerrar(id)
    escribir "cerrado"

Principal()
    Ventana("v", "Prueba")
    Boton("abrir", "Abrir")
    Contener("v", "abrir")
    Dialogo("d", "Datos", "v")
    Caja("c", "vertical", 8)
    CampoEntrada("nombre")
    Establecer("nombre", "marcador", "Nombre")
    Boton("aceptar", "Aceptar")
    Anexar("c", "nombre")
    Anexar("c", "aceptar")
    Contener("d", "c")
    Conectar("abrir", "clic", Abrir)
    Conectar("aceptar", "clic", Aceptar)
    Conectar("d", "cerrar", AlCerrar)
    Mostrar("v")
"#;

    use_window(source, |person, window| {
        person.click(window, Role::Button, "Abrir");

        let dialog = person.window("Datos");

        person.viewer.write(dialog, "Ana");
        person.click(dialog, Role::Button, "Aceptar");
        person.expect("Ana\ncerrado\n");
        assert_eq!(person.viewer.window("Datos"), None);
        // Se vuelve a abrir como estaba, y `Escape` también lo cierra.
        person.click(window, Role::Button, "Abrir");

        let dialog = person.window("Datos");

        person.expect_seen(dialog, Role::TextInput, "Nombre");
        press(person, dialog, &[Key::Escape]);
        person.expect("Ana\ncerrado\ncerrado\n");
    });
}

#[test]
fn files_are_chosen() {
    let source = r#"incluir "clrs.lib.gui"

Principal()
    DialogoArchivo("f")
    escribir AbrirArchivo("f", NULO)
    escribir AbrirArchivos("f", NULO)
    escribir GuardarArchivo("f", NULO)
    escribir ElegirCarpeta("f", NULO)
"#;
    let played = play(source, |person| {
        for answer in [
            Some(&["uno.txt"][..]),
            Some(&["uno.txt", "dos.txt"][..]),
            None,
            Some(&["carpeta"][..]),
        ] {
            assert!(
                person
                    .viewer
                    .until(LIMIT, |viewer| viewer.is_asking_for_files())
            );
            person.viewer.answer_files(answer);
        }
    });

    assert_eq!(played.error, None);
    assert_eq!(
        played.output,
        "uno.txt\n[\"uno.txt\", \"dos.txt\"]\nNULO\ncarpeta\n"
    );
}

#[test]
fn content_is_scrolled() {
    let source = program(
        r#"
    ContenedorDesplazable("zona")
    Establecer("zona", "alto_contenido_maximo", 100)
    Caja("dentro", "vertical", 4)
    Contener("zona", "dentro")
    para i = 1 hasta 20
        nombre = "e" + i
        Etiqueta(nombre, "Línea " + i)
        Anexar("dentro", nombre)
    Anexar("c", "zona")"#,
        &[("zona", "borde_alcanzado"), ("zona", "borde_excedido")],
    );

    use_window(&source, |person, window| {
        let zone = area(person, window, Role::ScrollView, "zona").center();

        person.viewer.scroll(window, zone, -100.0);
        person.expect("zona abajo\n");
        // En el borde, seguir girando la rueda lo pasa.
        person.viewer.scroll(window, zone, -1.0);
        person.expect("zona abajo\nzona abajo\n");
        person.viewer.scroll(window, zone, 100.0);
        person.expect_written("zona arriba\n");
    });
}
