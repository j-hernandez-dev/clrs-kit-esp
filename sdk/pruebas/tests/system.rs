//! Abre ventanas de verdad en el escritorio.
//!
//! No se hace con las demás pruebas, porque molestaría a quien usa el equipo. En GitHub sí, en los dos sistemas:
//! `cargo test -p pruebas --test system -- --ignored`.

use std::sync::{Arc, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use clrs_vm::gui::{Screen, Shared};
use clrs_vm::{Console, Environment};
use ventanas::SystemScreen;

/// Lo más que se espera a que ocurra algo. Un equipo de GitHub no tiene tarjeta gráfica y tarda.
const LIMIT: Duration = Duration::from_secs(40);

struct NoFiles;

impl clrsc::Sources for NoFiles {
    fn find(&self, _path: &str) -> Option<String> {
        None
    }

    fn read(&self, _path: &str) -> std::io::Result<String> {
        Err(std::io::ErrorKind::NotFound.into())
    }
}

/// La pantalla, y por dónde usar lo que hay en ella como lo haría una persona.
#[derive(Default)]
struct Watched {
    system: SystemScreen,
    shared: OnceLock<Arc<Shared>>,
}

impl Screen for Watched {
    fn open(&self, shared: &Arc<Shared>) -> Result<(), String> {
        self.system.open(shared)?;
        self.shared.get_or_init(|| Arc::clone(shared));
        Ok(())
    }

    fn refresh(&self) {
        self.system.refresh();
    }

    fn close(&self) {
        self.system.close();
    }
}

#[derive(Default)]
struct Written(String);

impl Console for Written {
    fn write_line(&mut self, line: &str) -> std::io::Result<()> {
        println!("{line}");
        self.0 += line;
        self.0 += "\n";
        Ok(())
    }

    fn read_line(&mut self) -> std::io::Result<Option<String>> {
        Ok(None)
    }
}

fn wait_until(is_met: impl Fn() -> bool) {
    let start = Instant::now();

    while !is_met() {
        assert!(start.elapsed() < LIMIT, "no ocurrió a tiempo");
        thread::sleep(Duration::from_millis(5));
    }
}

/// Ejecuta un programa con sus ventanas en la pantalla. Da lo que escribe y su error.
fn run(source: &str, act: impl FnOnce(&Shared)) -> (String, Option<String>) {
    let program = clrsc::compile(
        "/programa.clrs",
        source,
        &NoFiles,
        clrsc::CompileOptions::default(),
    )
    .expect("el programa no tiene errores");
    let screen = Watched::default();
    let mut written = Written::default();
    let error = thread::scope(|scope| {
        let running = scope.spawn(|| {
            clrs_vm::run(
                &program,
                Environment {
                    screen: Some(&screen),
                    today: ventanas::today(),
                    ..Environment::new(&mut written)
                },
            )
            .err()
            .map(|error| error.message)
        });

        wait_until(|| screen.shared.get().is_some() || running.is_finished());
        if let Some(shared) = screen.shared.get() {
            act(shared);
        }
        running.join().expect("el programa no falla")
    });

    (written.0, error)
}

#[test]
#[ignore = "abre ventanas de verdad"]
fn windows_open_and_close() {
    let start = Instant::now();
    // Dos programas seguidos en el mismo proceso, que comparten el hilo de las ventanas.
    let (output, error) = run(include_str!("../ventanas/inventario.clrs"), |_| {});

    assert_eq!(error, None);
    assert!(!output.contains(" mal "), "{output}");
    assert!(output.contains("cerrar ventana con"), "{output}");

    let (output, error) = run(
        include_str!("../ventanas/primera-interfaz.clrs"),
        |shared| {
            let find = |id: &str| shared.lock().find(id);

            wait_until(|| {
                find("principal").is_some_and(|window| shared.lock().at(window).look.is_visible)
            });
            println!("ventana a los {} ms", start.elapsed().as_millis());
            // Se deja ver un momento antes de usarla.
            thread::sleep(Duration::from_millis(500));

            let button = find("saludar").expect("está el botón");
            let window = find("principal").expect("está la ventana");

            shared.lock().press(button, false);
            shared.wake();
            thread::sleep(Duration::from_millis(300));
            shared.lock().ask_to_close(window);
            shared.wake();
        },
    );

    assert_eq!(error, None);
    assert_eq!(output, "¡Hola, clase!\n");
}
