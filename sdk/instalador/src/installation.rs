//! Instalar y quitar el SDK, con preguntas o sin ellas.
#![allow(
    unsafe_code,
    reason = "pide al sistema la consola desde la que se abrió, si la hay"
)]

use std::env;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use windows::Win32::System::Console::{ATTACH_PARENT_PROCESS, AttachConsole};

use crate::archive::{File, split};
use crate::arguments::{INSTALLER_HELP, SILENT, Settings, UNINSTALLER_HELP, read};
use crate::compression::expand;
use crate::dialog::{Text, ask, show, wait};
use crate::registry::{Installed, Registry};
use crate::{VERSION, folder};

const NAME: &str = "CLRS SDK";
const UNINSTALLER: &str = "desinstalar.exe";
/// La carpeta que se añade al `PATH`. Sólo tiene `clrs` y lo que necesita a su lado.
const PROGRAMS: &str = "bin";

/// El código de salida si no se pudo, y si no se entiende lo que se pide.
const FAILURE: u8 = 1;
const USAGE_ERROR: u8 = 2;
/// Si se cancela, que no es un error pero tampoco hace nada.
const CANCELLED: u8 = 3;

/// Instala el SDK. `packed` es lo que lleva dentro el instalador.
pub fn install(packed: &[u8], arguments: impl IntoIterator<Item = OsString>) -> ExitCode {
    start(arguments, INSTALLER_HELP, |settings| {
        install_with(packed, settings)
    })
}

/// Quita el SDK que está junto a este programa.
pub fn uninstall(arguments: impl IntoIterator<Item = OsString>) -> ExitCode {
    start(arguments, UNINSTALLER_HELP, uninstall_with)
}

/// Lee lo que se pide y lo hace. Lo que falle se explica en un diálogo o, en silencio, en la terminal.
fn start(
    arguments: impl IntoIterator<Item = OsString>,
    help: &str,
    work: impl FnOnce(&Settings) -> Result<bool, String>,
) -> ExitCode {
    let arguments: Vec<_> = arguments.into_iter().collect();
    // Aunque no se entienda lo demás: quien lo pide no puede contestar a un diálogo.
    let is_silent = arguments.iter().any(|word| word == SILENT);
    let fail = |problem: &str, code: u8| {
        if is_silent {
            write(problem);
        } else {
            explain(problem, true);
        }
        ExitCode::from(code)
    };

    match read(arguments) {
        Ok(None) => {
            if is_silent {
                write(help);
            } else {
                explain(help, false);
            }
            ExitCode::SUCCESS
        }
        Ok(Some(settings)) => match work(&settings) {
            Ok(true) => ExitCode::SUCCESS,
            Ok(false) => ExitCode::from(CANCELLED),
            Err(problem) => fail(&problem, FAILURE),
        },
        Err(problem) => fail(&problem, USAGE_ERROR),
    }
}

fn explain(text: &str, is_error: bool) {
    let heading = if is_error {
        "No se pudo completar"
    } else {
        "Cómo se usa"
    };

    show(
        &Text {
            title: NAME,
            heading,
            body: text,
        },
        is_error,
    );
}

/// Escribe en la terminal desde la que se abrió, si hay alguna.
fn write(text: &str) {
    // SAFETY: sólo se une a una consola que ya existe.
    let _ = unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };

    eprintln!("{text}");
}

// ---- Instalar

fn install_with(packed: &[u8], settings: &Settings) -> Result<bool, String> {
    let files = expand(packed)
        .and_then(|bytes| split(&bytes))
        .filter(|files| !files.is_empty())
        .ok_or("Este instalador está incompleto o dañado. Descárgalo otra vez.")?;
    let registry = Registry::default();
    let previous = registry.installed();
    let folder = match (&settings.folder, &previous) {
        (Some(folder), _) => folder.clone(),
        // Una versión nueva va donde estaba la anterior.
        (None, Some((folder, _))) if folder::read_list(Path::new(folder)).is_some() => {
            folder.into()
        }
        _ => usual_folder()?,
    };
    let size = files.iter().map(|file| file.content.len()).sum();

    if settings.is_silent {
        return place(&registry, &folder, &files, size, !settings.keeps_path).map(|()| true);
    }

    let previous = previous.as_ref().map(|(_, version)| version.as_str());
    let Some(adds_path) = ask_to_install(&folder, size, previous, settings.keeps_path) else {
        return Ok(false);
    };
    let text = Text {
        title: NAME,
        heading: &format!("Instalando CLRS SDK {VERSION}…"),
        body: "Tarda unos segundos.",
    };

    wait(&text, || place(&registry, &folder, &files, size, adds_path))?;
    show(
        &Text {
            title: NAME,
            heading: "CLRS SDK está instalado",
            body: &if adds_path {
                "Abre una terminal nueva y escribe:\n\nclrs --version\n\nLas que ya estaban abiertas, también las de VS Code, no conocen todavía la orden: ciérralas y ábrelas otra vez."
                    .to_owned()
            } else {
                format!(
                    "Los programas están en:\n\n{}",
                    folder.join(PROGRAMS).display()
                )
            },
        },
        false,
    );
    Ok(true)
}

