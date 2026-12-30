//! Los diálogos del instalador, que son los del propio Windows: se ven como los demás y los lee cualquier lector de pantalla.
#![allow(
    unsafe_code,
    reason = "son llamadas al sistema con datos que no salen de aquí"
)]

use std::ptr;
use std::thread::{self, ScopedJoinHandle};

use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, S_FALSE, S_OK, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Controls::{
    TASKDIALOG_BUTTON, TASKDIALOG_FLAGS, TASKDIALOG_NOTIFICATIONS, TASKDIALOGCONFIG,
    TASKDIALOGCONFIG_0, TD_ERROR_ICON, TDCBF_CANCEL_BUTTON, TDCBF_CLOSE_BUTTON,
    TDF_ALLOW_DIALOG_CANCELLATION, TDF_CALLBACK_TIMER, TDF_SHOW_MARQUEE_PROGRESS_BAR,
    TDF_SIZE_TO_CONTENT, TDF_USE_HICON_MAIN, TDF_VERIFICATION_FLAG_CHECKED, TDM_CLICK_BUTTON,
    TDM_ENABLE_BUTTON, TDM_SET_PROGRESS_BAR_MARQUEE, TDN_BUTTON_CLICKED, TDN_CREATED, TDN_TIMER,
    TaskDialogIndirect,
};
use windows::Win32::UI::WindowsAndMessaging::{HICON, IDCLOSE, LoadIconW, SendMessageW};
use windows::core::{BOOL, HRESULT, HSTRING, PCWSTR};

/// El botón que hace lo que se pregunta.
const ACCEPT: i32 = 100;
/// El icono del programa, en sus recursos.
const ICON: usize = 1;

/// Lo que se lee en un diálogo.
pub struct Text<'a> {
    /// En la barra de título.
    pub title: &'a str,
    /// Lo principal, en una línea.
    pub heading: &'a str,
    /// Lo demás.
    pub body: &'a str,
}

/// Pregunta antes de hacer algo. `accept` es lo que dice el botón, y `option`, una casilla que empieza marcada. Da si está
/// marcada, o nada si se cancela.
pub fn ask(text: &Text<'_>, accept: &str, option: Option<&str>) -> Option<bool> {
    let words = Words::new(text);
    let (accept, option) = (HSTRING::from(accept), option.map(HSTRING::from));
    let buttons = [TASKDIALOG_BUTTON {
        nButtonID: ACCEPT,
        pszButtonText: PCWSTR(accept.as_ptr()),
    }];
    let mut flags = TDF_ALLOW_DIALOG_CANCELLATION;

    if option.is_some() {
        flags |= TDF_VERIFICATION_FLAG_CHECKED;
    }

    let config = TASKDIALOGCONFIG {
        dwCommonButtons: TDCBF_CANCEL_BUTTON,
        cButtons: 1,
        pButtons: buttons.as_ptr(),
        nDefaultButton: ACCEPT,
        pszVerificationText: option
            .as_ref()
            .map_or(PCWSTR::null(), |option| PCWSTR(option.as_ptr())),
        ..words.config(flags)
    };
    let (button, is_checked) = open(&config)?;

    (button == ACCEPT).then_some(is_checked)
}

/// Enseña algo, con un botón para cerrarlo.
pub fn show(text: &Text<'_>, is_error: bool) {
    let words = Words::new(text);
    let own = words.config(TDF_ALLOW_DIALOG_CANCELLATION);

    open(&TASKDIALOGCONFIG {
        dwCommonButtons: TDCBF_CLOSE_BUTTON,
        dwFlags: if is_error {
            TDF_ALLOW_DIALOG_CANCELLATION | TDF_SIZE_TO_CONTENT
        } else {
            own.dwFlags
        },
        Anonymous1: if is_error {
            TASKDIALOGCONFIG_0 {
                pszMainIcon: TD_ERROR_ICON,
            }
        } else {
            own.Anonymous1
        },
        ..own
    });
}

