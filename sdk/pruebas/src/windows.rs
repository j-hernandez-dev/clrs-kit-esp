//! Usa las ventanas de un programa siguiendo un guion, y guarda imágenes de ellas. Sirve para verlas sin abrirlas.

use std::fs;
use std::io;
use std::panic::{self, AssertUnwindSafe};
use std::path::Path;
use std::process::ExitCode;
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use clrs_vm::{Console, Environment};
use ventanas::Subject;
use ventanas::egui::accesskit::Role;
use ventanas::egui::{Key, Modifiers, PointerButton, pos2};
use ventanas::offscreen::{Offscreen, Picture, Viewer};

/// Lo más que se espera a que el programa haga algo.
const LIMIT: Duration = Duration::from_secs(5);

/// Lo que escribe el programa se muestra mientras tanto.
struct Printer;

impl Console for Printer {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        println!("  {line}");
        Ok(())
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(None)
    }
}

/// Sigue un guion con las ventanas de un programa. Las imágenes van a una carpeta.
pub fn follow_script(path: &str, script: &str, folder: &str) -> Result<ExitCode, String> {
    let program = crate::execution::compile_file(path, clrsc::CompileOptions::default())?;
    let script = fs::read_to_string(script).map_err(|error| format!("{script}: {error}"))?;
    let screen = Offscreen::default();

    fs::create_dir_all(folder).map_err(|error| format!("{folder}: {error}"))?;
    thread::scope(|scope| {
        let running = scope.spawn(|| {
            let mut console = Printer;
            let result = clrs_vm::run(
                &program,
                Environment {
                    screen: Some(&screen),
                    folder: Path::new(path).parent().map(Path::to_path_buf),
                    ..Environment::new(&mut console)
                },
            );

            match result {
                Ok(_) => ExitCode::SUCCESS,
                Err(error) => {
                    println!("{}", error.report(&program));
                    ExitCode::from(error.exit_code())
                }
            }
        });
        let mut problem = None;

        if let Some(mut viewer) = screen.viewer(LIMIT) {
            for (number, line) in script.lines().enumerate() {
                let words = words(line);
                let words: Vec<_> = words.iter().map(String::as_str).collect();

                if words.is_empty() || line.starts_with('#') {
                    continue;
                }
                // El programa tiene tiempo de atender lo anterior.
                thread::sleep(Duration::from_millis(10));
                viewer.look();
                if let Err(error) = follow(&mut viewer, &words, Path::new(folder)) {
                    problem = Some(format!("línea {}: {error}", number + 1));
                    break;
                }
            }
            // Al terminar, se cierra lo que quede abierto.
            for _ in 0..50 {
                if screen.is_closed() {
                    break;
                }
                for subject in viewer.subjects().into_iter().rev() {
                    viewer.close(subject);
                }
                thread::sleep(Duration::from_millis(5));
            }
        }
        if !running.is_finished() && !screen.is_closed() {
            println!(
                "{}",
                problem.unwrap_or_else(|| "el programa sigue".to_owned())
            );
            std::process::exit(1);
        }

        let code = running.join().map_err(|_| "el programa falló".to_owned())?;

        problem.map_or(Ok(code), Err)
    })
}

/// Las palabras de una orden. Las que tienen espacios van entre comillas.
fn words(line: &str) -> Vec<String> {
    let mut words = Vec::new();

    for (place, part) in line.split('"').enumerate() {
        if place % 2 == 1 {
            words.push(part.to_owned());
        } else {
            words.extend(part.split_whitespace().map(str::to_owned));
        }
    }
    words
}

fn number(text: &str) -> Result<f32, String> {
    text.parse()
        .map_err(|_| format!("«{text}» no es un número"))
}

fn role(name: &str) -> Result<Role, String> {
    // Los papeles se llaman como en AccessKit.
    ROLES
        .iter()
        .copied()
        .find(|role| format!("{role:?}") == name)
        .ok_or_else(|| format!("no hay ningún papel «{name}»"))
}

const ROLES: [Role; 30] = [
    Role::Button,
    Role::CheckBox,
    Role::RadioButton,
    Role::Switch,
    Role::Link,
    Role::Label,
    Role::Heading,
    Role::TextInput,
    Role::PasswordInput,
    Role::MultilineTextInput,
    Role::SpinButton,
    Role::Slider,
    Role::ScrollBar,
    Role::ComboBox,
    Role::EditableComboBox,
    Role::ListBoxOption,
    Role::Row,
    Role::GridCell,
    Role::ColumnHeader,
    Role::TreeItem,
    Role::MenuItem,
    Role::Tab,
    Role::Image,
    Role::ProgressIndicator,
    Role::Tooltip,
    Role::ScrollView,
    Role::Group,
    Role::ColorWell,
    Role::Meter,
    Role::Status,
];

