//! Los ejecutables que crea `clrs exportar`.

mod support;

use std::env::consts::EXE_SUFFIX;
use std::process::Command;

use support::{Folder, clrs, run, text};

/// Exporta un programa. Da cómo se llama su ejecutable.
fn export(folder: &Folder, source: &str) -> String {
    folder.write("programa.clrs", source);

    let output = run(
        clrs(&["exportar", "programa.clrs"]).current_dir(folder.path()),
        "",
    );
    let name = format!("programa{EXE_SUFFIX}");

    assert!(output.status.success(), "{}", text(&output.stderr));
    assert!(text(&output.stdout).starts_with(&format!("✓ Se creó {name} (")));
    name
}

/// Lo mueve solo a otra carpeta, y lo prepara para ejecutarlo sin nada de lo que hay en el equipo.
fn alone(folder: &Folder, name: &str) -> (Folder, Command) {
    let other = Folder::new();
    let place = other.path().join(format!("de prueba ñ{EXE_SUFFIX}"));

    std::fs::copy(folder.path().join(name), &place).expect("se puede copiar");

    let mut command = Command::new(&place);

    command.env_clear().current_dir(other.path());
    (other, command)
}

#[test]
fn an_executable_works_alone() {
    let folder = Folder::new();

    folder.write("lib/util.clrs", "Doble(n)\n    retornar n * 2\n");

    let name = export(
        &folder,
        "incluir \"clrs.lib.std\"\nincluir \"./lib/util.clrs\"\nx = 0\nleer x\nescribir \"ñandú\", Doble(x)\nLanzarError(\"fin\")\n",
    );
    let (_other, mut command) = alone(&folder, &name);
    let output = run(&mut command, "21\n");

    // Sin encabezados: sólo lo que escribe el programa, y su error.
    assert_eq!(text(&output.stdout), "> ñandú 42\n");
    assert!(
        text(&output.stderr).starts_with("✕ Error de ejecución\n\n"),
        "{}",
        text(&output.stderr)
    );
    assert_eq!(output.status.code(), Some(70));
    // No dice en qué carpeta se hizo.
    assert!(!text(&folder.read(&name)).contains(&*folder.path().to_string_lossy()));
}

#[test]
fn an_executable_carries_its_notices() {
    let folder = Folder::new();
    let name = export(&folder, "escribir 1\n");
    let (_other, mut command) = alone(&folder, &name);
    let output = run(command.arg("--licencias"), "");
    let notices = text(&output.stdout);

    assert!(output.status.success());
    for owner in [
        "CLRS SDK",
        "fdlibm",
        "Unicode",
        "Biblioteca estándar de Rust",
    ] {
        assert!(notices.contains(&format!("\n{owner}\n")), "falta {owner}");
    }
    // Lo que no lleva no se nombra.
    assert!(!notices.contains("egui"));

    let all = text(&run(&mut clrs(&["--licencias"]), "").stdout);

    for owner in [
        "Letra Inter",
        "Letra Hack",
        "egui ",
        "winit ",
        "wayland-client ",
        "zbus ",
    ] {
        assert!(all.contains(owner), "falta {owner}");
    }
    assert!(!all.contains("GENERAL PUBLIC LICENSE"));
}

#[test]
fn only_a_program_with_windows_carries_them() {
    let folder = Folder::new();
    // Su letra. El tamaño no sirve: sin optimizar, en Linux llevan además sus datos de depuración.
    let font = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../ventanas/letras/Inter.ttf"
    ))
    .expect("está la letra");
    let piece = &font[font.len() / 2..][..256];
    let has_font = |source: &str| {
        folder
            .read(&export(&folder, source))
            .windows(piece.len())
            .any(|bytes| bytes == piece)
    };

    assert!(!has_font("escribir 1\n"));
    assert!(has_font(
        "incluir \"clrs.lib.gui\"\nEtiqueta(\"a\", \"b\")\n"
    ));
}

#[test]
fn a_base_alone_explains_itself() {
    for base in [
        env!("CARGO_BIN_EXE_clrs-consola"),
        env!("CARGO_BIN_EXE_clrs-ventanas"),
    ] {
        let output = run(&mut Command::new(base), "");

        assert_eq!(output.status.code(), Some(2));
        assert!(text(&output.stderr).contains("no lleva ningún programa"));
    }
}

#[cfg(unix)]
#[test]
fn an_executable_can_be_run() {
    use std::os::unix::fs::PermissionsExt;

    let folder = Folder::new();
    let name = export(&folder, "escribir 1\n");
    let mode = std::fs::metadata(folder.path().join(name))
        .expect("existe")
        .permissions()
        .mode();

    assert_eq!(mode & 0o777, 0o755);
}

#[cfg(windows)]
mod in_windows {
    use super::*;

    /// Un ejecutable de Windows.
    struct Executable(Vec<u8>);

    impl Executable {
        fn number(&self, at: usize) -> usize {
            u32::from_le_bytes(self.0[at..at + 4].try_into().unwrap()) as usize
        }