/// Hace algo mientras enseña que se está haciendo.
pub fn wait<T: Send>(text: &Text<'_>, work: impl FnOnce() -> T + Send) -> T {
    thread::scope(|scope| {
        let working = scope.spawn(work);
        let words = Words::new(text);
        let config = TASKDIALOGCONFIG {
            dwCommonButtons: TDCBF_CLOSE_BUTTON,
            pfCallback: Some(watch::<T>),
            lpCallbackData: (&raw const working) as isize,
            ..words.config(TDF_SHOW_MARQUEE_PROGRESS_BAR | TDF_CALLBACK_TIMER)
        };

        // Si no se puede enseñar, se hace igual.
        open(&config);
        working.join().expect("el trabajo no falla por dentro")
    })
}

/// Lo que pasa en el diálogo de `wait`: se cierra solo al terminar, y no antes.
unsafe extern "system" fn watch<T>(
    window: HWND,
    event: TASKDIALOG_NOTIFICATIONS,
    _: WPARAM,
    _: LPARAM,
    data: isize,
) -> HRESULT {
    // SAFETY: el hilo existe hasta que se cierra el diálogo.
    let is_done = unsafe { &*(data as *const ScopedJoinHandle<'_, T>) }.is_finished();
    let send = |message: i32, first: usize, second: isize| {
        // SAFETY: es la ventana que avisa, que sigue abierta.
        unsafe {
            SendMessageW(
                window,
                message.cast_unsigned(),
                Some(WPARAM(first)),
                Some(LPARAM(second)),
            );
        }
    };
    let close = IDCLOSE.0.cast_unsigned() as usize;

    match event {
        TDN_CREATED => {
            send(TDM_SET_PROGRESS_BAR_MARQUEE.0, 1, 0);
            send(TDM_ENABLE_BUTTON.0, close, 0);
        }
        TDN_TIMER if is_done => send(TDM_CLICK_BUTTON.0, close, 0),
        TDN_BUTTON_CLICKED if !is_done => return S_FALSE,
        _ => {}
    }
    S_OK
}

/// Los textos, como los necesita Windows. Tienen que durar lo que dure el diálogo.
struct Words([HSTRING; 3]);

impl Words {
    fn new(text: &Text<'_>) -> Self {
        Self([text.title, text.heading, text.body].map(HSTRING::from))
    }

    fn config(&self, flags: TASKDIALOG_FLAGS) -> TASKDIALOGCONFIG {
        let [title, heading, body] = self.0.each_ref().map(|text| PCWSTR(text.as_ptr()));
        let (instance, icon) = own_icon();

        TASKDIALOGCONFIG {
            cbSize: u32::try_from(size_of::<TASKDIALOGCONFIG>()).expect("cabe"),
            hInstance: instance,
            dwFlags: flags | TDF_SIZE_TO_CONTENT | TDF_USE_HICON_MAIN,
            pszWindowTitle: title,
            Anonymous1: TASKDIALOGCONFIG_0 { hMainIcon: icon },
            pszMainInstruction: heading,
            pszContent: body,
            ..TASKDIALOGCONFIG::default()
        }
    }
}

fn own_icon() -> (HINSTANCE, HICON) {
    // SAFETY: el icono está en los recursos de este programa. Sin él, el diálogo se ve sin icono.
    unsafe {
        let instance = GetModuleHandleW(None).map_or_else(|_| HINSTANCE::default(), Into::into);
        let icon = LoadIconW(Some(instance), PCWSTR(ptr::without_provenance(ICON)));

        (instance, icon.unwrap_or_default())
    }
}

/// Enseña un diálogo hasta que se cierra. Da el botón que se pulsó y si la casilla quedó marcada.
fn open(config: &TASKDIALOGCONFIG) -> Option<(i32, bool)> {
    let (mut button, mut is_checked) = (0, BOOL::default());

    // SAFETY: lo que nombra la configuración existe mientras dura la llamada.
    unsafe {
        TaskDialogIndirect(
            config,
            Some(&raw mut button),
            None,
            Some(&raw mut is_checked),
        )
    }
    .ok()?;
    Some((button, is_checked.as_bool()))
}
