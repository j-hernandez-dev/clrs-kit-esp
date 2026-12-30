//! Lo que hace cada orden.

pub mod compile;
pub mod export;
pub mod run;
pub mod test;

use std::path::{Path, PathBuf};
use std::{fs, io};

/// Crea un archivo de una vez: si algo falla, el que hubiera sigue como estaba.
fn create(path: &Path, bytes: &[u8], is_executable: bool) -> Result<(), String> {
    let explain = |error: &io::Error| {
        let reason = match error.kind() {
            _ if path.is_dir() => "ya hay una carpeta con ese nombre".to_owned(),
            io::ErrorKind::NotFound => "la carpeta no existe".to_owned(),
            io::ErrorKind::PermissionDenied => {
                "no hay permiso para escribir ahí, o el archivo se está usando".to_owned()
            }
            io::ErrorKind::StorageFull => "no queda sitio en el disco".to_owned(),
            _ => error.to_string(),
        };

        format!("No se pudo crear {}: {reason}.", path.display())
    };

    // Un descuido con el nombre no puede llevarse por delante un programa.
    if path
        .extension()
        .is_some_and(|kind| kind.eq_ignore_ascii_case("clrs"))
    {
        return Err(format!(
            "{} es el nombre de un programa. Indica otro con «--salida».",
            path.display()
        ));
    }

    let mut provisional = path.as_os_str().to_owned();

    provisional.push(format!(".{}.tmp", std::process::id()));

    let provisional = PathBuf::from(provisional);

    fs::write(&provisional, bytes)
        .and_then(|()| {
            if is_executable {
                allow_running(&provisional)?;
            }
            fs::rename(&provisional, path)
        })
        .map_err(|error| {
            // Lo que quedó a medias no sirve.
            let _ = fs::remove_file(&provisional);
            explain(&error)
        })
}

#[cfg(unix)]
fn allow_running(path: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o755))
}

#[cfg(not(unix))]
#[allow(
    clippy::unnecessary_wraps,
    reason = "en los demás sistemas puede fallar"
)]
const fn allow_running(_: &Path) -> io::Result<()> {
    Ok(())
}

/// Una ruta para leerla: desde la carpeta de la terminal, si está dentro.
fn short(path: &Path) -> String {
    std::env::current_dir()
        .ok()
        .and_then(|folder| path.strip_prefix(folder).ok())
        .unwrap_or(path)
        .display()
        .to_string()
}

/// Cuánto ocupa algo, para leerlo.
#[allow(clippy::cast_precision_loss, reason = "sólo se enseña una cifra")]
fn size_text(bytes: usize) -> String {
    let kilobytes = bytes as f64 / 1024.0;

    if kilobytes < 1.0 {
        format!("{bytes} bytes")
    } else if kilobytes < 1000.0 {
        format!("{kilobytes:.0} KB")
    } else {
        format!("{:.1} MB", kilobytes / 1024.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_are_short() {
        assert_eq!(size_text(120), "120 bytes");
        assert_eq!(size_text(2048), "2 KB");
        assert_eq!(size_text(1024 * 1024 * 3 / 2), "1.5 MB");
    }
}