const KEYS: [(&str, Key); 18] = [
    ("Enter", Key::Enter),
    ("Escape", Key::Escape),
    ("Tab", Key::Tab),
    ("Espacio", Key::Space),
    ("Arriba", Key::ArrowUp),
    ("Abajo", Key::ArrowDown),
    ("Izquierda", Key::ArrowLeft),
    ("Derecha", Key::ArrowRight),
    ("Inicio", Key::Home),
    ("Fin", Key::End),
    ("RePág", Key::PageUp),
    ("AvPág", Key::PageDown),
    ("Suprimir", Key::Delete),
    ("Retroceso", Key::Backspace),
    ("F10", Key::F10),
    ("A", Key::A),
    ("S", Key::S),
    ("Z", Key::Z),
];

fn follow(viewer: &mut Viewer, words: &[&str], folder: &Path) -> Result<(), String> {
    // Las órdenes se hacen en la ventana de encima, si no se dice otra.
    let (subject, words) = match words {
        ["en", title, rest @ ..] => {
            let title = (*title).to_owned();

            if !viewer.until(LIMIT, |viewer| viewer.window(&title).is_some()) {
                return Err(format!("no se ve la ventana «{title}»"));
            }
            (viewer.window(&title), rest)
        }
        _ => {
            viewer.until(LIMIT, |viewer| !viewer.subjects().is_empty());
            (viewer.subjects().last().copied(), words)
        }
    };
    let subject: Subject = subject.ok_or("no hay ninguna ventana")?;
    let missing = |role: &str, name: &str| format!("no se ve {role} «{name}»");

    match *words {
        ["imagen", name] => {
            let picture = viewer.picture(subject).ok_or("no hay imagen")?;

            picture.save(&folder.join(format!("{name}.png")))?;
        }
        ["juntas", name] => {
            let pictures: Vec<_> = viewer
                .subjects()
                .into_iter()
                .filter_map(|subject| viewer.picture(subject))
                .collect();

            Picture::beside(&pictures).save(&folder.join(format!("{name}.png")))?;
        }
        ["ver"] => {
            for seen in viewer.seen(subject) {
                println!("{seen}");
            }
        }
        ["clic", own, name] => {
            if !viewer.click(subject, role(own)?, name) {
                return Err(missing(own, name));
            }
        }
        ["doble", own, name] => {
            if !viewer.double_click(subject, role(own)?, name) {
                return Err(missing(own, name));
            }
        }
        ["derecho", own, name] => {
            let place = viewer
                .find(subject, role(own)?, name)
                .map(|seen| seen.area.center())
                .ok_or_else(|| missing(own, name))?;

            viewer.click_at(subject, place, PointerButton::Secondary);
        }
        ["señalar", own, name] => {
            let place = viewer
                .find(subject, role(own)?, name)
                .map(|seen| seen.area.center())
                .ok_or_else(|| missing(own, name))?;

            viewer.point(subject, place);
        }
        ["punto", x, y] => {
            viewer.click_at(
                subject,
                pos2(number(x)?, number(y)?),
                PointerButton::Primary,
            );
        }
        ["arrastrar", x, y, to_x, to_y] => viewer.drag(
            subject,
            pos2(number(x)?, number(y)?),
            pos2(number(to_x)?, number(to_y)?),
        ),
        ["rueda", x, y, lines] => {
            viewer.scroll(subject, pos2(number(x)?, number(y)?), number(lines)?);
        }
        ["tecla", names] => {
            let mut modifiers = Modifiers::NONE;

            for name in names.split('+') {
                match name {
                    "Ctrl" => modifiers |= Modifiers::CTRL | Modifiers::COMMAND,
                    "Mayús" => modifiers |= Modifiers::SHIFT,
                    "Alt" => modifiers |= Modifiers::ALT,
                    _ => {
                        let key = KEYS
                            .iter()
                            .find(|(own, _)| *own == name)
                            .map(|(_, key)| *key)
                            .ok_or_else(|| format!("no hay ninguna tecla «{name}»"))?;

                        viewer.press(subject, key, modifiers);
                    }
                }
            }
        }
        ["escribir", text] => viewer.write(subject, text),
        ["medir", width, height] => viewer.resize(subject, [number(width)?, number(height)?]),
        ["esperar", seconds] => viewer.wait(f64::from(number(seconds)?)),
        ["oscuro"] => viewer.is_dark = true,
        ["claro"] => viewer.is_dark = false,
        ["cerrar"] => viewer.close(subject),
        ["archivos"] => {
            viewer
                .answer_files(None)
                .ok_or("no hay ningún diálogo de archivos")?;
        }
        ["archivos", ref paths @ ..] => {
            viewer
                .answer_files(Some(paths))
                .ok_or("no hay ningún diálogo de archivos")?;
        }
        _ => return Err(format!("no se entiende «{}»", words.join(" "))),
    }
    Ok(())
}

/// Lo que hizo un programa con ventanas.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Played {
    /// Lo que escribió.
    pub output: String,
    /// El error con el que se detuvo, si hubo alguno.
    pub error: Option<String>,
}

/// Una consola que guarda lo que se escribe. La persona puede leerlo mientras tanto.
struct Shared<'a>(&'a Mutex<String>);

impl Console for Shared<'_> {
    fn write_line(&mut self, line: &str) -> io::Result<()> {
        let mut written = self.0.lock().unwrap_or_else(PoisonError::into_inner);

        written.push_str(line);
        written.push('\n');
        Ok(())
    }

    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(None)
    }
}

