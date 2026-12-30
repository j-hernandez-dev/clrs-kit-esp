//! Los guiones que instalan y quitan el SDK en Linux, con unos programas de mentira y en una carpeta de trabajo.
#![cfg(target_os = "linux")]

use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::{env, fs};

/// La casa de una persona, y el paquete que descargó.
struct Home(PathBuf);

impl Home {
    fn new(name: &str) -> Self {
        let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("linux {name}"));
        let _ = fs::remove_dir_all(&root);
        let home = Self(root);

        fs::create_dir_all(home.path("paquete/bin")).unwrap();
        home.release("1.0");
        for script in ["instalar.sh", "desinstalar.sh"] {
            let own = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("linux")
                .join(script);

            fs::copy(own, home.path("paquete").join(script)).unwrap();
        }
        for text in ["LICENCIAS.txt", "LEEME.txt"] {
            fs::write(home.path("paquete").join(text), text).unwrap();
        }
        home
    }

    fn path(&self, path: &str) -> PathBuf {
        self.0.join(path)
    }

    /// Pone una versión en el paquete.
    fn release(&self, version: &str) {
        for program in ["clrs", "clrs-consola", "clrs-ventanas"] {
            let path = self.path("paquete/bin").join(program);

            fs::write(&path, format!("#!/bin/sh\necho clrs {version}\n")).unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    /// Ejecuta un guion. `search` es una carpeta más del `PATH`.
    fn run(&self, script: &str, search: &str, folder: Option<&str>) -> Output {
        let path = format!("{search}:{}", env::var("PATH").unwrap());
        let mut command = Command::new("sh");

        command
            .arg(self.path(script))
            .env("HOME", self.path(""))
            .env("PATH", path)
            .env_remove("XDG_DATA_HOME")
            .env_remove("CLRS_SDK");
        if let Some(folder) = folder {
            command.env("CLRS_SDK", folder);
        }
        command.output().unwrap()
    }

    fn install(&self) -> String {
        expect(&self.run("paquete/instalar.sh", "/nada", None))
    }

    fn version(&self) -> String {
        text(
            &Command::new(self.path(".local/bin/clrs"))
                .output()
                .unwrap()
                .stdout,
        )
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn expect(output: &Output) -> String {
    assert!(output.status.success(), "{}", text(&output.stderr));
    text(&output.stdout)
}

fn problem(output: &Output) -> String {
    assert!(!output.status.success(), "{}", text(&output.stdout));
    text(&output.stderr)
}

const INSTALLED: &str = ".local/share/clrs-sdk";

#[test]
fn it_is_installed_updated_and_removed() {
    let home = Home::new("ciclo");
    let said = home.install();

    assert!(said.contains("Se instaló clrs 1.0"), "{said}");
    assert_eq!(home.version(), "clrs 1.0\n");
    // El paquete se puede borrar, y no se copia el propio instalador.
    assert!(!home.path(INSTALLED).join("instalar.sh").exists());

    home.release("2.0");
    home.install();
    assert_eq!(home.version(), "clrs 2.0\n");
    assert!(!home.path(INSTALLED).join("bin/clrs.nuevo").exists());

    let said = expect(&home.run(&format!("{INSTALLED}/desinstalar.sh"), "/nada", None));

    assert_eq!(said, "CLRS SDK ya no está instalado.\n");
    assert!(!home.path(INSTALLED).exists());
    assert!(!home.path(".local/bin/clrs").is_symlink());
}

#[test]
fn it_says_how_to_use_the_command() {
    let home = Home::new("terminal");
    let line = "export PATH=\"$HOME/.local/bin:$PATH\"";

    // Nadie añade la carpeta: hay que hacerlo.
    if !fs::read_to_string("/etc/profile").is_ok_and(|text| text.contains(".local/bin")) {
        let said = home.install();

        assert!(
            said.contains("al final de ~/.profile") && said.contains(line),
            "{said}"
        );
    }

    // Se añade sola al entrar.
    fs::write(home.path(".profile"), "PATH=\"$HOME/.local/bin:$PATH\"").unwrap();

    let said = home.install();

    assert!(
        said.contains("Cierra la sesión") && said.contains(line),
        "{said}"
    );
    // No cambia los archivos de nadie.
    assert_eq!(
        fs::read_to_string(home.path(".profile")).unwrap(),
        "PATH=\"$HOME/.local/bin:$PATH\""
    );

    let own = home.path(".local/bin").to_string_lossy().into_owned();
    let said = expect(&home.run("paquete/instalar.sh", &own, None));

    assert!(
        said.contains("Ya se puede usar") && !said.contains("export"),
        "{said}"
    );
}

#[test]
fn what_belongs_to_the_person_is_kept() {
    let home = Home::new("ajeno");
    let other = home.path("cosas");
    let folder = other.to_string_lossy().into_owned();

    // Una carpeta con otras cosas.
    fs::create_dir_all(&other).unwrap();
    fs::write(other.join("mío.txt"), "mío").unwrap();
    assert!(
        problem(&home.run("paquete/instalar.sh", "/nada", Some(&folder)))
            .contains("ya tiene otras cosas")
    );
    assert!(problem(&home.run("paquete/instalar.sh", "/nada", Some("cosas"))).contains("completa"));

    // Otro programa que se llama igual.
    fs::create_dir_all(home.path(".local/bin")).unwrap();
    fs::write(home.path(".local/bin/clrs"), "otro").unwrap();
    assert!(home.install().contains("no se ha tocado"));
    assert_eq!(
        fs::read_to_string(home.path(".local/bin/clrs")).unwrap(),
        "otro"
    );

    // Un enlace que ya no es suyo, y un archivo en su carpeta.
    fs::remove_file(home.path(".local/bin/clrs")).unwrap();
    symlink("/otro/clrs", home.path(".local/bin/clrs")).unwrap();
    fs::write(home.path(INSTALLED).join("mío.txt"), "mío").unwrap();
    // Al actualizar tampoco se borra.
    home.install();
    fs::remove_file(home.path(".local/bin/clrs")).unwrap();
    symlink("/otro/clrs", home.path(".local/bin/clrs")).unwrap();

    let said = expect(&home.run(&format!("{INSTALLED}/desinstalar.sh"), "/nada", None));

    assert!(said.contains("quedan archivos"), "{said}");
    assert_eq!(
        fs::read_to_string(home.path(INSTALLED).join("mío.txt")).unwrap(),
        "mío"
    );
    assert!(!home.path(INSTALLED).join("bin").exists());
    assert!(home.path(".local/bin/clrs").is_symlink());
}

#[test]
fn a_system_that_cannot_run_it_is_told() {
    let home = Home::new("antiguo");

    fs::write(home.path("paquete/bin/clrs"), "#!/bin/sh\nexit 1\n").unwrap();
    assert!(
        problem(&home.run("paquete/instalar.sh", "/nada", None)).contains("Necesita Ubuntu 22.04")
    );
    assert!(!home.path(INSTALLED).exists());
    // El paquete no es una instalación.
    assert!(
        problem(&home.run("paquete/desinstalar.sh", "/nada", None))
            .contains("no hay ninguna instalación")
    );
    assert!(home.path("paquete/bin/clrs-consola").exists());
}
