//! Las teclas que da el sistema, con los nombres y los números que reciben los programas.

use clrs_vm::gui::Key as Told;
use winit::event::{ElementState, KeyEvent};
use winit::keyboard::{Key, KeyLocation, ModifiersState, NamedKey};

use crate::keys::name_of;

/// Las teclas y los botones que se mantienen.
#[derive(Debug, Clone, Copy, Default)]
pub struct Held {
    pub modifiers: ModifiersState,
    /// Los botones del puntero, del primero al quinto.
    pub buttons: [bool; 5],
}

/// Cómo se cuenta una tecla a un programa.
pub fn told(event: &KeyEvent, held: &Held) -> Told {
    Told {
        name: name(event),
        code: code(event),
        modifiers: modifiers(event, held),
    }
}

fn name(event: &KeyEvent) -> Option<String> {
    let is_right = event.location == KeyLocation::Right;
    let is_pad = event.location == KeyLocation::Numpad;
    let side = |left: &str, right: &str| if is_right { right } else { left }.to_owned();

    match &event.logical_key {
        Key::Character(text) => {
            let mut characters = text.chars();
            let first = characters.next()?;

            if characters.next().is_some() {
                return None;
            }
            Some(if is_pad {
                pad_name(first).map_or_else(|| name_of(first), str::to_owned)
            } else {
                name_of(first)
            })
        }
        Key::Dead(accent) => dead_name(accent.as_ref().copied()?).map(str::to_owned),
        Key::Named(key) => Some(match key {
            NamedKey::Shift => side("Shift_L", "Shift_R"),
            NamedKey::Control => side("Control_L", "Control_R"),
            NamedKey::Alt => side("Alt_L", "Alt_R"),
            NamedKey::Super => side("Super_L", "Super_R"),
            NamedKey::Enter if is_pad => "KP_Enter".to_owned(),
            _ if is_pad => format!("KP_{}", named(*key)?),
            _ => named(*key)?.to_owned(),
        }),
        Key::Unidentified(_) => None,
    }
}

/// Las teclas del teclado de números.
const fn pad_name(character: char) -> Option<&'static str> {
    Some(match character {
        '0' => "KP_0",
        '1' => "KP_1",
        '2' => "KP_2",
        '3' => "KP_3",
        '4' => "KP_4",
        '5' => "KP_5",
        '6' => "KP_6",
        '7' => "KP_7",
        '8' => "KP_8",
        '9' => "KP_9",
        '+' => "KP_Add",
        '-' => "KP_Subtract",
        '*' => "KP_Multiply",
        '/' => "KP_Divide",
        '.' | ',' => "KP_Decimal",
        _ => return None,
    })
}

/// Los acentos que esperan a una letra.
const fn dead_name(accent: char) -> Option<&'static str> {
    Some(match accent {
        '´' | '\'' => "dead_acute",
        '`' => "dead_grave",
        '^' => "dead_circumflex",
        '¨' | '"' => "dead_diaeresis",
        '~' | '˜' => "dead_tilde",
        '¸' => "dead_cedilla",
        '°' | '˚' => "dead_abovering",
        _ => return None,
    })
}

