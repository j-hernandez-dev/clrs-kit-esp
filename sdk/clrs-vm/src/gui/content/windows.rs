//! Las ventanas y los diálogos.

use crate::gui::datum::{Admitted, AsDatum, Datum, chosen_index, index_datum};
use crate::gui::{Problem, Written};

use super::Properties;

/// Una `Ventana`, una `VentanaAplicacion` o un `Dialogo`.
#[derive(Debug, Clone)]
#[allow(clippy::struct_excessive_bools, reason = "son sus propiedades")]
pub struct Window {
    /// Lo que dice su barra.
    pub title: String,
    /// El tamaño que pidió el programa. Con -1, el que necesite lo que contiene.
    pub size: [i32; 2],
    /// Si la persona puede cambiar su tamaño.
    pub is_resizable: bool,
    /// Si bloquea a las demás mientras se ve.
    pub is_modal: bool,
    /// Si tiene barra de título.
    pub is_decorated: bool,
    /// Si la barra tiene el botón de cerrar.
    pub is_closable: bool,
    /// Si cerrarla sólo la oculta.
    pub hides_on_close: bool,
    /// Si es un `Dialogo`.
    pub is_dialog: bool,
    /// Cómo está en la pantalla.
    pub state: WindowState,
    /// Cuántas veces la enseñó el programa. Cada una la pone delante de las demás.
    pub presented: u32,
}

/// Cómo está una ventana en la pantalla.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
#[allow(
    clippy::struct_excessive_bools,
    reason = "cada uno puede cambiar sin los demás"
)]
pub struct WindowState {
    /// Si ocupa toda la pantalla menos la barra del sistema.
    pub is_maximized: bool,
    /// Si ocupa toda la pantalla.
    pub is_fullscreen: bool,
    /// Si está en la barra del sistema.
    pub is_minimized: bool,
    /// Si es la que recibe el teclado.
    pub is_active: bool,
}

impl Window {
    pub(super) fn new(title: String, is_dialog: bool) -> Self {
        Self {
            title,
            size: [-1; 2],
            is_resizable: true,
            is_modal: is_dialog,
            is_decorated: true,
            is_closable: true,
            hides_on_close: is_dialog,
            is_dialog,
            state: WindowState::default(),
            presented: 0,
        }
    }
}

impl Properties for Window {
    fn read(&self, property: &str) -> Datum {
        match property {
            "titulo" => self.title.datum(),
            "ancho" => self.size[0].datum(),
            "alto" => self.size[1].datum(),
            "redimensionable" => self.is_resizable.datum(),
            "modal" => self.is_modal.datum(),
            "decorada" => self.is_decorated.datum(),
            "cerrable" => self.is_closable.datum(),
            "ocultar_al_cerrar" => self.hides_on_close.datum(),
            "maximizada" => self.state.is_maximized.datum(),
            "pantalla_completa" => self.state.is_fullscreen.datum(),
            _ => self.state.is_active.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "titulo" => self.title = value.text(),
            "ancho" => self.size[0] = value.integer()?,
            "alto" => self.size[1] = value.integer()?,
            "redimensionable" => self.is_resizable = value.boolean(),
            "modal" => self.is_modal = value.boolean(),
            "decorada" => self.is_decorated = value.boolean(),
            "cerrable" => self.is_closable = value.boolean(),
            _ => self.hides_on_close = value.boolean(),
        }
        Ok(())
    }
}

/// Un `DialogoAlerta`.
#[derive(Debug, Clone)]
pub struct Alert {
    /// Lo que dice.
    pub message: String,
    /// Algo más que decir.
    pub detail: Option<String>,
    /// Los textos de sus botones. Sin ninguno, tiene uno para cerrarlo.
    pub buttons: Vec<String>,
    /// El que vale por cerrarlo.
    pub cancel_button: Option<usize>,
    /// El que se pulsa con `Entrar`.
    pub default_button: Option<usize>,
    /// Si bloquea la ventana mientras se ve.
    pub is_modal: bool,
}