/// Dice todo lo que va a cambiar en el equipo, y pregunta. Da si hay que añadir la orden al `PATH`, o nada si se cancela.
fn ask_to_install(
    folder: &Path,
    size: usize,
    previous: Option<&str>,
    keeps_path: bool,
) -> Option<bool> {
    let (heading, accept) = match previous {
        Some(version) if version == VERSION => {
            (format!("Reinstalar CLRS SDK {VERSION}"), "Reinstalar")
        }
        Some(version) => (
            format!("Cambiar CLRS SDK {version} por {VERSION}"),
            "Cambiar",
        ),
        None => (format!("Instalar CLRS SDK {VERSION}"), "Instalar"),
    };
    let body = format!(
        "Es el compilador y la máquina virtual de CLRS. Se instala sólo para ti, y no necesita permisos de administrador.\n\n\
         •  Los programas van a {} y ocupan {} MB.\n\
         •  Se añade a la lista de aplicaciones instaladas de Windows. Desde ahí se puede quitar.\n\n\
         Tiene licencia MIT. Esa licencia y las de todo lo que incluye quedan en LICENCIAS.txt.",
        folder.display(),
        size.div_ceil(1 << 20)
    );
    let answer = ask(
        &Text {
            title: NAME,
            heading: &heading,
            body: &body,
        },
        accept,
        (!keeps_path).then_some("Añadir clrs al PATH, para usarlo en la terminal"),
    )?;

    Some(answer && !keeps_path)
}

fn place(
    registry: &Registry,
    folder: &Path,
    files: &[File],
    size: usize,
    adds_path: bool,
) -> Result<(), String> {
    let programs = folder.join(PROGRAMS);

    folder::install(folder, files)?;
    registry
        .register(&Installed {
            folder,
            icon: &programs.join("clrs.exe"),
            uninstaller: &folder.join(UNINSTALLER),
            size,
        })
        .map_err(|error| {
            format!("Los programas ya están en su sitio, pero no se pudo añadir CLRS SDK a las aplicaciones instaladas: {error}")
        })?;
    if adds_path {
        registry.add_to_path(&programs).map_err(|error| {
            format!("Los programas ya están en su sitio, pero no se pudo cambiar el PATH: {error}")
        })?;
    }
    Ok(())
}

/// Donde se instalan los programas de una sola persona.
fn usual_folder() -> Result<PathBuf, String> {
    env::var_os("LOCALAPPDATA")
        .filter(|folder| !folder.is_empty())
        .map(|folder| PathBuf::from(folder).join("Programs").join(NAME))
        .ok_or_else(|| {
            "Windows no dice dónde se instalan los programas. Indícalo con «--carpeta».".to_owned()
        })
}

// ---- Quitar

fn uninstall_with(settings: &Settings) -> Result<bool, String> {
    let folder = match &settings.folder {
        Some(folder) => folder.clone(),
        None => env::current_exe()
            .ok()
            .and_then(|own| own.parent().map(Path::to_path_buf))
            .ok_or("Windows no dice dónde está este programa.")?,
    };
    let text = Text {
        title: NAME,
        heading: &format!("¿Quitar CLRS SDK {VERSION}?"),
        body: "Se borran sus programas, y la orden clrs se quita del PATH.\n\nLos programas que hayas escrito y los que hayas exportado no se tocan.",
    };

    if !settings.is_silent && ask(&text, "Quitar", None).is_none() {
        return Ok(false);
    }

    let has_more = remove(&Registry::default(), &folder)?;

    if !settings.is_silent {
        show(
            &Text {
                title: NAME,
                heading: "CLRS SDK ya no está instalado",
                body: &if has_more {
                    format!("En {} quedan archivos que no eran suyos.", folder.display())
                } else {
                    "Las terminales que ya estaban abiertas pueden seguir buscando la orden clrs hasta que se cierren."
                        .to_owned()
                },
            },
            false,
        );
    }
    Ok(true)
}

fn remove(registry: &Registry, folder: &Path) -> Result<bool, String> {
    // Windows no borra la carpeta en la que está un programa abierto.
    let _ = env::set_current_dir(env::temp_dir());
    let has_more = folder::uninstall(folder)?;

    registry
        .remove_from_path(&folder.join(PROGRAMS))
        .and_then(|_| registry.unregister())
        .map_err(|error| {
            format!(
                "Los programas ya no están, pero no se pudo cambiar el registro de Windows: {error}"
            )
        })?;
    Ok(has_more)
}