const fn named(key: NamedKey) -> Option<&'static str> {
    Some(match key {
        NamedKey::Enter => "Return",
        NamedKey::Tab => "Tab",
        NamedKey::Space => "space",
        NamedKey::Backspace => "BackSpace",
        NamedKey::Escape => "Escape",
        NamedKey::Delete => "Delete",
        NamedKey::Insert => "Insert",
        NamedKey::Home => "Home",
        NamedKey::End => "End",
        NamedKey::PageUp => "Page_Up",
        NamedKey::PageDown => "Page_Down",
        NamedKey::ArrowUp => "Up",
        NamedKey::ArrowDown => "Down",
        NamedKey::ArrowLeft => "Left",
        NamedKey::ArrowRight => "Right",
        NamedKey::CapsLock => "Caps_Lock",
        NamedKey::NumLock => "Num_Lock",
        NamedKey::ScrollLock => "Scroll_Lock",
        NamedKey::AltGraph => "ISO_Level3_Shift",
        NamedKey::PrintScreen => "Print",
        NamedKey::Pause => "Pause",
        NamedKey::ContextMenu => "Menu",
        NamedKey::Clear => "Clear",
        NamedKey::Help => "Help",
        NamedKey::AudioVolumeMute => "AudioMute",
        NamedKey::AudioVolumeDown => "AudioLowerVolume",
        NamedKey::AudioVolumeUp => "AudioRaiseVolume",
        NamedKey::MediaPlayPause => "AudioPlay",
        NamedKey::MediaStop => "AudioStop",
        NamedKey::MediaTrackNext => "AudioNext",
        NamedKey::MediaTrackPrevious => "AudioPrev",
        NamedKey::F1 => "F1",
        NamedKey::F2 => "F2",
        NamedKey::F3 => "F3",
        NamedKey::F4 => "F4",
        NamedKey::F5 => "F5",
        NamedKey::F6 => "F6",
        NamedKey::F7 => "F7",
        NamedKey::F8 => "F8",
        NamedKey::F9 => "F9",
        NamedKey::F10 => "F10",
        NamedKey::F11 => "F11",
        NamedKey::F12 => "F12",
        _ => return None,
    })
}

/// Lo que se mantenía antes de esta tecla, en el orden de siempre.
fn modifiers(event: &KeyEvent, held: &Held) -> Vec<String> {
    // El sistema ya cuenta la que se acaba de pulsar, y ya no la que se acaba de soltar.
    let was = |key: NamedKey, is_held: bool| {
        if event.logical_key == Key::Named(key) && !event.repeat {
            event.state == ElementState::Released
        } else {
            is_held
        }
    };
    let keys = held.modifiers;

    [
        (was(NamedKey::Shift, keys.shift_key()), "shift"),
        (is_caps_locked(), "lock"),
        (was(NamedKey::Control, keys.control_key()), "control"),
        (was(NamedKey::Alt, keys.alt_key()), "alt"),
        (held.buttons[0], "button1"),
        (held.buttons[1], "button2"),
        (held.buttons[2], "button3"),
        (held.buttons[3], "button4"),
        (held.buttons[4], "button5"),
        (was(NamedKey::Super, keys.super_key()), "super"),
    ]
    .into_iter()
    .filter(|(is_held, _)| *is_held)
    .map(|(_, name)| name.to_owned())
    .collect()
}

/// El número de una tecla en Windows.
#[cfg(windows)]
#[allow(unsafe_code, reason = "sólo pregunta al sistema por un número")]
fn code(event: &KeyEvent) -> i32 {
    use windows::Win32::UI::Input::KeyboardAndMouse::{MAPVK_VSC_TO_VK_EX, MapVirtualKeyW};
    use winit::platform::scancode::PhysicalKeyExtScancode;

    let Some(scan) = event.physical_key.to_scancode() else {
        return 0;
    };
    // SAFETY: recibe dos números y da otro.
    let code = unsafe { MapVirtualKeyW(scan, MAPVK_VSC_TO_VK_EX) };

    i32::try_from(code).unwrap_or_default()
}

/// El número de una tecla en un escritorio de Linux, que suma 8 al del núcleo.
#[cfg(not(windows))]
fn code(event: &KeyEvent) -> i32 {
    use winit::platform::scancode::PhysicalKeyExtScancode;

    event
        .physical_key
        .to_scancode()
        .and_then(|scan| i32::try_from(scan + 8).ok())
        .unwrap_or_default()
}

#[cfg(windows)]
#[allow(unsafe_code, reason = "sólo pregunta al sistema por una tecla")]
fn is_caps_locked() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CAPITAL};

    // SAFETY: recibe un número y da otro.
    let state = unsafe { GetKeyState(i32::from(VK_CAPITAL.0)) };

    state & 1 != 0
}

/// En Linux no hay una forma común de saberlo.
#[cfg(not(windows))]
const fn is_caps_locked() -> bool {
    false
}
