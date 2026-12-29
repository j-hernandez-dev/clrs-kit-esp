//! Lo justo de JSON para los casos de referencia. Cada valor conserva su texto original, porque los
//! resultados se comparan tal como los escribió la 3.0.0.

use std::borrow::Cow;
use std::fmt::Write;

/// Un valor y el texto del que salió.
#[derive(Debug, Clone, PartialEq)]
pub struct Value<'a> {
    /// El texto exacto del valor, sin espacios alrededor.
    pub raw: &'a str,
    /// Lo que representa.
    pub kind: Kind<'a>,
}

/// Lo que puede ser un valor de JSON.
#[derive(Debug, Clone, PartialEq)]
pub enum Kind<'a> {
    /// `null`, un número, `true` o `false`: se distinguen por su texto.
    Plain,
    /// Un texto, ya sin escapes.
    Text(Cow<'a, str>),
    /// Una lista.
    List(Vec<Value<'a>>),
    /// Un objeto, con sus claves en el orden escrito.
    Object(Vec<(Cow<'a, str>, Value<'a>)>),
}

impl<'a> Value<'a> {
    /// El valor de una clave, si esto es un objeto que la tiene.
    pub fn get(&self, key: &str) -> Option<&Value<'a>> {
        match &self.kind {
            Kind::Object(entries) => entries.iter().find(|(name, _)| name == key).map(|(_, v)| v),
            _ => None,
        }
    }

    /// El texto, si esto es un texto.
    pub fn as_text(&self) -> Option<&str> {
        match &self.kind {
            Kind::Text(text) => Some(text),
            _ => None,
        }
    }
}

/// Lee un texto que contiene un solo valor. El error dice en qué byte está el problema.
pub fn parse(text: &str) -> Result<Value<'_>, String> {
    let mut reader = Reader { text, at: 0 };
    let value = reader.value()?;

    reader.skip_spaces();
    if reader.at == text.len() {
        Ok(value)
    } else {
        Err(reader.fail("sobra texto"))
    }
}

/// Escribe un texto entre comillas, con los mismos escapes que `JSON.stringify`.
pub fn quote(text: &str) -> String {
    let mut quoted = String::with_capacity(text.len() + 2);

    quoted.push('"');
    for character in text.chars() {
        match character {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            '\n' => quoted.push_str("\\n"),
            '\r' => quoted.push_str("\\r"),
            '\t' => quoted.push_str("\\t"),
            '\u{8}' => quoted.push_str("\\b"),
            '\u{c}' => quoted.push_str("\\f"),
            control if control < ' ' => {
                write!(quoted, "\\u{:04x}", u32::from(control)).expect("un String no falla");
            }
            other => quoted.push(other),
        }
    }
    quoted.push('"');
    quoted
}

struct Reader<'a> {
    text: &'a str,
    at: usize,
}

impl<'a> Reader<'a> {
    fn fail(&self, problem: &str) -> String {
        format!("JSON no válido en el byte {}: {problem}", self.at)
    }

    fn peek(&self) -> Option<u8> {
        self.text.as_bytes().get(self.at).copied()
    }

