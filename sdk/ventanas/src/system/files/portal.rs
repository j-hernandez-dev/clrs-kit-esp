//! El diálogo de archivos y los colores del escritorio en Linux, que se piden a su portal.
//!
//! Lo tienen todos los escritorios habituales, y es el diálogo de cada uno.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::thread;

use clrs_vm::gui::{FileAction, FileDialog};
use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use winit::window::Window;
use zbus::blocking::{Connection, Proxy};
use zbus::zvariant::{ObjectPath, OwnedValue, Value};

use super::{Tell, start};

const SERVICE: &str = "org.freedesktop.portal.Desktop";
const PATH: &str = "/org/freedesktop/portal/desktop";
const REQUEST: &str = "org.freedesktop.portal.Request";
const SETTINGS: &str = "org.freedesktop.portal.Settings";
const APPEARANCE: &str = "org.freedesktop.appearance";
const SCHEME: &str = "color-scheme";

/// Si el escritorio pide menos movimiento.
pub static IS_CALM: AtomicBool = AtomicBool::new(false);

/// Un diálogo abierto.
pub struct Asking {
    connection: Option<Connection>,
    /// Lo que se pidió, para poder dejar de pedirlo.
    request: Option<String>,
}

impl Asking {
    /// Lo cierra sin elegir nada.
    pub fn cancel(&mut self) {
        if let (Some(connection), Some(request)) = (self.connection.take(), self.request.take()) {
            // Si ya se cerró, no hay nada que hacer.
            let _ = connection.call_method(
                Some(SERVICE),
                request.as_str(),
                Some(REQUEST),
                "Close",
                &(),
            );
        }
    }
}

pub fn ask(action: FileAction, dialog: FileDialog, parent: Option<&Window>, tell: Tell) -> Asking {
    static COUNT: AtomicU32 = AtomicU32::new(0);

    let connection = Connection::session().ok();
    let token = format!("clrs{}", COUNT.fetch_add(1, Ordering::Relaxed));
    // Se sabe cómo se va a llamar lo que se pide, y así se escucha su respuesta antes de pedirlo.
    let request = connection.as_ref().and_then(|connection| {
        let own = connection
            .unique_name()?
            .trim_start_matches(':')
            .replace('.', "_");

        Some(format!("{PATH}/request/{own}/{token}"))
    });
    let parent = parent.map_or_else(String::new, name_of);

    if let (Some(connection), Some(request)) = (connection.clone(), request.clone()) {
        // Si no se puede crear el hilo, no se elige nada.
        let _ = thread::Builder::new()
            .name("archivos".to_owned())
            .spawn(move || {
                tell(show(&connection, &request, &token, &parent, action, &dialog).ok());
            });
    } else {
        tell(None);
    }
    Asking {
        connection,
        request,
    }
}

/// Cómo llama el portal a una ventana. En Wayland no se sabe.
fn name_of(window: &Window) -> String {
    match window.window_handle().map(|handle| handle.as_raw()) {
        Ok(RawWindowHandle::Xlib(handle)) => format!("x11:{:x}", handle.window),
        Ok(RawWindowHandle::Xcb(handle)) => format!("x11:{:x}", handle.window),
        _ => String::new(),
    }
}