/// Quien usa las ventanas de un programa mientras se ejecuta.
pub struct Person<'a> {
    /// Lo que ve y con lo que lo usa.
    pub viewer: Viewer,
    written: &'a Mutex<String>,
}

impl Person<'_> {
    /// Espera a que se vea la ventana con ese título.
    ///
    /// # Panics
    ///
    /// Si no se ve.
    pub fn window(&mut self, title: &str) -> Subject {
        assert!(
            self.viewer
                .until(LIMIT, |viewer| viewer.window(title).is_some()),
            "no se ve la ventana «{title}»"
        );
        self.viewer.window(title).expect("se acaba de ver")
    }

    /// Lo que escribió el programa hasta ahora.
    #[must_use]
    pub fn written(&self) -> String {
        self.written
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// Espera a que el programa haya escrito eso.
    ///
    /// # Panics
    ///
    /// Si escribe otra cosa.
    pub fn expect(&mut self, text: &str) {
        let written = self.written;
        let read = || {
            written
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
        };

        if !self.viewer.until(LIMIT, |_| read() == text) {
            assert_eq!(read(), text);
        }
    }

    /// Espera a que lo que escribe el programa contenga eso.
    ///
    /// # Panics
    ///
    /// Si no lo escribe.
    pub fn expect_written(&mut self, text: &str) {
        let written = self.written;
        let read = || {
            written
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
        };

        assert!(
            self.viewer.until(LIMIT, |_| read().contains(text)),
            "no se escribió «{text}», sino «{}»",
            read()
        );
    }

    /// Espera a que se vea algo.
    ///
    /// # Panics
    ///
    /// Si no se ve.
    pub fn expect_seen(&mut self, subject: Subject, role: Role, name: &str) {
        assert!(
            self.viewer
                .until(LIMIT, |viewer| viewer.find(subject, role, name).is_some()),
            "no se ve {role:?} «{name}», sino:\n{}",
            self.all_seen(subject)
        );
    }

    /// Pulsa algo, cuando se vea.
    pub fn click(&mut self, subject: Subject, role: Role, name: &str) {
        self.expect_seen(subject, role, name);
        self.viewer.click(subject, role, name);
    }

    /// Una imagen con todas las ventanas, una al lado de otra.
    #[must_use]
    pub fn picture(&mut self) -> Picture {
        self.viewer.look();

        let pictures: Vec<_> = self
            .viewer
            .subjects()
            .into_iter()
            .filter_map(|subject| self.viewer.picture(subject))
            .collect();

        Picture::beside(&pictures)
    }

    /// Todo lo que se ve en una ventana.
    #[must_use]
    pub fn all_seen(&self, subject: Subject) -> String {
        self.viewer
            .seen(subject)
            .iter()
            .map(|seen| format!("{seen}\n"))
            .collect()
    }
}

/// Ejecuta un programa mientras alguien usa sus ventanas. Al terminar, tienen que estar cerradas.
///
/// # Panics
///
/// Si el programa tiene errores, no abre ninguna ventana o no termina.
pub fn play(source: &str, act: impl FnOnce(&mut Person<'_>)) -> Played {
    play_in(None, source, act)
}

/// Lo mismo, con los archivos de una carpeta a mano.
///
/// # Panics
///
/// Si el programa tiene errores, no abre ninguna ventana o no termina.
pub fn play_in(folder: Option<&Path>, source: &str, act: impl FnOnce(&mut Person<'_>)) -> Played {
    let program = clrsc::compile(
        "/programa.clrs",
        source,
        &crate::Files(&[]),
        clrsc::CompileOptions::default(),
    )
    .expect("el programa no tiene errores");
    let screen = Offscreen::default();
    let written = Mutex::new(String::new());
    let error = thread::scope(|scope| {
        let running = scope.spawn(|| {
            let mut console = Shared(&written);

            clrs_vm::run(
                &program,
                Environment {
                    screen: Some(&screen),
                    folder: folder.map(Path::to_path_buf),
                    ..Environment::new(&mut console)
                },
            )
            .err()
            .map(|error| error.message)
        });
        let mut person = Person {
            viewer: screen.viewer(LIMIT).expect("el programa abre su pantalla"),
            written: &written,
        };

        // Pase lo que pase, lo que quede abierto se cierra: si no, el programa no terminaría.
        let result = panic::catch_unwind(AssertUnwindSafe(|| act(&mut person)));
        let start = Instant::now();

        while !running.is_finished() {
            if start.elapsed() > LIMIT {
                eprintln!("el programa no termina al cerrar sus ventanas");
                std::process::exit(101);
            }
            for subject in person.viewer.subjects().into_iter().rev() {
                person.viewer.close(subject);
            }
            thread::sleep(Duration::from_millis(2));
        }

        let error = running.join().expect("el programa no falla");

        if let Err(problem) = result {
            panic::resume_unwind(problem);
        }
        error
    });

    Played {
        output: written.into_inner().unwrap_or_else(PoisonError::into_inner),
        error,
    }
}
