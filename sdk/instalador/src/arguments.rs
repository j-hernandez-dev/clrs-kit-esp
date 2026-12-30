//! Lo que se escribe después del nombre del instalador o del desinstalador.

use std::ffi::OsString;
use std::path::PathBuf;

/// Cómo se instala.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Settings {
    /// Sin preguntar ni enseñar nada.
    pub is_silent: bool,
    /// Sin cambiar el `PATH`.
    pub keeps_path: bool,
    /// Dónde. Nada, si es donde siempre.
    pub folder: Option<PathBuf>,
}

/// No preguntar ni enseñar nada.
pub const SILENT: &str = "--silencioso";

/// Las opciones del instalador. Se leen también en un diálogo, donde no se pueden alinear.
pub const INSTALLER_HELP: &str = "Opciones:

--silencioso: no pregunta ni enseña nada. El código de salida es 0 si todo fue bien.
--sin-path: no añade la orden clrs al PATH.
--carpeta <ruta>: dónde se instala. La carpeta no puede tener otras cosas.
--ayuda: muestra esta ayuda.";

/// Las del desinstalador.
pub const UNINSTALLER_HELP: &str = "Opciones:

--silencioso: no pregunta ni enseña nada. El código de salida es 0 si todo fue bien.
--carpeta <ruta>: dónde está instalado, si no es junto a este programa.
--ayuda: muestra esta ayuda.";

/// Lee las opciones. Nada, si se pide la ayuda.
pub fn read(arguments: impl IntoIterator<Item = OsString>) -> Result<Option<Settings>, String> {
    let mut settings = Settings::default();
    let mut arguments = arguments.into_iter();

    while let Some(word) = arguments.next() {
        match word.to_str().unwrap_or_default() {
            SILENT => settings.is_silent = true,
            "--sin-path" => settings.keeps_path = true,
            "--carpeta" => {
                let folder = arguments
                    .next()
                    .filter(|folder| !folder.is_empty())
                    .ok_or("Falta la ruta después de «--carpeta».")?;

                settings.folder = Some(
                    std::path::absolute(&folder)
                        .map_err(|_| format!("«{}» no es una carpeta.", folder.display()))?,
                );
            }
            "--ayuda" | "--help" | "-h" | "/?" => return Ok(None),
            _ => return Err(format!("No existe la opción «{}».", word.display())),
        }
    }
    Ok(Some(settings))
}

#[cfg(test)]
mod tests {
    use super::{Settings, read};

    fn options(line: &str) -> Result<Option<Settings>, String> {
        read(line.split_whitespace().map(Into::into))
    }

    #[test]
    fn each_option_is_read() {
        assert_eq!(options(""), Ok(Some(Settings::default())));
        assert_eq!(options("--silencioso --ayuda"), Ok(None));

        let settings = options("--sin-path --carpeta a --silencioso")
            .unwrap()
            .unwrap();

        assert!(settings.is_silent && settings.keeps_path);
        assert!(settings.folder.unwrap().is_absolute());
        assert_eq!(
            options("--otra"),
            Err("No existe la opción «--otra».".to_owned())
        );
        assert!(options("--carpeta").is_err());
    }
}