/// Enseña el diálogo y espera. Falla si se cierra sin elegir.
fn show(
    connection: &Connection,
    request: &str,
    token: &str,
    parent: &str,
    action: FileAction,
    own: &FileDialog,
) -> zbus::Result<Vec<String>> {
    let answers = Proxy::new(connection, SERVICE, ObjectPath::try_from(request)?, REQUEST)?;
    let mut signals = answers.receive_signal("Response")?;
    let chooser = Proxy::new(
        connection,
        SERVICE,
        PATH,
        "org.freedesktop.portal.FileChooser",
    )?;
    let mut options: HashMap<&str, Value<'_>> = HashMap::new();
    let (folder, name) = start(own);

    options.insert("handle_token", token.into());
    options.insert("modal", own.is_modal.into());
    if let Some(label) = &own.accept_label {
        options.insert("accept_label", label.as_str().into());
    }
    if action.is_multiple() {
        options.insert("multiple", true.into());
    }
    if matches!(action, FileAction::Folder | FileAction::Folders) {
        options.insert("directory", true.into());
    } else if !own.filters.is_empty() {
        // Cada patrón va con un cero, que dice que es un patrón y no un tipo de archivo.
        let filters: Vec<(String, Vec<(u32, String)>)> = own
            .filters
            .iter()
            .map(|(name, patterns)| {
                (
                    name.clone(),
                    patterns
                        .iter()
                        .map(|pattern| (0, pattern.clone()))
                        .collect(),
                )
            })
            .collect();

        if let Some(chosen) = own.default_filter {
            options.insert("current_filter", filters[chosen].clone().into());
        }
        options.insert("filters", filters.into());
    }
    if let Some(folder) = folder {
        // Una ruta va en bytes y termina en cero.
        let mut path = folder.to_string_lossy().into_owned().into_bytes();

        path.push(0);
        options.insert("current_folder", path.into());
    }
    if let Some(name) = name.filter(|_| action == FileAction::Save) {
        options.insert("current_name", name.into());
    }

    let method = if action == FileAction::Save {
        "SaveFile"
    } else {
        "OpenFile"
    };
    let title = own.title.as_deref().unwrap_or(match action {
        FileAction::Open => "Abrir un archivo",
        FileAction::OpenSeveral => "Abrir archivos",
        FileAction::Save => "Guardar como",
        FileAction::Folder => "Elegir una carpeta",
        FileAction::Folders => "Elegir carpetas",
    });

    chooser.call_method(method, &(parent, title, options))?;

    let answer = signals
        .next()
        .ok_or_else(|| zbus::Error::Failure("no hubo respuesta".to_owned()))?;
    let (code, mut results): (u32, HashMap<String, OwnedValue>) = answer.body().deserialize()?;

    if code != 0 {
        return Err(zbus::Error::Failure("se cerró sin elegir".to_owned()));
    }

    let files: Vec<String> = results
        .remove("uris")
        .ok_or_else(|| zbus::Error::Failure("no se eligió nada".to_owned()))?
        .try_into()?;

    Ok(files.iter().map(|file| path_of(file)).collect())
}

/// La ruta de una dirección `file://`, donde algunos caracteres van con su número.
fn path_of(address: &str) -> String {
    let text = address.strip_prefix("file://").unwrap_or(address);
    let bytes = text.as_bytes();
    let mut path = Vec::with_capacity(bytes.len());
    let mut at = 0;

    while at < bytes.len() {
        let code = (bytes[at] == b'%')
            .then(|| text.get(at + 1..at + 3))
            .flatten()
            .and_then(|digits| u8::from_str_radix(digits, 16).ok());

        if let Some(code) = code {
            path.push(code);
            at += 3;
        } else {
            path.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8_lossy(&path).into_owned()
}

/// Dice los colores del escritorio, y los vuelve a decir si cambian. Termina si ya no interesan.
pub fn watch_theme(tell: impl Fn(egui::Theme) -> bool) {
    // Si no hay portal, no se sabe.
    let _ = follow_theme(tell);
}

fn follow_theme(tell: impl Fn(egui::Theme) -> bool) -> zbus::Result<()> {
    let connection = Connection::session()?;
    let settings = Proxy::new(&connection, SERVICE, PATH, SETTINGS)?;
    let changes = settings.receive_signal("SettingChanged")?;
    let animations: zbus::Result<OwnedValue> = settings.call(
        "Read",
        &("org.gnome.desktop.interface", "enable-animations"),
    );

    if let Ok(animations) = animations {
        IS_CALM.store(is_false(&animations), Ordering::Relaxed);
    }

    let current: OwnedValue = settings.call("Read", &(APPEARANCE, SCHEME))?;

    if let Some(theme) = theme_of(&current)
        && !tell(theme)
    {
        return Ok(());
    }
    for change in changes {
        let (group, name, value): (String, String, OwnedValue) = change.body().deserialize()?;

        if group == APPEARANCE
            && name == SCHEME
            && let Some(theme) = theme_of(&value)
            && !tell(theme)
        {
            break;
        }
    }
    Ok(())
}

/// Un 1 es que se prefieren los oscuros. Lo demás, que no.
fn theme_of(value: &Value<'_>) -> Option<egui::Theme> {
    match value {
        // Una versión del portal lo envuelve dos veces.
        Value::Value(inner) => theme_of(inner),
        Value::U32(1) => Some(egui::Theme::Dark),
        Value::U32(_) => Some(egui::Theme::Light),
        _ => None,
    }
}

fn is_false(value: &Value<'_>) -> bool {
    match value {
        Value::Value(inner) => is_false(inner),
        Value::Bool(value) => !value,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_a_path() {
        assert_eq!(
            path_of("file:///home/ana/caf%C3%A9%20uno.txt"),
            "/home/ana/café uno.txt"
        );
        assert_eq!(path_of("/un%lugar"), "/un%lugar");
    }

    #[test]
    fn a_scheme_is_a_theme() {
        assert_eq!(theme_of(&Value::U32(1)), Some(egui::Theme::Dark));
        assert_eq!(
            theme_of(&Value::Value(Box::new(Value::U32(0)))),
            Some(egui::Theme::Light)
        );
        assert_eq!(theme_of(&Value::from("nada")), None);
    }
}
