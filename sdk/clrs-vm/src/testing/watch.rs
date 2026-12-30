//! El tiempo que puede tardar cada paso de unas pruebas.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// Avisa a un programa de que se agotó su tiempo. Otro hilo mira el reloj, para que al programa sólo le cueste mirar el aviso.
#[derive(Default)]
pub(super) struct Watch {
    state: Mutex<State>,
    changed: Condvar,
    expired: AtomicBool,
}

#[derive(Default)]
struct State {
    /// Cuándo se agota el tiempo del paso en marcha.
    deadline: Option<Instant>,
    is_closed: bool,
}

/// Termina el hilo aunque algo falle.
pub(super) struct Closing<'a>(pub &'a Watch);

impl Drop for Closing<'_> {
    fn drop(&mut self) {
        self.0.change(|state| state.is_closed = true);
    }
}

impl Watch {
    /// El aviso, para [`crate::machine::Stop`].
    pub fn expired(&self) -> &AtomicBool {
        &self.expired
    }

    /// Empieza un paso.
    pub fn start(&self, limit: Duration) {
        self.change(|state| {
            self.expired.store(false, Ordering::Relaxed);
            state.deadline = Instant::now().checked_add(limit);
        });
    }

    /// El paso terminó.
    pub fn finish(&self) {
        // No hace falta despertar al hilo: cuando lo haga, verá que ya no hay nada que esperar.
        self.lock().deadline = None;
    }

    /// Mira el reloj hasta que se cierra.
    pub fn run(&self) {
        let mut state = self.lock();

        while !state.is_closed {
            state = match state.deadline {
                None => self
                    .changed
                    .wait(state)
                    .unwrap_or_else(PoisonError::into_inner),
                Some(deadline) => {
                    let remaining = deadline.saturating_duration_since(Instant::now());

                    if remaining.is_zero() {
                        self.expired.store(true, Ordering::Relaxed);
                        state.deadline = None;
                        state
                    } else {
                        self.changed
                            .wait_timeout(state, remaining)
                            .unwrap_or_else(PoisonError::into_inner)
                            .0
                    }
                }
            };
        }
    }

    fn change(&self, change: impl FnOnce(&mut State)) {
        change(&mut self.lock());
        self.changed.notify_one();
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
