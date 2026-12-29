//! Explica lo que no se reconoce al separar los símbolos.

use catalogo::memory;

pub(crate) const UNCLOSED_COMMENT: &str =
    "Comentario de bloque sin cerrar: falta «*/» después de «/*».";
pub(crate) const STRAY_COMMENT_END: &str =
    "Cierre de comentario «*/» sin apertura: falta «/*» antes.";

/// Unas comillas sin su pareja, con el resto de su línea.
pub(crate) fn unclosed_text(text: &str) -> String {
    let hint = if text.ends_with("\\\"") {
        " «\\\"» pone unas comillas dentro del texto; no cierra la cadena."
    } else {
        ""
    };

    format!("Falta cerrar la cadena con comillas dobles en la misma línea.{hint}")
}

/// Uno o varios caracteres seguidos que no forman ningún símbolo.
pub(crate) fn unknown(source: &str, offset: usize, text: &str) -> String {
    let first = text.chars().next().unwrap_or_default();

    // Nombrarlo es la única forma de saber cuál es: no se ve en el editor.
    if text.chars().all(is_invisible) {
        return format!(
            "Hay un carácter invisible que CLRS no reconoce (U+{:04X}). Bórralo o cámbialo por un espacio normal.",
            u32::from(first)
        );
    }

    let subject = if text.chars().nth(1).is_none() {
        "Carácter no reconocido"
    } else {
        "Secuencia no reconocida"
    };
    let before = source[..offset].rsplit('\n').next().unwrap_or_default();
    let hint = if text == "&" && expects_value(before) {
        explain_address(&source[offset + 1..])
    } else {
        explain(text)
    };

    format!("{subject}: «{text}».{hint}")
}

/// Espacios que no son el normal, caracteres de control y marcas sin dibujo.
fn is_invisible(character: char) -> bool {
    character.is_control()
        || character.is_whitespace()
        || matches!(
            u32::from(character),
            0xad | 0x600..=0x605
                | 0x61c
                | 0x6dd
                | 0x70f
                | 0x890..=0x891
                | 0x8e2
                | 0x180e
                | 0x200b..=0x200f
                | 0x202a..=0x202e
                | 0x2060..=0x2064
                | 0x2066..=0x206f
                | 0xfeff
                | 0xfff9..=0xfffb
                | 0x110bd
                | 0x110cd
                | 0x13430..=0x1343f
                | 0x1bca0..=0x1bca3
                | 0x1d173..=0x1d17a
                | 0xe0001
                | 0xe0020..=0xe007f
        )
}

/// Si lo escrito antes en la línea pide un valor: ahí «&» no une dos condiciones.
fn expects_value(before: &str) -> bool {
    let before = before.trim_end_matches([' ', '\t']);

    before.is_empty()
        || before.ends_with(['=', '(', ',', '[', '+', '-', '<', '>'])
        || ["escribir", "retornar"].iter().any(|word| {
            before
                .strip_suffix(word)
                .is_some_and(|rest| !rest.ends_with(is_word))
        })
}

fn is_word(character: char) -> bool {
    character.is_ascii_alphanumeric() || character == '_'
}

/// `&datos[1]` o `&x.clave`.
fn explain_address(rest: &str) -> String {
    let place = selected_place(rest).unwrap_or("datos[0]");

    format!(
        " La dirección de una posición la da «{}({place})».",
        memory::ADDRESS
    )
}

/// Un nombre seguido de al menos un índice o un campo.
fn selected_place(text: &str) -> Option<&str> {
    let word = |from: usize| {
        let length = text[from..]
            .find(|c| !is_word(c))
            .unwrap_or(text.len() - from);
        (length > 0).then_some(from + length)
    };
    let name_end = word(0)?;
    let mut end = name_end;

    loop {
        let rest = &text[end..];
        let next = if rest.starts_with('[') {
            rest.find([']', '\n'])
                .filter(|&close| rest[close..].starts_with(']'))
                .map(|close| end + close + 1)
        } else if rest.starts_with('.') {
            word(end + 1)
        } else {
            None
        };

        match next {
            Some(next) => end = next,
            None => return (end > name_end).then(|| &text[..end]),
        }
    }
}

/// Cómo se escribe en CLRS lo que se suele traer de otro lenguaje o del libro.
fn explain(text: &str) -> String {
    let equivalent = match text {
        "≤" => "<=",
        "≥" => ">=",
        "≠" => "!=",
        "←" => "=",
        "×" => "*",
        "÷" => "/",
        "−" => "-",
        "&" | "&&" => "y",
        "|" | "||" => "o",
        "!" => "no",
        "#" => "//",
        _ => "",
    };

    if !equivalent.is_empty() {
        format!(" En CLRS se escribe «{equivalent}».")
    } else if text.chars().all(|c| "'`´‘’“”„«»".contains(c)) {
        " Las cadenas van entre comillas dobles: \"texto\".".to_owned()
    } else if text.starts_with(char::is_alphabetic) {
        " Los nombres sólo llevan letras sin acento ni «ñ», números y «_».".to_owned()
    } else {
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::unknown;

    fn message(source: &str, text: &str) -> String {
        unknown(source, source.find(text).unwrap(), text)
    }

    #[test]
    fn an_address_shows_the_place_that_was_written() {
        for (source, place) in [
            ("p = &datos[i + 1].clave)", "datos[i + 1].clave"),
            ("escribir &x", "datos[0]"),
            ("F(&x.y[2", "x.y"),
            ("&a[1\n]", "datos[0]"),
        ] {
            assert!(
                message(source, "&").contains(&format!("«Direccion({place})»")),
                "{source}"
            );
        }
        assert!(message("si a & b", "&").ends_with("se escribe «y»."));
        assert!(message("describir & b", "&").ends_with("se escribe «y»."));
    }

    #[test]
    fn invisible_characters_are_named_by_their_code() {
        for (character, code) in [
            ('\u{a0}', "U+00A0"),
            ('\u{feff}', "U+FEFF"),
            ('\r', "U+000D"),
        ] {
            assert!(message(&character.to_string(), &character.to_string()).contains(code));
        }
    }
}
