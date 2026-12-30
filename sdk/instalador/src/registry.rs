//! El registro de Windows: el `PATH` de la persona y la lista de aplicaciones instaladas.
#![allow(
    unsafe_code,
    reason = "son llamadas al sistema con datos que no salen de aquí"
)]

use std::io;
use std::path::Path;

use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, LPARAM, WIN32_ERROR, WPARAM};
use windows::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_DWORD, REG_EXPAND_SZ,
    REG_OPTION_NON_VOLATILE, REG_SZ, REG_VALUE_TYPE, RegCloseKey, RegCreateKeyExW, RegDeleteTreeW,
    RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_SETTINGCHANGE,
};
use windows::core::HSTRING;

use crate::{VERSION, search_path};

/// Dónde guarda Windows las variables de la persona.
const ENVIRONMENT: &str = "Environment";
const PATH: &str = "Path";
/// Dónde busca las aplicaciones que enseña en Configuración.
const APPLICATIONS: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
const OWN: &str = "CLRS SDK";

/// Los sitios del registro que se usan. Las pruebas usan otros.
pub struct Registry {
    environment: String,
    application: String,
}

impl Default for Registry {
    fn default() -> Self {
        Self {
            environment: ENVIRONMENT.to_owned(),
            application: format!(r"{APPLICATIONS}\{OWN}"),
        }
    }
}

/// Lo que se apunta de una instalación.
pub struct Installed<'a> {
    /// La carpeta donde está.
    pub folder: &'a Path,
    /// Con qué se enseña.
    pub icon: &'a Path,
    /// Con qué se quita.
    pub uninstaller: &'a Path,
    /// Cuánto ocupa, en bytes.
    pub size: usize,
}

impl Registry {
    /// La carpeta y la versión de lo que ya hay instalado.
    pub fn installed(&self) -> Option<(String, String)> {
        let key = Key::open(&self.application).ok()??;
        let read = |name| Some(key.text(name).ok()??.0);

        Some((read("InstallLocation")?, read("DisplayVersion")?))
    }

    /// Lo añade a las aplicaciones instaladas.
    pub fn register(&self, installed: &Installed<'_>) -> io::Result<()> {
        let key = Key::create(&self.application)?;
        let uninstaller = format!("\"{}\"", installed.uninstaller.display());

        for (name, text) in [
            ("DisplayName", OWN),
            ("DisplayVersion", VERSION),
            ("Publisher", "j-hernandez-dev"),
            ("URLInfoAbout", env!("CARGO_PKG_REPOSITORY")),
            ("InstallLocation", &installed.folder.to_string_lossy()),
            ("DisplayIcon", &installed.icon.to_string_lossy()),
            ("UninstallString", &uninstaller),
            (
                "QuietUninstallString",
                &format!("{uninstaller} --silencioso"),
            ),
        ] {
            key.set_text(name, text, REG_SZ)?;
        }
        key.set_number(
            "EstimatedSize",
            u32::try_from(installed.size / 1024).unwrap_or(u32::MAX),
        )?;
        // No se puede cambiar por partes: se vuelve a instalar.
        key.set_number("NoModify", 1)?;
        key.set_number("NoRepair", 1)
    }

    /// Lo quita de las aplicaciones instaladas.
    pub fn unregister(&self) -> io::Result<()> {
        // SAFETY: el nombre existe mientras dura la llamada.
        let result =
            unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(&self.application)) };

        ignore_missing(result).map(drop)
    }

    /// Añade una carpeta al `PATH`. Dice si hacía falta.
    pub fn add_to_path(&self, folder: &Path) -> io::Result<bool> {
        self.change_path(|path| search_path::add(path, &folder.to_string_lossy()))
    }

    /// Quita una carpeta del `PATH`. Dice si estaba.
    pub fn remove_from_path(&self, folder: &Path) -> io::Result<bool> {
        self.change_path(|path| search_path::remove(path, &folder.to_string_lossy()))
    }

    fn change_path(&self, change: impl FnOnce(&str) -> Option<String>) -> io::Result<bool> {
        let key = Key::create(&self.environment)?;
        // Conserva cómo estaba guardado: puede usar otras variables, como `%USERPROFILE%`.
        let (path, kind) = key
            .text(PATH)?
            .unwrap_or_else(|| (String::new(), REG_EXPAND_SZ));
        let Some(changed) = change(&path) else {
            return Ok(false);
        };

        if changed.is_empty() {
            key.delete(PATH)?;
        } else {
            key.set_text(PATH, &changed, kind)?;
        }
        announce();
        Ok(true)
    }
}

