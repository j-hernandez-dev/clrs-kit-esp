//! Los comentarios de un texto, aunque el programa tenga errores. Siguen las reglas del compilador: dentro de una cadena no
//! hay comentarios, y ella termina en su línea aunque le falten las comillas.

/// Un comentario. Las posiciones son bytes, y no incluye el final.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Comment {
    /// Dónde empieza.
    pub start: usize,
    /// Dónde termina.
    pub end: usize,
    /// Si es `/* … */`, y no `// …`.
    pub is_block: bool,
    /// Si termina. Uno de bloque sin cerrar llega hasta el final del texto.
    pub is_closed: bool,
}

/// Todos los comentarios, en orden.
pub fn find_comments(source: &str) -> Vec<Comment> {
    let bytes = source.as_bytes();
    let line_end = |from: usize| {
        bytes[from..]
            .iter()
            .position(|byte| matches!(byte, b'\n' | b'\r'))
            .map_or(bytes.len(), |length| from + length)
    };
    let mut comments = Vec::new();
    let mut index = 0;

    while index < bytes.len() {
        let next = bytes.get(index + 1).copied();

        index = match (bytes[index], next) {
            (b'/', Some(b'/')) => {
                let end = line_end(index);

                comments.push(Comment {
                    start: index,
                    end,
                    is_block: false,
                    is_closed: true,
                });
                end
            }
            (b'/', Some(b'*')) => {
                let close = source[index + 2..].find("*/");
                let end = close.map_or(bytes.len(), |length| index + length + 4);

                comments.push(Comment {
                    start: index,
                    end,
                    is_block: true,
                    is_closed: close.is_some(),
                });
                end
            }
            // Uno suelto no abre nada.
            (b'*', Some(b'/')) => index + 2,
            (b'"', _) => text_end(bytes, index, line_end(index)),
            _ => index + 1,
        };
    }
    comments
}

/// Dónde termina la cadena que empieza en un lugar, sin pasar de su línea.
fn text_end(bytes: &[u8], start: usize, line_end: usize) -> usize {
    let mut index = start + 1;

    while index < line_end {
        match bytes[index] {
            b'"' => return index + 1,
            // Una barra invertida protege al carácter que le sigue.
            b'\\' => index += 2,
            _ => index += 1,
        }
    }
    line_end
}

/// El mismo texto con espacios en lugar de sus comentarios: ni los bytes ni las líneas cambian de sitio.
pub fn mask_comments(source: &str) -> String {
    let mut result = String::with_capacity(source.len());
    let mut from = 0;

    for comment in find_comments(source) {
        result.push_str(&source[from..comment.start]);
        result.extend(source[comment.start..comment.end].bytes().map(|byte| {
            if matches!(byte, b'\n' | b'\r') {
                char::from(byte)
            } else {
                ' '
            }
        }));
        from = comment.end;
    }
    result + &source[from..]
}

/// Dónde empieza el código que sigue a un punto. Un comentario sin cerrar cuenta como código.
pub fn skip_space_and_comments(source: &str, from: usize) -> usize {
    let mut index = from;

    loop {
        let rest = &source[index..];
        let trimmed = rest.trim_start_matches(is_space);

        index += rest.len() - trimmed.len();
        index += if trimmed.starts_with("//") {
            trimmed.find(['\n', '\r']).unwrap_or(trimmed.len())
        } else if let Some(length) = trimmed
            .strip_prefix("/*")
            .and_then(|inside| inside.find("*/"))
        {
            length + 4
        } else {
            return index;
        };
    }
}

pub fn is_space(character: char) -> bool {
    character.is_whitespace() || character == '\u{feff}'
}

#[cfg(test)]
mod tests {
    use super::{find_comments, mask_comments, skip_space_and_comments};

    #[test]
    fn a_comment_ends_where_the_compiler_says() {
        let source = "a // uno\nb = \"//\\\"\" /* dos\ntres */ \"sin cerrar // no\n*/ /* abierto";
        let found: Vec<_> = find_comments(source)
            .iter()
            .map(|comment| (&source[comment.start..comment.end], comment.is_closed))
            .collect();

        assert_eq!(
            found,
            [
                ("// uno", true),
                ("/* dos\ntres */", true),
                ("/* abierto", false)
            ]
        );
    }

    #[test]
    fn a_mask_keeps_every_place() {
        assert_eq!(mask_comments("a /* ñ\n */ b // c"), "a      \n    b     ");
    }

    #[test]
    fn code_starts_after_the_comments() {
        assert_eq!(skip_space_and_comments(" // a\n /* b */ c", 0), 15);
        assert_eq!(skip_space_and_comments(" /* sin cerrar", 0), 1);
    }
}
