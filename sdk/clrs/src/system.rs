//! Lo que hay que pedir a cada sistema.
#![allow(
    unsafe_code,
    reason = "son llamadas al sistema con datos que no salen de aquí"
)]

use std::sync::OnceLock;

/// Lo que se hace al interrumpir el programa.
type Handler = Box<dyn Fn() + Send + Sync>;

static HANDLER: OnceLock<Handler> = OnceLock::new();

/// Hace algo cuando la persona pulsa `Ctrl` + `C`, o cuando se cierra la terminal. Sólo vale lo primero que se pida.
///
/// Hay que llamarla antes de abrir otros hilos.
pub fn on_interrupt(handler: impl Fn() + Send + Sync + 'static) {
    if HANDLER.set(Box::new(handler)).is_ok() {
        own::watch_interrupts();
    }
}

/// Prepara la terminal para que entienda los colores. Dice si puede.
pub fn enable_colors() -> bool {
    own::enable_colors()
}

/// Un programa que se abrió sin consola usa la de quien lo abrió, si tiene. Dice si hay dónde escribir.
pub fn join_console() -> bool {
    own::join_console()
}

fn interrupt() {
    if let Some(handler) = HANDLER.get() {
        handler();
    }
}

#[cfg(windows)]
mod own {
    use windows::Win32::System::Console::{
        ATTACH_PARENT_PROCESS, AttachConsole, CONSOLE_MODE, ENABLE_VIRTUAL_TERMINAL_PROCESSING,
        GetConsoleMode, GetStdHandle, STD_ERROR_HANDLE, STD_HANDLE, STD_OUTPUT_HANDLE,
        SetConsoleCtrlHandler, SetConsoleMode,
    };
    use windows::core::BOOL;

    unsafe extern "system" fn handle(_: u32) -> BOOL {
        super::interrupt();
        true.into()
    }

    pub fn watch_interrupts() {
        // Si no se puede, `Ctrl` + `C` lo termina sin más.
        // SAFETY: `handle` existe mientras exista el programa.
        let _ = unsafe { SetConsoleCtrlHandler(Some(handle), true) };
    }

    pub fn enable_colors() -> bool {
        [STD_OUTPUT_HANDLE, STD_ERROR_HANDLE]
            .into_iter()
            .all(|kind| {
                let mut mode = CONSOLE_MODE::default();
                // SAFETY: sólo se pregunta y se cambia el modo de la consola del programa.
                unsafe {
                    let Ok(handle) = GetStdHandle(kind) else {
                        return false;
                    };

                    // Lo que no es una consola no tiene modo, ni colores.
                    GetConsoleMode(handle, &raw mut mode).is_err()
                        || SetConsoleMode(handle, mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING).is_ok()
                }
            })
    }

    pub fn join_console() -> bool {
        has_handle(STD_ERROR_HANDLE)
            // SAFETY: sólo se une a una consola que ya existe.
            || (unsafe { AttachConsole(ATTACH_PARENT_PROCESS) }.is_ok()
                && has_handle(STD_ERROR_HANDLE))
    }

    fn has_handle(kind: STD_HANDLE) -> bool {
        // SAFETY: sólo pregunta.
        unsafe { GetStdHandle(kind) }.is_ok_and(|handle| !handle.is_invalid())
    }
}

#[cfg(not(windows))]
mod own {
    use std::mem::MaybeUninit;
    use std::ptr;
    use std::thread;

    /// Las que llegan al pulsar `Ctrl` + `C`, al pedir que termine y al cerrar la terminal.
    const SIGNALS: [i32; 3] = [libc::SIGINT, libc::SIGTERM, libc::SIGHUP];

    pub fn watch_interrupts() {
        let mut signals = MaybeUninit::uninit();
        // SAFETY: `sigemptyset` prepara el conjunto antes de que se use.
        let signals = unsafe {
            libc::sigemptyset(signals.as_mut_ptr());
            for signal in SIGNALS {
                libc::sigaddset(signals.as_mut_ptr(), signal);
            }
            signals.assume_init()
        };

        // Ningún hilo las atiende por su cuenta: las espera uno, que puede hacer cualquier cosa.
        // SAFETY: el conjunto está preparado, y no se pide el anterior.
        unsafe { libc::pthread_sigmask(libc::SIG_BLOCK, &raw const signals, ptr::null_mut()) };

        let watcher = thread::Builder::new()
            .name("interrupciones".to_owned())
            .spawn(move || {
                loop {
                    let mut signal = 0;

                    // SAFETY: los dos datos existen mientras dura la llamada.
                    if unsafe { libc::sigwait(&raw const signals, &raw mut signal) } == 0 {
                        super::interrupt();
                    }
                }
            });

        if watcher.is_err() {
            // Sin nadie que las espere, que hagan lo de siempre.
            // SAFETY: el conjunto está preparado.
            unsafe {
                libc::pthread_sigmask(libc::SIG_UNBLOCK, &raw const signals, ptr::null_mut());
            }
        }
    }

    pub const fn enable_colors() -> bool {
        true
    }

    pub const fn join_console() -> bool {
        true
    }
}
