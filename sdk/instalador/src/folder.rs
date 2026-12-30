//! La carpeta donde queda instalado el SDK.
//!
//! Lleva una lista de lo que se instaló. Al actualizar o quitar sólo se toca eso: lo que haya puesto la persona se queda.

use std::collections::BTreeSet;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
use std::{env, fs, thread};

use crate::archive::{File, is_inside};

/// El archivo con la lista.
const LIST: &str = "instalado.txt";
/// Cómo se llama lo que todavía no está en su sitio, y lo que se apartó porque se estaba usando.
const NEW: &str = ".nuevo";
const OLD: &str = ".viejo";

/// Un antivirus puede tener abierto un momento un archivo recién escrito.
const ATTEMPTS: u32 = 20;
const PAUSE: Duration = Duration::from_millis(100);

/// Lo que hay instalado en una carpeta. Nada, si no hay nada.
pub fn read_list(folder: &Path) -> Option<BTreeSet<String>> {
    let list = fs::read_to_string(folder.join(LIST)).ok()?;

    Some(
        list.lines()
            .filter(|name| is_inside(name))
            .map(str::to_owned)
            .collect(),
    )
}

/// Pone unos archivos en una carpeta. Los que ya no hacen falta de una versión anterior se quitan.
///
/// Primero se escriben todos con otro nombre: si no caben o no hay permiso, lo que hubiera sigue como estaba.
pub fn install(folder: &Path, files: &[File]) -> Result<(), String> {
    let previous = read_list(folder);

    if previous.is_none() && fs::read_dir(folder).is_ok_and(|mut entries| entries.next().is_some())
    {
        return Err(format!(
            "La carpeta {} ya tiene otras cosas. Elige una que no exista o esté vacía.",
            folder.display()
        ));
    }

    let previous = previous.unwrap_or_default();
    let names: BTreeSet<_> = files.iter().map(|file| file.name.clone()).collect();
    let is_new = !folder.exists();
    let written = write_all(folder, files);

    if let Err(error) = written {
        for file in files {
            let _ = fs::remove_file(with(&folder.join(&file.name), NEW));
        }
        if is_new {
            remove_folders(folder, &names);
        }
        return Err(format!(
            "No se pudo escribir en {}: {}.",
            folder.display(),
            explain(&error)
        ));
    }

    let place = || -> io::Result<()> {
        // Si algo se queda a medias, se puede quitar todo.
        write_list(folder, previous.union(&names))?;
        for name in &names {
            let path = folder.join(name);

            replace(&with(&path, NEW), &path)?;
        }
        for name in previous.difference(&names) {
            remove(&folder.join(name))?;
        }
        remove_folders(folder, &previous);
        write_list(folder, names.iter())
    };

    place().map_err(|error| {
        format!(
            "La instalación se quedó a medias: {}. Vuelve a ejecutar el instalador.",
            explain(&error)
        )
    })
}

/// Quita lo que se instaló en una carpeta, y ella si queda vacía. Da si queda algo que no era del SDK.
pub fn uninstall(folder: &Path) -> Result<bool, String> {
    let names = read_list(folder).ok_or_else(|| {
        format!(
            "En {} no hay ninguna instalación de CLRS SDK.",
            folder.display()
        )
    })?;

    for name in &names {
        let path = folder.join(name);
        let _ = fs::remove_file(with(&path, NEW));

        remove(&path).map_err(|error| {
            format!("No se pudo borrar {}: {}.", path.display(), explain(&error))
        })?;
    }
    let _ = fs::remove_file(folder.join(LIST));

    remove_folders(folder, &names);
    Ok(folder.exists())
}

fn write_all(folder: &Path, files: &[File]) -> io::Result<()> {
    for File { name, content } in files {
        let path = folder.join(name);

        fs::create_dir_all(path.parent().unwrap_or(folder))?;
        // Lo que se apartó la vez anterior ya no se usa.
        let _ = fs::remove_file(with(&path, OLD));

        fs::write(with(&path, NEW), content)?;
    }
    Ok(())
}

fn write_list<'a>(folder: &Path, names: impl Iterator<Item = &'a String>) -> io::Result<()> {
    let list: String = names.map(|name| format!("{name}\n")).collect();

    fs::write(folder.join(LIST), list)
}

/// Pone un archivo en el lugar de otro.
fn replace(from: &Path, to: &Path) -> io::Result<()> {
    retry(|| {
        fs::rename(from, to).or_else(|_| {
            set_aside(to)?;
            fs::rename(from, to)
        })
    })
}

fn remove(path: &Path) -> io::Result<()> {
    let _ = fs::remove_file(with(path, OLD));

    retry(|| match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => set_aside(path),
        _ => Ok(()),
    })
}

/// Quita de su sitio un programa que se está ejecutando. Windows no deja borrarlo, pero sí moverlo: queda con los archivos
/// temporales, que el propio sistema limpia.
fn set_aside(path: &Path) -> io::Result<()> {
    static COUNT: AtomicU32 = AtomicU32::new(0);

    if !path.exists() {
        return Ok(());
    }

    let number = COUNT.fetch_add(1, Ordering::Relaxed);
    let temporary = env::temp_dir().join(format!("clrs-sdk-{}-{number}{OLD}", std::process::id()));

    // Los temporales pueden estar en otro disco.
    fs::rename(path, temporary).or_else(|_| fs::rename(path, with(path, OLD)))
}

