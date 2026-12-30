//! Un programa con ventanas en marcha: lo que comparte con quien las muestra.

use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use super::model::Model;

/// Quien muestra las ventanas de un programa, en otro hilo.
pub trait Screen {
    /// Empieza a mostrar los componentes de un programa. Falla si no hay dónde: el motivo es para la persona.
    fn open(&self, shared: &Arc<Shared>) -> Result<(), String>;

    /// Puede haber algo distinto que mostrar.
    fn refresh(&self);

    /// El programa terminó.
    fn close(&self);
}

/// Los componentes de un programa, compartidos entre él y quien los muestra.
#[derive(Debug)]
pub struct Shared {
    model: Mutex<Model>,
    /// Hay algo nuevo para el programa.
    news: Condvar,
}

impl Shared {
    /// Comparte unos componentes.
    pub const fn new(model: Model) -> Self {
        Self {
            model: Mutex::new(model),
            news: Condvar::new(),
        }
    }

    /// Los componentes, mientras no se suelten. Quien los pida desde el otro hilo espera.
    pub fn lock(&self) -> MutexGuard<'_, Model> {
        self.model.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Hay algo nuevo: si el programa está esperando, lo mira.
    pub fn wake(&self) {
        self.lock().is_awake = true;
        self.news.notify_all();
    }

    /// No se pudo abrir una ventana: el programa se detiene.
    pub fn fail(&self, reason: String) {
        self.lock().failure = Some(reason);
        self.wake();
    }

    /// Espera a que no quede nada abierto, o a que no se pueda abrir.
    pub fn wait_until_closed(&self) {
        let mut model = self.lock();

        while model.is_running() && model.failure.is_none() {
            model = self.wait(model, None);
        }
    }

    /// Suelta los componentes hasta que haya algo nuevo o pase ese tiempo.
    pub(crate) fn wait<'m>(
        &self,
        model: MutexGuard<'m, Model>,
        limit: Option<Duration>,
    ) -> MutexGuard<'m, Model> {
        match limit {
            None => self
                .news
                .wait(model)
                .unwrap_or_else(PoisonError::into_inner),
            Some(limit) => {
                self.news
                    .wait_timeout(model, limit)
                    .unwrap_or_else(PoisonError::into_inner)
                    .0
            }
        }
    }
}