        fn short(&self, at: usize) -> usize {
            usize::from(u16::from_le_bytes([self.0[at], self.0[at + 1]]))
        }

        fn header(&self) -> usize {
            self.number(0x3C)
        }

        /// Si se le abre una consola.
        fn has_console(&self) -> bool {
            self.short(self.header() + 24 + 68) == 3
        }

        /// En qué lugar del archivo está una dirección.
        fn place(&self, address: usize) -> usize {
            let sections = self.header() + 24 + self.short(self.header() + 20);

            (0..self.short(self.header() + 6))
                .map(|index| sections + 40 * index)
                .find_map(|section| {
                    let start = self.number(section + 12);
                    let size = self.number(section + 8).max(self.number(section + 16));

                    (start..start + size)
                        .contains(&address)
                        .then(|| address - start + self.number(section + 20))
                })
                .expect("la dirección está en una sección")
        }

        /// Las bibliotecas que necesita, también las que sólo carga al usarlas.
        fn libraries(&self) -> Vec<String> {
            // La tabla, lo que ocupa cada una y dónde está su nombre.
            [(1, 20, 12), (13, 32, 4)]
                .into_iter()
                .filter_map(|(table, size, name)| {
                    let address = self.number(self.header() + 24 + 112 + 8 * table);

                    (address > 0).then(|| (self.place(address), size, name))
                })
                .flat_map(|(start, size, name)| {
                    (0..)
                        .map(move |index| self.number(start + size * index + name))
                        .take_while(|&address| address > 0)
                })
                .map(|address| {
                    let start = self.place(address);
                    let length = self.0[start..].iter().position(|&byte| byte == 0).unwrap();

                    String::from_utf8_lossy(&self.0[start..start + length]).to_lowercase()
                })
                .collect()
        }
    }

    #[test]
    fn nothing_has_to_be_installed() {
        // Las que trae cualquier Windows 10 u 11. Las de Visual C++ no están: hay que instalarlas.
        const OWN: [&str; 21] = [
            "advapi32.dll",
            "api-ms-win-core-synch-l1-2-0.dll",
            "api-ms-win-core-winrt-error-l1-1-0.dll",
            "bcryptprimitives.dll",
            "combase.dll",
            "dwmapi.dll",
            "dwrite.dll",
            "dxgi.dll",
            "gdi32.dll",
            "imm32.dll",
            "kernel32.dll",
            "ntdll.dll",
            "ole32.dll",
            "oleaut32.dll",
            "opengl32.dll",
            "setupapi.dll",
            "shell32.dll",
            "shlwapi.dll",
            "uiautomationcore.dll",
            "user32.dll",
            "uxtheme.dll",
        ];
        // La red, por la que se conectan los dos procesos del depurador. Un programa exportado no la usa.
        const NETWORK: &str = "ws2_32.dll";

        for (path, is_networked) in [
            (env!("CARGO_BIN_EXE_clrs"), true),
            (env!("CARGO_BIN_EXE_clrs-consola"), false),
            (env!("CARGO_BIN_EXE_clrs-ventanas"), false),
        ] {
            let libraries = Executable(std::fs::read(path).unwrap()).libraries();

            assert!(libraries.contains(&"kernel32.dll".to_owned()));
            for library in libraries {
                assert!(
                    OWN.contains(&library.as_str()) || (is_networked && library == NETWORK),
                    "{path} necesita {library}"
                );
            }
        }
    }

    #[test]
    fn a_console_only_opens_if_it_is_needed() {
        let folder = Folder::new();
        let gui = "incluir \"clrs.lib.gui\"\nEtiqueta(\"a\", \"b\")\n";

        for (source, has_console) in [
            ("escribir 1\n".to_owned(), true),
            (gui.to_owned(), false),
            (format!("{gui}escribir 1\n"), false),
            // Hay que poder escribir lo que pide.
            (format!("{gui}x = 0\nleer x\n"), true),
        ] {
            let name = export(&folder, &source);

            assert_eq!(
                Executable(folder.read(&name)).has_console(),
                has_console,
                "{source}"
            );
        }
    }
}

/// Abre ventanas de verdad, así que sólo se ejecuta en GitHub o al pedirlo.
#[test]
#[ignore = "abre ventanas de verdad"]
fn an_executable_with_windows_works_alone() {
    let folder = Folder::new();
    let name = export(
        &folder,
        "incluir \"clrs.lib.gui\"\nPrincipal()\n    Ventana(\"v\", \"Exportado\")\n    Etiqueta(\"e\", \"Hola\")\n    \
         Contener(\"v\", \"e\")\n    Mostrar(\"v\")\n    escribir \"abierta\"\n    Cerrar(\"v\")\n    escribir \"cerrada\"\n",
    );
    let other = Folder::new();
    let place = other.path().join(&name);

    std::fs::copy(folder.path().join(&name), &place).expect("se puede copiar");

    let output = run(&mut Command::new(place), "");

    assert_eq!(text(&output.stderr), "");
    assert_eq!(text(&output.stdout), "abierta\ncerrada\n");
    assert!(output.status.success());
}
