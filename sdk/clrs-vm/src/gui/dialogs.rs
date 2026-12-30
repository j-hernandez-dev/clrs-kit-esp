//! Los diálogos abiertos, que esperan a una persona.

use super::content::Content;
use super::datum::Datum;
use super::events::Notice;
use super::model::Model;

/// Un diálogo abierto. Es una copia: cambiar el componente ya no lo cambia a él.
#[derive(Debug, Clone)]
pub struct OpenDialog {
    /// Su número, que no se repite.
    pub operation: u64,
    /// La ventana de la que depende.
    pub parent: Option<usize>,
    /// Lo que enseña: un [`Alert`](super::Alert) o un [`FileDialog`](super::FileDialog).
    pub content: Content,
    /// Lo que se elige, si es de archivos.
    pub action: Option<FileAction>,
    /// Si alguien espera su respuesta.
    pub(super) is_awaited: bool,
}

/// Lo que se elige en un `DialogoArchivo`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileAction {
    /// Un archivo que existe.
    Open,
    /// Varios.
    OpenSeveral,
    /// Dónde guardar uno.
    Save,
    /// Una carpeta.
    Folder,
    /// Varias.
    Folders,
}

impl FileAction {
    pub(super) fn of(function: &str) -> Option<Self> {
        Some(match function {
            "AbrirArchivo" => Self::Open,
            "AbrirArchivos" => Self::OpenSeveral,
            "GuardarArchivo" => Self::Save,
            "ElegirCarpeta" => Self::Folder,
            "ElegirCarpetas" => Self::Folders,
            _ => return None,
        })
    }

    /// Si se pueden elegir varios.
    pub const fn is_multiple(self) -> bool {
        matches!(self, Self::OpenSeveral | Self::Folders)
    }
}

impl OpenDialog {
    /// Lo que recibe el programa si no se elige nada.
    fn nothing(&self) -> Datum {
        match self.action {
            None => Datum::Number(-1.0),
            Some(action) if action.is_multiple() => Datum::Array(Vec::new()),
            Some(_) => Datum::Null,
        }
    }
}

impl Model {
    /// Los diálogos abiertos.
    pub fn dialogs(&self) -> &[OpenDialog] {
        &self.dialogs
    }

    /// Cierra un diálogo. Sin respuesta, no se eligió nada.
    pub fn answer_dialog(&mut self, operation: u64, value: Option<Datum>) {
        let Some(at) = self
            .dialogs
            .iter()
            .position(|dialog| dialog.operation == operation)
        else {
            return;
        };
        let dialog = self.dialogs.remove(at);

        self.change();
        if dialog.is_awaited {
            self.notices.push_back(Notice::Answer {
                operation,
                value: value.unwrap_or_else(|| dialog.nothing()),
            });
        }
    }

    /// Cierra los que dependían de una ventana.
    pub(super) fn cancel_dialogs_of(&mut self, window: usize) {
        let open: Vec<_> = self
            .dialogs
            .iter()
            .filter(|dialog| dialog.parent == Some(window))
            .map(|dialog| dialog.operation)
            .collect();

        for operation in open {
            self.answer_dialog(operation, None);
        }
    }
}
