//! Los diálogos del sistema para elegir archivos y carpetas.

use clrs_vm::gui::{FileAction, FileDialog, Model};
use winit::window::Window;

#[cfg(not(windows))]
pub mod portal;
#[cfg(windows)]
#[path = "files/shell.rs"]
mod shell;

#[cfg(not(windows))]
use portal as dialogs;
#[cfg(windows)]
use shell as dialogs;

pub use dialogs::Asking;

/// Abre un diálogo y sigue. Cuando la persona elige, o lo cierra, avisa.
pub fn ask(
    action: FileAction,
    dialog: &FileDialog,
    parent: Option<&Window>,
    tell: impl FnOnce(Option<Vec<String>>) + Send + 'static,
) -> Asking {
    dialogs::ask(
        action,
        dialog.clone(),
        // Sin ser modal, no bloquea ninguna ventana.
        parent.filter(|_| dialog.is_modal),
        Box::new(tell),
    )
}

/// Da al programa lo que se eligió.
pub fn answer(model: &mut Model, operation: u64, paths: Option<Vec<String>>) {
    let is_multiple = model
        .dialogs()
        .iter()
        .find(|dialog| dialog.operation == operation)
        .and_then(|dialog| dialog.action)
        .is_some_and(FileAction::is_multiple);

    model.answer_dialog(
        operation,
        paths.map(|paths| super::paths(paths, is_multiple)),
    );
}

/// Con qué se avisa.
type Tell = Box<dyn FnOnce(Option<Vec<String>>) + Send>;

/// La carpeta donde empieza y el nombre que sale escrito.
fn start(dialog: &FileDialog) -> (Option<std::path::PathBuf>, Option<String>) {
    let absolute = |path: &String| std::path::absolute(path).ok();
    let file = dialog.initial_file.as_ref().and_then(absolute);
    let folder = file
        .as_ref()
        .and_then(|file| file.parent().map(std::path::Path::to_path_buf))
        .or_else(|| dialog.initial_folder.as_ref().and_then(absolute));
    let name = file
        .and_then(|file| Some(file.file_name()?.to_string_lossy().into_owned()))
        .or_else(|| dialog.initial_name.clone());

    (folder, name)
}
