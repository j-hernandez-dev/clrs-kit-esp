//! Textos que comparten varios mensajes.

/// «a», «b» y «c».
pub(crate) fn list_names<'a>(names: impl IntoIterator<Item = &'a str>) -> String {
    let quoted: Vec<_> = names.into_iter().map(|name| format!("«{name}»")).collect();

    match quoted.as_slice() {
        [] => String::new(),
        [only] => only.clone(),
        [others @ .., last] => format!("{} y {last}", others.join(", ")),
    }
}

/// El nombre que probablemente se quiso escribir: el mismo con otras mayúsculas, o el más parecido. Nada,
/// si ninguno se parece.
pub(crate) fn find_similar<'a>(
    written: &str,
    candidates: impl IntoIterator<Item = &'a str>,
) -> Option<&'a str> {
    // Un nombre corto se parece a demasiadas palabras.
    let mut limit = match written.len() {
        ..4 => 1,
        4..6 => 2,
        _ => 3,
    };
    let mut best = None;

    for candidate in candidates {
        let distance = edit_distance(written.as_bytes(), candidate.as_bytes());

        if distance < limit {
            best = Some(candidate);
            limit = distance;
        }
    }
    best
}

/// Cuántas letras hay que cambiar, quitar o añadir para pasar de un nombre a otro. No distingue mayúsculas.
fn edit_distance(left: &[u8], right: &[u8]) -> usize {
    let mut previous: Vec<_> = (0..=right.len()).collect();

    for (row, letter) in left.iter().enumerate() {
        let mut current = vec![row + 1];

        for (column, other) in right.iter().enumerate() {
            let change = usize::from(!letter.eq_ignore_ascii_case(other));

            current.push(
                (previous[column + 1] + 1)
                    .min(current[column] + 1)
                    .min(previous[column] + change),
            );
        }
        previous = current;
    }

    previous[right.len()]
}

/// Lo que se propone al final de un mensaje, si hay algo.
pub(crate) fn suggest(similar: Option<&str>) -> String {
    similar.map_or_else(String::new, |name| format!(" ¿Quisiste escribir «{name}»?"))
}

/// El texto de una cadena, con sus `\n`, `\t`, `\r`, `\b` y `\"` convertidos. Una barra doble no convierte
/// nada: se queda como está.
pub(crate) fn decode(literal: &str) -> String {
    let mut result = String::with_capacity(literal.len());
    let mut rest = literal;

    while let Some(start) = rest.find('\\') {
        let run = rest[start..]
            .bytes()
            .take_while(|&byte| byte == b'\\')
            .count();
        let after = &rest[start + run..];
        let escaped = match after.bytes().next() {
            _ if run > 1 => None,
            Some(b'n') => Some('\n'),
            Some(b't') => Some('\t'),
            Some(b'r') => Some('\r'),
            Some(b'b') => Some('\u{8}'),
            Some(b'"') => Some('"'),
            _ => None,
        };

        result.push_str(&rest[..start]);
        rest = if let Some(escaped) = escaped {
            result.push(escaped);
            &after[1..]
        } else {
            result.push_str(&rest[start..start + run]);
            after
        };
    }

    result + rest
}

#[cfg(test)]
mod tests {
    use super::{decode, find_similar, list_names};

    #[test]
    fn a_short_name_only_changes_its_case() {
        let names = ["Nodo", "Lista", "Persona", "XY"];

        assert_eq!(find_similar("persona", names), Some("Persona"));
        assert_eq!(find_similar("Perzoma", names), Some("Persona"));
        assert_eq!(find_similar("Node", names), Some("Nodo"));
        assert_eq!(find_similar("Nade", names), None);
        assert_eq!(find_similar("xy", names), Some("XY"));
        assert_eq!(find_similar("XZ", names), None);
    }

    #[test]
    fn a_text_converts_only_known_marks() {
        for (literal, text) in [
            (r"a\nb", "a\nb"),
            (r#"\"a\""#, "\"a\""),
            (r"C:\\n", r"C:\\n"),
            (r"\d\", r"\d\"),
            ("ñ\\tñ", "ñ\tñ"),
        ] {
            assert_eq!(decode(literal), text);
        }
    }

    #[test]
    fn names_are_listed_as_in_a_sentence() {
        assert_eq!(list_names(["a"]), "«a»");
        assert_eq!(list_names(["a", "b", "c"]), "«a», «b» y «c»");
    }
}
