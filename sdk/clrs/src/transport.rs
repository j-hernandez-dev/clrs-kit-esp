//! Los mensajes de LSP y de DAP: una cabecera que dice cuánto ocupa cada uno, y su JSON.

use std::io::{self, BufRead, Write};

/// Los bytes que puede ocupar un mensaje. Un programa muy grande no llega a uno.
const LIMIT: usize = 256 << 20;

/// El siguiente mensaje. Nada, si ya no hay más.
pub fn read(input: &mut impl BufRead) -> io::Result<Option<String>> {
    let mut length = None;
    let mut line = String::new();

    loop {
        line.clear();
        if input.read_line(&mut line)? == 0 {
            return Ok(None);
        }

        let header = line.trim_end();

        if header.is_empty() {
            break;
        }
        if let Some((name, value)) = header.split_once(':')
            && name.eq_ignore_ascii_case("content-length")
        {
            length = value.trim().parse().ok();
        }
    }

    let length: usize = length.filter(|&length| length <= LIMIT).ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidData, "mensaje sin un tamaño válido")
    })?;
    let mut content = vec![0; length];

    input.read_exact(&mut content)?;
    String::from_utf8(content)
        .map(Some)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))
}

/// Escribe un mensaje.
pub fn write(output: &mut impl Write, message: &str) -> io::Result<()> {
    write!(output, "Content-Length: {}\r\n\r\n{message}", message.len())?;
    output.flush()
}

#[cfg(test)]
mod tests {
    use super::{read, write};

    #[test]
    fn a_message_is_read_as_it_was_written() {
        let mut bytes = Vec::new();

        write(&mut bytes, "{\"a\":\"ñ\"}").unwrap();
        write(&mut bytes, "{}").unwrap();

        let mut input = bytes.as_slice();

        assert_eq!(read(&mut input).unwrap().as_deref(), Some("{\"a\":\"ñ\"}"));
        assert_eq!(read(&mut input).unwrap().as_deref(), Some("{}"));
        assert_eq!(read(&mut input).unwrap(), None);
    }

    #[test]
    fn a_message_needs_its_size() {
        for broken in [
            "\r\n{}",
            "Content-Length: x\r\n\r\n{}",
            "Content-Length: 9\r\n\r\n{}",
        ] {
            assert!(read(&mut broken.as_bytes()).is_err(), "{broken}");
        }
        assert_eq!(
            read(&mut "Content-Type: a\r\ncontent-length: 2\r\n\r\n{}".as_bytes())
                .unwrap()
                .as_deref(),
            Some("{}")
        );
    }
}
