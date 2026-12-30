//! Las teclas, con los nombres que reciben los programas: los de siempre en un escritorio, como `Return` o `ntilde`.

use clrs_vm::gui::{Content, Key as Told, Kind, Model};

/// Los nombres de los caracteres del 32 al 126.
const ASCII: [&str; 95] = [
    "space",
    "exclam",
    "quotedbl",
    "numbersign",
    "dollar",
    "percent",
    "ampersand",
    "apostrophe",
    "parenleft",
    "parenright",
    "asterisk",
    "plus",
    "comma",
    "minus",
    "period",
    "slash",
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "colon",
    "semicolon",
    "less",
    "equal",
    "greater",
    "question",
    "at",
    "A",
    "B",
    "C",
    "D",
    "E",
    "F",
    "G",
    "H",
    "I",
    "J",
    "K",
    "L",
    "M",
    "N",
    "O",
    "P",
    "Q",
    "R",
    "S",
    "T",
    "U",
    "V",
    "W",
    "X",
    "Y",
    "Z",
    "bracketleft",
    "backslash",
    "bracketright",
    "asciicircum",
    "underscore",
    "grave",
    "a",
    "b",
    "c",
    "d",
    "e",
    "f",
    "g",
    "h",
    "i",
    "j",
    "k",
    "l",
    "m",
    "n",
    "o",
    "p",
    "q",
    "r",
    "s",
    "t",
    "u",
    "v",
    "w",
    "x",
    "y",
    "z",
    "braceleft",
    "bar",
    "braceright",
    "asciitilde",
];

/// Los de los caracteres del 160 al 255, que son los de las lenguas de Europa occidental.
const LATIN: [&str; 96] = [
    "nobreakspace",
    "exclamdown",
    "cent",
    "sterling",
    "currency",
    "yen",
    "brokenbar",
    "section",
    "diaeresis",
    "copyright",
    "ordfeminine",
    "guillemotleft",
    "notsign",
    "hyphen",
    "registered",
    "macron",
    "degree",
    "plusminus",
    "twosuperior",
    "threesuperior",
    "acute",
    "mu",
    "paragraph",
    "periodcentered",
    "cedilla",
    "onesuperior",
    "masculine",
    "guillemotright",
    "onequarter",
    "onehalf",
    "threequarters",
    "questiondown",
    "Agrave",
    "Aacute",
    "Acircumflex",
    "Atilde",
    "Adiaeresis",
    "Aring",
    "AE",
    "Ccedilla",
    "Egrave",
    "Eacute",
    "Ecircumflex",
    "Ediaeresis",
    "Igrave",
    "Iacute",
    "Icircumflex",
    "Idiaeresis",
    "ETH",
    "Ntilde",
    "Ograve",
    "Oacute",
    "Ocircumflex",
    "Otilde",
    "Odiaeresis",
    "multiply",
    "Oslash",
    "Ugrave",
    "Uacute",
    "Ucircumflex",
    "Udiaeresis",
    "Yacute",
    "THORN",
    "ssharp",
    "agrave",
    "aacute",
    "acircumflex",
    "atilde",
    "adiaeresis",
    "aring",
    "ae",
    "ccedilla",
    "egrave",
    "eacute",
    "ecircumflex",
    "ediaeresis",
    "igrave",
    "iacute",
    "icircumflex",
    "idiaeresis",
    "eth",
    "ntilde",
    "ograve",
    "oacute",
    "ocircumflex",
    "otilde",
    "odiaeresis",
    "division",
    "oslash",
    "ugrave",
    "uacute",
    "ucircumflex",
    "udiaeresis",
    "yacute",
    "thorn",
    "ydiaeresis",
];

/// El nombre de la tecla que escribe un carácter.
pub fn name_of(character: char) -> String {
    let code = u32::from(character) as usize;

    match code {
        32..=126 => ASCII[code - 32].to_owned(),
        160..=255 => LATIN[code - 160].to_owned(),
        0x20AC => "EuroSign".to_owned(),
        _ => format!("U{code:04X}"),
    }
}