fn retry(mut work: impl FnMut() -> io::Result<()>) -> io::Result<()> {
    for _ in 1..ATTEMPTS {
        if work().is_ok() {
            return Ok(());
        }
        thread::sleep(PAUSE);
    }
    work()
}

/// Borra las carpetas de unos archivos que hayan quedado vacías, y la principal.
fn remove_folders(folder: &Path, names: &BTreeSet<String>) {
    let mut folders: BTreeSet<PathBuf> = names
        .iter()
        .flat_map(|name| Path::new(name).ancestors().skip(1))
        .map(|own| folder.join(own))
        .collect();

    folders.insert(folder.to_path_buf());
    // Primero las de dentro. Una que no está vacía no se borra.
    for own in folders.iter().rev() {
        let _ = fs::remove_dir(own);
    }
}

fn with(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();

    name.push(suffix);
    name.into()
}

fn explain(error: &io::Error) -> String {
    match error.kind() {
        ErrorKind::PermissionDenied => "no hay permiso, o el archivo se está usando".to_owned(),
        ErrorKind::StorageFull => "no queda sitio en el disco".to_owned(),
        _ => error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Una carpeta que se borra al terminar.
    struct Temporary(PathBuf);

    impl Temporary {
        fn new(name: &str) -> Self {
            let path = env::temp_dir().join(format!("clrs-prueba-{}-{name}", std::process::id()));
            let _ = fs::remove_dir_all(&path);

            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for Temporary {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn files(files: &[(&str, &str)]) -> Vec<File> {
        files
            .iter()
            .map(|(name, content)| File {
                name: (*name).to_owned(),
                content: content.as_bytes().to_vec(),
            })
            .collect()
    }

    fn read(path: &Path) -> String {
        fs::read_to_string(path).unwrap()
    }

    #[test]
    fn it_is_installed_updated_and_removed() {
        let temporary = Temporary::new("ciclo");
        let folder = temporary.0.join("CLRS SDK");
        let first = files(&[
            ("bin/clrs.exe", "uno"),
            ("viejo/a/b.txt", "x"),
            ("LEEME.txt", "l"),
        ]);

        install(&folder, &first).unwrap();
        assert_eq!(read(&folder.join("bin/clrs.exe")), "uno");

        // La versión nueva ya no tiene uno de los archivos.
        install(
            &folder,
            &files(&[("bin/clrs.exe", "dos"), ("LEEME.txt", "l")]),
        )
        .unwrap();
        assert_eq!(read(&folder.join("bin/clrs.exe")), "dos");
        assert!(!folder.join("viejo").exists());
        assert_eq!(read_list(&folder).unwrap().len(), 2);

        assert_eq!(uninstall(&folder), Ok(false));
        assert!(!folder.exists());
        assert!(uninstall(&folder).is_err());
    }

    #[test]
    fn what_belongs_to_the_person_is_kept() {
        let temporary = Temporary::new("ajeno");
        let folder = temporary.0.join("sdk");

        install(&folder, &files(&[("bin/clrs.exe", "uno")])).unwrap();
        fs::write(folder.join("bin/mio.txt"), "mío").unwrap();
        assert_eq!(uninstall(&folder), Ok(true));
        assert_eq!(read(&folder.join("bin/mio.txt")), "mío");

        // Y no se instala encima de otras cosas.
        let error = install(&folder, &files(&[("bin/clrs.exe", "uno")])).unwrap_err();

        assert!(error.contains("ya tiene otras cosas"), "{error}");
        assert!(!folder.join("bin/clrs.exe").exists());
    }

    #[test]
    fn a_failure_leaves_what_was_there() {
        let temporary = Temporary::new("fallo");
        let folder = temporary.0.join("sdk");

        install(&folder, &files(&[("bin/clrs.exe", "uno")])).unwrap();
        // «bin» es una carpeta: no se puede escribir un archivo dentro de otro.
        let broken = files(&[("bin/clrs.exe", "dos"), ("bin/clrs.exe/x", "no cabe")]);

        assert!(install(&folder, &broken).is_err());
        assert_eq!(read(&folder.join("bin/clrs.exe")), "uno");
        assert!(!folder.join("bin/clrs.exe.nuevo").exists());
        assert_eq!(uninstall(&folder), Ok(false));
    }

    #[test]
    fn a_program_in_use_is_moved_away() {
        let temporary = Temporary::new("uso");
        let folder = temporary.0.join("sdk");
        let own = env::current_exe().unwrap();
        let program = folder.join("bin/programa.exe");

        install(&folder, &files(&[("bin/programa.exe", "x")])).unwrap();
        fs::copy(&own, &program).unwrap();

        // Una copia de estas pruebas, que espera a que se cierre su entrada.
        let mut running = std::process::Command::new(&program)
            .args(["--ignored", "--exact", "folder::tests::waits"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();

        install(&folder, &files(&[("bin/programa.exe", "nuevo")])).unwrap();
        assert_eq!(read(&program), "nuevo");
        fs::copy(&own, &program).unwrap();
        assert_eq!(uninstall(&folder), Ok(false));
        drop(running.stdin.take());
        running.wait().unwrap();
    }

    #[test]
    #[ignore = "la ejecuta otra prueba"]
    fn waits() {
        let _ = io::stdin().read_line(&mut String::new());
    }
}
