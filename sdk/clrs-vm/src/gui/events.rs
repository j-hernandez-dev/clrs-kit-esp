//! Lo que llega al programa desde sus componentes.

use super::component::Callback;
use super::content::Content;
use super::datum::Datum;
use super::model::Model;

/// Algo que el programa tiene que atender. Se atiende de uno en uno y en orden.
#[derive(Debug, Clone, PartialEq)]
pub enum Notice {
    /// Ocurrió algo.
    Event {
        /// En qué componente.
        component: usize,
        /// Qué función lo atiende.
        callback: Callback,
        /// Lo que recibe, después del identificador del componente.
        values: Vec<Datum>,
    },
    /// Se cerró un diálogo que alguien esperaba.
    Answer {
        /// Cuál.
        operation: u64,
        /// Lo que se eligió.
        value: Datum,
    },
}

/// Algo que no se hace hasta que el programa lo decida. Si una de las funciones devuelve VERDAD, no se hace.
#[derive(Debug, Clone)]
pub struct Request {
    /// Las funciones que lo deciden, en orden, y de qué componente es cada una.
    pub callbacks: Vec<(usize, Callback)>,
    /// Lo que reciben, después del identificador del componente.
    pub values: Vec<Datum>,
    /// Lo que se hace si ninguna se opone.
    pub default: DefaultAction,
    /// Si lo pidió el programa, y no la persona.
    pub is_from_program: bool,
}

/// Lo que ocurre si el programa no se opone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DefaultAction {
    /// Se cierra esa ventana.
    Close(usize),
    /// Se abre ese enlace.
    OpenLink(usize),
    /// Lo decide quien la muestra, que espera la respuesta a esa pregunta.
    Reply(u64),
}

impl Model {
    /// Lo siguiente que tiene que atender el programa.
    pub fn take_notice(&mut self) -> Option<Notice> {
        self.notices.pop_front()
    }

    /// Si ocurrió algo desde la última vez que se preguntó.
    pub(crate) fn has_news(&mut self) -> bool {
        std::mem::take(&mut self.is_awake)
            || self.failure.is_some()
            || !self.notices.is_empty()
            || !self.requests.is_empty()
    }

    /// Por qué no se pudo abrir una ventana, si no se pudo.
    pub(crate) fn take_failure(&mut self) -> Option<String> {
        self.failure.take()
    }

    /// Lo siguiente que tiene que decidir. Va antes que lo demás: alguien espera la respuesta.
    pub fn take_request(&mut self) -> Option<Request> {
        self.requests.pop_front()
    }

    /// El programa ya decidió.
    pub fn finish_request(&mut self, request: &Request, is_prevented: bool) {
        match request.default {
            DefaultAction::Close(window) if is_prevented => {
                self.at_mut(window).is_closing = false;
            }
            DefaultAction::Close(window) => self.finish_closing(window),
            DefaultAction::OpenLink(link) => {
                if !is_prevented {
                    self.open_link(link);
                }
            }
            DefaultAction::Reply(question) => {
                self.change();
                self.replies.push((question, is_prevented));
            }
        }
        if request.is_from_program {
            self.open_calls -= 1;
            self.tell_provoked();
        }
    }
    fn open_link(&mut self, index: usize) {
        self.change();
        if let Content::Button(button) = &mut self.at_mut(index).content
            && let Some(link) = &mut button.link
        {
            link.is_visited = true;

            let address = link.address.clone();

            self.links.push(address);
        }
    }
}