    fn skip_spaces(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\n' | b'\r' | b'\t')) {
            self.at += 1;
        }
    }

    /// Avanza si lo siguiente, después de los espacios, es `byte`.
    fn take(&mut self, byte: u8) -> bool {
        self.skip_spaces();
        let found = self.peek() == Some(byte);

        self.at += usize::from(found);
        found
    }

    fn expect(&mut self, byte: u8) -> Result<(), String> {
        if self.take(byte) {
            Ok(())
        } else {
            Err(self.fail(&format!("se esperaba «{}»", char::from(byte))))
        }
    }

    fn value(&mut self) -> Result<Value<'a>, String> {
        self.skip_spaces();
        let start = self.at;
        let kind = match self.peek() {
            Some(b'{') => self.object()?,
            Some(b'[') => self.list()?,
            Some(b'"') => Kind::Text(self.string()?),
            _ => self.plain()?,
        };

        Ok(Value {
            raw: &self.text[start..self.at],
            kind,
        })
    }

    fn object(&mut self) -> Result<Kind<'a>, String> {
        let mut entries = Vec::new();

        self.expect(b'{')?;
        if !self.take(b'}') {
            loop {
                self.skip_spaces();
                let key = self.string()?;

                self.expect(b':')?;
                entries.push((key, self.value()?));
                if !self.take(b',') {
                    break;
                }
            }
            self.expect(b'}')?;
        }
        Ok(Kind::Object(entries))
    }

    fn list(&mut self) -> Result<Kind<'a>, String> {
        let mut items = Vec::new();

        self.expect(b'[')?;
        if !self.take(b']') {
            loop {
                items.push(self.value()?);
                if !self.take(b',') {
                    break;
                }
            }
            self.expect(b']')?;
        }
        Ok(Kind::List(items))
    }

    fn plain(&mut self) -> Result<Kind<'a>, String> {
        let rest = &self.text[self.at..];
        let length = rest
            .find(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '+' | '-' | '.'))
            .unwrap_or(rest.len());
        let word = &rest[..length];

        // «parse» también acepta «inf» y «nan», que no son de JSON.
        let is_number = word.starts_with(|c: char| c == '-' || c.is_ascii_digit())
            && word.parse::<f64>().is_ok();

        if is_number || matches!(word, "null" | "true" | "false") {
            self.at += length;
            Ok(Kind::Plain)
        } else {
            Err(self.fail("se esperaba un valor"))
        }
    }

    fn string(&mut self) -> Result<Cow<'a, str>, String> {
        self.expect(b'"')?;
        let mut plain_from = self.at;
        let mut unescaped = String::new();

        loop {
            match self.peek() {
                None => return Err(self.fail("falta cerrar un texto")),
                Some(b'"') => {
                    let last = &self.text[plain_from..self.at];

                    self.at += 1;
                    return Ok(if unescaped.is_empty() {
                        Cow::Borrowed(last)
                    } else {
                        Cow::Owned(unescaped + last)
                    });
                }
                Some(b'\\') => {
                    unescaped.push_str(&self.text[plain_from..self.at]);
                    self.at += 1;
                    unescaped.push(self.escape()?);
                    plain_from = self.at;
                }
                Some(_) => self.at += 1,
            }
        }
    }

    fn escape(&mut self) -> Result<char, String> {
        let code = self.peek().ok_or_else(|| self.fail("falta un escape"))?;

        self.at += 1;
        Ok(match code {
            b'n' => '\n',
            b'r' => '\r',
            b't' => '\t',
            b'b' => '\u{8}',
            b'f' => '\u{c}',
            b'"' | b'\\' | b'/' => char::from(code),
            b'u' => self.unicode()?,
            _ => return Err(self.fail("escape desconocido")),
        })
    }

    /// Un carácter fuera del plano básico ocupa dos escapes seguidos.
    fn unicode(&mut self) -> Result<char, String> {
        let first = self.hexadecimal()?;

        if !(0xd800..0xdc00).contains(&first) {
            return char::from_u32(first).ok_or_else(|| self.fail("carácter incompleto"));
        }
        if !self.text[self.at..].starts_with("\\u") {
            return Err(self.fail("carácter incompleto"));
        }
        self.at += 2;
        let second = self.hexadecimal()?;

        if !(0xdc00..0xe000).contains(&second) {
            return Err(self.fail("carácter incompleto"));
        }
        char::from_u32(0x10000 + ((first - 0xd800) << 10) + (second - 0xdc00))
            .ok_or_else(|| self.fail("carácter incompleto"))
    }

    fn hexadecimal(&mut self) -> Result<u32, String> {
        let digits = self.text.get(self.at..self.at + 4);
        let number = digits
            .filter(|digits| digits.bytes().all(|digit| digit.is_ascii_hexdigit()))
            .and_then(|digits| u32::from_str_radix(digits, 16).ok())
            .ok_or_else(|| self.fail("faltan cuatro cifras hexadecimales"))?;

        self.at += 4;
        Ok(number)
    }
}

#[cfg(test)]
mod tests {
    use super::{Kind, parse, quote};

    #[test]
    fn values_keep_their_original_text() {
        let value = parse(r#" {"a": [1, -2.5e+21, null], "b": {"c": true}} "#).unwrap();

        assert_eq!(value.get("a").unwrap().raw, "[1, -2.5e+21, null]");
        assert_eq!(value.get("b").unwrap().get("c").unwrap().raw, "true");
        assert_eq!(value.get("z"), None);
        assert_eq!(parse("[]").unwrap().kind, Kind::List(Vec::new()));
        assert_eq!(parse("{}").unwrap().kind, Kind::Object(Vec::new()));
    }

    #[test]
    fn texts_are_read_and_written_the_same_way() {
        let text = "«año» 😀\n\t\"\\\u{1}\u{7f}/";
        let quoted = quote(text);

        assert_eq!(quoted, "\"«año» 😀\\n\\t\\\"\\\\\\u0001\u{7f}/\"");
        assert_eq!(parse(&quoted).unwrap().as_text(), Some(text));
        assert_eq!(
            parse(r#""\ud83d\ude00\u00e9""#).unwrap().as_text(),
            Some("😀é")
        );
    }

    #[test]
    fn a_broken_text_is_an_error() {
        for broken in [
            "",
            "{",
            "[1,]",
            "\"a",
            "\"\\x\"",
            "\"\\ud83d\"",
            "\"\\u12\"",
            "nul",
            "nan",
            "1 2",
            "{\"a\" 1}",
            "{a:1}",
        ] {
            assert!(parse(broken).is_err(), "{broken}");
        }
    }
}