/// Avisa a los programas abiertos de que cambiaron las variables. Las terminales que se abran después ya las tienen.
fn announce() {
    const LIMIT: u32 = 2000;
    let name = HSTRING::from(ENVIRONMENT);

    // SAFETY: el nombre existe mientras dura la llamada, que espera a que lo lean.
    unsafe {
        SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(name.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            LIMIT,
            None,
        );
    }
}

/// Una clave abierta.
struct Key(HKEY);

impl Drop for Key {
    fn drop(&mut self) {
        // SAFETY: se abrió al crearla, y no se usa después.
        let _ = unsafe { RegCloseKey(self.0) };
    }
}

impl Key {
    fn open(path: &str) -> io::Result<Option<Self>> {
        let mut key = HKEY::default();
        // SAFETY: los datos existen mientras dura la llamada.
        let result = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                &HSTRING::from(path),
                None,
                KEY_READ,
                &raw mut key,
            )
        };

        Ok(ignore_missing(result)?.then_some(Self(key)))
    }

    fn create(path: &str) -> io::Result<Self> {
        let mut key = HKEY::default();
        // SAFETY: los datos existen mientras dura la llamada.
        let result = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                &HSTRING::from(path),
                None,
                None,
                REG_OPTION_NON_VOLATILE,
                KEY_READ | KEY_WRITE,
                None,
                &raw mut key,
                None,
            )
        };

        check(result)?;
        Ok(Self(key))
    }

    /// Un texto y cómo está guardado.
    fn text(&self, name: &str) -> io::Result<Option<(String, REG_VALUE_TYPE)>> {
        let name = HSTRING::from(name);
        let mut kind = REG_VALUE_TYPE::default();
        let mut size = 0;
        // SAFETY: sin sitio donde dejarlo, sólo dice cuánto ocupa.
        let result = unsafe {
            RegQueryValueExW(
                self.0,
                &name,
                None,
                Some(&raw mut kind),
                None,
                Some(&raw mut size),
            )
        };

        if !ignore_missing(result)? {
            return Ok(None);
        }
        if kind != REG_SZ && kind != REG_EXPAND_SZ {
            return Err(io::ErrorKind::InvalidData.into());
        }

        let mut text = vec![0_u16; (size as usize).div_ceil(2)];

        // SAFETY: el sitio mide lo que se dijo.
        check(unsafe {
            RegQueryValueExW(
                self.0,
                &name,
                None,
                None,
                Some(text.as_mut_ptr().cast()),
                Some(&raw mut size),
            )
        })?;
        text.truncate(size as usize / 2);
        while text.last() == Some(&0) {
            text.pop();
        }
        // Una letra que no se entiende se perdería al volver a guardarlo.
        String::from_utf16(&text)
            .map(|text| Some((text, kind)))
            .map_err(|_| io::ErrorKind::InvalidData.into())
    }

    fn set_text(&self, name: &str, text: &str, kind: REG_VALUE_TYPE) -> io::Result<()> {
        let bytes: Vec<_> = text
            .encode_utf16()
            .chain([0])
            .flat_map(u16::to_le_bytes)
            .collect();

        self.set(name, &bytes, kind)
    }

    fn set_number(&self, name: &str, number: u32) -> io::Result<()> {
        self.set(name, &number.to_le_bytes(), REG_DWORD)
    }

    fn set(&self, name: &str, bytes: &[u8], kind: REG_VALUE_TYPE) -> io::Result<()> {
        // SAFETY: los datos existen mientras dura la llamada.
        check(unsafe { RegSetValueExW(self.0, &HSTRING::from(name), None, kind, Some(bytes)) })
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        // SAFETY: el nombre existe mientras dura la llamada.
        ignore_missing(unsafe { RegDeleteValueW(self.0, &HSTRING::from(name)) }).map(drop)
    }
}

