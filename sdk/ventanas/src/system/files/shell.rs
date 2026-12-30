//! El diálogo de archivos de Windows.
#![allow(
    unsafe_code,
    reason = "así se llama a Windows: cada diálogo se crea, se usa y se suelta en su propio hilo"
)]

use std::cell::RefCell;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use clrs_vm::gui::{FileAction, FileDialog};
use windows::Win32::Foundation::{E_ABORT, HWND};
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
    CoInitializeEx, CoTaskMemFree, CoUninitialize,
};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    FOS_ALLOWMULTISELECT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_OVERWRITEPROMPT,
    FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog, FileSaveDialog, IFileDialog,
    IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{KillTimer, SetTimer};
use windows::core::{HSTRING, Interface, PCWSTR};
use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use winit::window::Window;

use super::{Tell, start};

/// Un diálogo abierto.
pub struct Asking {
    is_cancelled: Arc<AtomicBool>,
}

impl Asking {
    /// Lo cierra sin elegir nada.
    pub fn cancel(&mut self) {
        self.is_cancelled.store(true, Ordering::Release);
    }
}

pub fn ask(action: FileAction, dialog: FileDialog, parent: Option<&Window>, tell: Tell) -> Asking {
    let is_cancelled = Arc::new(AtomicBool::new(false));
    let own = Arc::clone(&is_cancelled);
    let parent = parent
        .and_then(|parent| parent.window_handle().ok())
        .and_then(|handle| match handle.as_raw() {
            RawWindowHandle::Win32(handle) => Some(handle.hwnd.get()),
            _ => None,
        });

    // Si no se puede crear el hilo, no se elige nada.
    let _ = thread::Builder::new()
        .name("archivos".to_owned())
        .spawn(move || tell(show(action, &dialog, parent, own)));

    Asking { is_cancelled }
}

/// Enseña el diálogo y espera. Nada, si se cierra sin elegir.
fn show(
    action: FileAction,
    dialog: &FileDialog,
    parent: Option<isize>,
    is_cancelled: Arc<AtomicBool>,
) -> Option<Vec<String>> {
    // SAFETY: este hilo sólo sirve para el diálogo, y no usa COM de otra forma.
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }
        .ok()
        .ok()?;

    let paths = choose(action, dialog, parent, is_cancelled);

    // SAFETY: todo lo que se pidió a COM ya se soltó.
    unsafe { CoUninitialize() };
    paths.ok()
}

thread_local! {
    /// El diálogo de este hilo, para poder cerrarlo desde fuera.
    static OPEN: RefCell<Option<(IFileDialog, Arc<AtomicBool>)>> = const { RefCell::new(None) };
}

/// Mira de vez en cuando si hay que cerrar el diálogo.
unsafe extern "system" fn check(_: HWND, _: u32, _: usize, _: u32) {
    OPEN.with_borrow(|open| {
        if let Some((dialog, is_cancelled)) = open
            && is_cancelled.load(Ordering::Acquire)
        {
            // SAFETY: es el hilo del diálogo. Si aún no se ve, se intentará otra vez.
            let _ = unsafe { dialog.Close(E_ABORT) };
        }
    });
}

fn choose(
    action: FileAction,
    own: &FileDialog,
    parent: Option<isize>,
    is_cancelled: Arc<AtomicBool>,
) -> windows::core::Result<Vec<String>> {
    const CHECK: u32 = 100;

    let kind = if action == FileAction::Save {
        FileSaveDialog
    } else {
        FileOpenDialog
    };
    // SAFETY: COM está preparado en este hilo.
    let dialog: IFileDialog =
        unsafe { CoCreateInstance(&raw const kind, None, CLSCTX_INPROC_SERVER) }?;

    prepare(&dialog, action, own)?;
    OPEN.set(Some((dialog.clone(), is_cancelled)));

    // SAFETY: el diálogo y el reloj son de este hilo. La ventana puede haberse cerrado: entonces el sistema da un error.
    let result = unsafe {
        let timer = SetTimer(None, 0, CHECK, Some(check));
        let result = dialog.Show(parent.map(|parent| HWND(parent as *mut _)));

        // Si no se creó, no hay nada que quitar.
        let _ = KillTimer(None, timer);
        result
    };

    OPEN.set(None);
    result?;

    if action.is_multiple() {
        let dialog: IFileOpenDialog = dialog.cast()?;

        // SAFETY: el diálogo terminó y tiene lo que se eligió.
        unsafe {
            let items = dialog.GetResults()?;

            (0..items.GetCount()?)
                .map(|index| path_of(&items.GetItemAt(index)?))
                .collect()
        }
    } else {
        // SAFETY: el diálogo terminó y tiene lo que se eligió.
        Ok(vec![path_of(&unsafe { dialog.GetResult() }?)?])
    }
}

fn prepare(
    dialog: &IFileDialog,
    action: FileAction,
    own: &FileDialog,
) -> windows::core::Result<()> {
    let mut options = FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;

    if action.is_multiple() {
        options |= FOS_ALLOWMULTISELECT;
    }
    options |= match action {
        FileAction::Save => FOS_OVERWRITEPROMPT,
        FileAction::Open | FileAction::OpenSeveral => FOS_FILEMUSTEXIST,
        FileAction::Folder | FileAction::Folders => FOS_PICKFOLDERS,
    };

    let (folder, name) = start(own);

    // SAFETY: Windows copia los textos que recibe, que viven hasta entonces.
    unsafe {
        dialog.SetOptions(options)?;
        if let Some(title) = &own.title {
            dialog.SetTitle(&HSTRING::from(title))?;
        }
        if let Some(label) = &own.accept_label {
            dialog.SetOkButtonLabel(&HSTRING::from(label))?;
        }
        if let Some(name) = name {
            dialog.SetFileName(&HSTRING::from(name))?;
        }
        // Si la carpeta ya no existe, empieza donde siempre.
        if let Some(folder) = folder
            && let Ok(folder) = SHCreateItemFromParsingName::<_, _, IShellItem>(
                &HSTRING::from(folder.as_os_str()),
                None,
            )
        {
            dialog.SetFolder(&folder)?;
        }
    }
    if !own.filters.is_empty() && !matches!(action, FileAction::Folder | FileAction::Folders) {
        let texts: Vec<_> = own
            .filters
            .iter()
            .map(|(name, patterns)| {
                (
                    HSTRING::from(name.as_str()),
                    HSTRING::from(patterns.join(";")),
                )
            })
            .collect();
        let filters: Vec<_> = texts
            .iter()
            .map(|(name, patterns)| COMDLG_FILTERSPEC {
                pszName: PCWSTR(name.as_ptr()),
                pszSpec: PCWSTR(patterns.as_ptr()),
            })
            .collect();

        // SAFETY: los textos de los filtros viven hasta que Windows los copia.
        unsafe {
            dialog.SetFileTypes(&filters)?;
            if let Some(chosen) = own.default_filter {
                dialog.SetFileTypeIndex(u32::try_from(chosen).unwrap_or(0) + 1)?;
            }
        }
    }
    Ok(())
}

/// La ruta de lo que se eligió.
fn path_of(item: &IShellItem) -> windows::core::Result<String> {
    // SAFETY: Windows da un texto que hay que soltar después de copiarlo.
    unsafe {
        let text = item.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = text.to_string();

        CoTaskMemFree(Some(text.as_ptr().cast()));
        Ok(path?)
    }
}