/// El nombre de una tecla de las que no escriben nada.
pub const fn special_name(key: egui::Key) -> Option<&'static str> {
    use egui::Key;

    Some(match key {
        Key::ArrowDown => "Down",
        Key::ArrowLeft => "Left",
        Key::ArrowRight => "Right",
        Key::ArrowUp => "Up",
        Key::Escape => "Escape",
        Key::Tab => "Tab",
        Key::Backspace => "BackSpace",
        Key::Enter => "Return",
        Key::Space => "space",
        Key::Insert => "Insert",
        Key::Delete => "Delete",
        Key::Home => "Home",
        Key::End => "End",
        Key::PageUp => "Page_Up",
        Key::PageDown => "Page_Down",
        Key::F1 => "F1",
        Key::F2 => "F2",
        Key::F3 => "F3",
        Key::F4 => "F4",
        Key::F5 => "F5",
        Key::F6 => "F6",
        Key::F7 => "F7",
        Key::F8 => "F8",
        Key::F9 => "F9",
        Key::F10 => "F10",
        Key::F11 => "F11",
        Key::F12 => "F12",
        _ => return None,
    })
}

/// Para qué le sirve una tecla al componente que tiene el teclado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Use {
    /// Para escribir en un campo de una línea: nadie más se entera.
    Writing,
    /// Para algo suyo: se entera él, pero no lo que lo contiene.
    Own,
    /// Para nada: se entera también lo que lo contiene.
    None,
}

/// Las teclas con las que se escribe y se corrige.
fn is_editing(key: &Told) -> bool {
    let has_command = key
        .modifiers
        .iter()
        .any(|modifier| modifier == "control" || modifier == "alt");

    match key.name.as_deref() {
        Some(
            "BackSpace" | "Delete" | "Left" | "Right" | "Home" | "End" | "Return" | "KP_Enter",
        ) => true,
        Some("a" | "c" | "v" | "x" | "y" | "z") if has_command => true,
        Some(name) => !has_command && writes(name),
        None => false,
    }
}

/// Si una tecla escribe un carácter.
fn writes(name: &str) -> bool {
    ASCII.contains(&name) || LATIN.contains(&name) || name == "EuroSign" || name.starts_with("U0")
}

pub fn use_of(model: &Model, index: usize, key: &Told) -> Use {
    let component = model.at(index);
    let name = key.name.as_deref().unwrap_or_default();
    let is_push = matches!(name, "Return" | "KP_Enter" | "space");
    let is_vertical = matches!(name, "Up" | "Down" | "Page_Up" | "Page_Down");
    let is_arrow = is_vertical || matches!(name, "Left" | "Right" | "Home" | "End");
    let own = |is_used: bool| if is_used { Use::Own } else { Use::None };

    match (&component.content, component.kind()) {
        (Content::Entry(_), _) if is_editing(key) => Use::Writing,
        (Content::NumberField(_) | Content::ComboBox(_) | Content::TimePicker(_), _) => {
            if is_editing(key) {
                Use::Writing
            } else {
                own(is_vertical)
            }
        }
        (Content::TextArea(area), _) => {
            own(is_editing(key) || is_arrow || (name == "Tab" && area.accepts_tab))
        }
        (Content::Button(_) | Content::Check(_) | Content::Switch(_), _) => own(is_push),
        (Content::Titled(_), Kind::Expander) => own(is_push),
        (Content::DropDown(_) | Content::MenuButton(_) | Content::ColorPicker(_), _) => {
            own(is_push || name == "Down")
        }
        (Content::Slider(_) | Content::Scrollbar(_) | Content::Calendar(_), _) => own(is_arrow),
        (Content::List(_) | Content::Table(_) | Content::Tree(_), _) => own(is_push || is_arrow),
        (Content::Sections(_) | Content::MenuBar(_) | Content::Breadcrumbs(_), _) => {
            own(is_push || matches!(name, "Left" | "Right" | "Down"))
        }
        _ => Use::None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_have_the_usual_names() {
        for (character, name) in [
            ('a', "a"),
            ('Z', "Z"),
            ('7', "7"),
            (' ', "space"),
            ('ñ', "ntilde"),
            ('Á', "Aacute"),
            ('€', "EuroSign"),
            ('ж', "U0436"),
        ] {
            assert_eq!(name_of(character), name);
        }
        assert_eq!(special_name(egui::Key::Enter), Some("Return"));
    }
}