fn check(result: WIN32_ERROR) -> io::Result<()> {
    result
        .ok()
        .map_err(|_| io::Error::from_raw_os_error(result.0.cast_signed()))
}

/// Dice si existía. Cualquier otro problema es un error.
fn ignore_missing(result: WIN32_ERROR) -> io::Result<bool> {
    if result == ERROR_FILE_NOT_FOUND {
        return Ok(false);
    }
    check(result).map(|()| true)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    /// Unas claves que no usa nadie. Se borran al terminar.
    struct Trial {
        root: String,
        registry: Registry,
    }

    impl Trial {
        fn new(name: &str) -> Self {
            let root = format!(r"Software\clrs-sdk-prueba-{}-{name}", std::process::id());

            Self {
                registry: Registry {
                    environment: format!(r"{root}\Environment"),
                    application: format!(r"{root}\Uninstall"),
                },
                root,
            }
        }

        fn path(&self) -> Option<(String, REG_VALUE_TYPE)> {
            Key::open(&self.registry.environment)
                .unwrap()?
                .text(PATH)
                .unwrap()
        }
    }

    impl Drop for Trial {
        fn drop(&mut self) {
            let own = Registry {
                environment: String::new(),
                application: self.root.clone(),
            };

            own.unregister().unwrap();
        }
    }

    const FOLDER: &str = r"C:\Users\Ana Núñez\CLRS SDK\bin";

    #[test]
    fn the_path_goes_back_to_what_it_was() {
        for (name, before) in [
            ("nada", None),
            ("texto", Some((r"C:\a;C:\b;", REG_SZ))),
            ("variables", Some((r"%USERPROFILE%\ñ;C:\b", REG_EXPAND_SZ))),
        ] {
            let trial = Trial::new(name);
            let folder = Path::new(FOLDER);
            let before = before.map(|(path, kind)| {
                Key::create(&trial.registry.environment)
                    .unwrap()
                    .set_text(PATH, path, kind)
                    .unwrap();
                (path.to_owned(), kind)
            });

            assert!(trial.registry.add_to_path(folder).unwrap());
            assert!(!trial.registry.add_to_path(folder).unwrap());
            assert!(trial.path().unwrap().0.contains(FOLDER));
            assert!(trial.registry.remove_from_path(folder).unwrap());
            assert!(!trial.registry.remove_from_path(folder).unwrap());
            assert_eq!(trial.path(), before);
        }
    }

    #[test]
    fn an_application_is_listed_until_it_is_removed() {
        let trial = Trial::new("aplicación");
        let folder = Path::new(r"C:\Users\Ana Núñez\CLRS SDK");
        let installed = Installed {
            folder,
            icon: &folder.join("clrs.exe"),
            uninstaller: &folder.join("desinstalar.exe"),
            size: 5 << 20,
        };

        assert_eq!(trial.registry.installed(), None);
        trial.registry.register(&installed).unwrap();
        assert_eq!(
            trial.registry.installed(),
            Some((folder.display().to_string(), VERSION.to_owned()))
        );

        let key = Key::open(&trial.registry.application).unwrap().unwrap();

        assert_eq!(
            key.text("QuietUninstallString").unwrap().unwrap().0,
            r#""C:\Users\Ana Núñez\CLRS SDK\desinstalar.exe" --silencioso"#
        );
        drop(key);
        trial.registry.unregister().unwrap();
        trial.registry.unregister().unwrap();
        assert_eq!(trial.registry.installed(), None);
    }
}