impl Alert {
    pub(super) const fn new(message: String) -> Self {
        Self {
            message,
            detail: None,
            buttons: Vec::new(),
            cancel_button: None,
            default_button: None,
            is_modal: true,
        }
    }
}

impl Properties for Alert {
    fn read(&self, property: &str) -> Datum {
        match property {
            "mensaje" => self.message.datum(),
            "detalle" => self.detail.datum(),
            "botones" => self.buttons.datum(),
            "boton_cancelar" => index_datum(self.cancel_button),
            "boton_predeterminado" => index_datum(self.default_button),
            _ => self.is_modal.datum(),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "mensaje" => self.message = value.text(),
            "detalle" => self.detail = value.optional_text(),
            "botones" => {
                let buttons = value.texts();

                check_index(self.cancel_button, buttons.len())?;
                check_index(self.default_button, buttons.len())?;
                self.buttons = buttons;
            }
            "boton_cancelar" => self.cancel_button = chosen_index(value, self.buttons.len())?,
            "boton_predeterminado" => {
                self.default_button = chosen_index(value, self.buttons.len())?
            }
            _ => self.is_modal = value.boolean(),
        }
        Ok(())
    }
}

/// Un `DialogoArchivo`.
#[derive(Debug, Clone, Default)]
pub struct FileDialog {
    /// Lo que dice su barra.
    pub title: Option<String>,
    /// El texto del botón que acepta.
    pub accept_label: Option<String>,
    /// Si bloquea la ventana mientras se ve.
    pub is_modal: bool,
    /// El archivo que sale elegido.
    pub initial_file: Option<String>,
    /// La carpeta donde empieza.
    pub initial_folder: Option<String>,
    /// El nombre que propone al guardar.
    pub initial_name: Option<String>,
    /// Qué archivos enseña: el nombre de cada filtro y sus patrones.
    pub filters: Vec<(String, Vec<String>)>,
    /// El que sale elegido.
    pub default_filter: Option<usize>,
}

impl Properties for FileDialog {
    fn read(&self, property: &str) -> Datum {
        match property {
            "titulo" => self.title.datum(),
            "etiqueta_aceptar" => self.accept_label.datum(),
            "modal" => self.is_modal.datum(),
            "archivo_inicial" => self.initial_file.datum(),
            "carpeta_inicial" => self.initial_folder.datum(),
            "nombre_inicial" => self.initial_name.datum(),
            "filtros" => Datum::Array(
                self.filters
                    .iter()
                    .map(|(name, patterns)| Datum::Array(vec![name.datum(), patterns.datum()]))
                    .collect(),
            ),
            _ => index_datum(self.default_filter),
        }
    }

    fn write(&mut self, property: &str, value: &Datum) -> Written {
        match property {
            "titulo" => self.title = value.optional_text(),
            "etiqueta_aceptar" => self.accept_label = value.optional_text(),
            "modal" => self.is_modal = value.boolean(),
            "archivo_inicial" => self.initial_file = value.optional_text(),
            "carpeta_inicial" => self.initial_folder = value.optional_text(),
            "nombre_inicial" => self.initial_name = value.optional_text(),
            "filtros" => {
                let filters: Vec<_> = value
                    .items()
                    .iter()
                    .map(|filter| (filter.items()[0].text(), filter.items()[1].texts()))
                    .collect();

                check_index(self.default_filter, filters.len())?;
                self.filters = filters;
            }
            _ => self.default_filter = chosen_index(value, self.filters.len())?,
        }
        Ok(())
    }
}

/// Lo elegido tiene que seguir existiendo.
fn check_index(index: Option<usize>, count: usize) -> Written {
    if index.is_some_and(|index| index >= count) {
        Err(Problem::InvalidValue)
    } else {
        Ok(())
    }
}
