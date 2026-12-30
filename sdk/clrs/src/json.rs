//! Lo justo de JSON para hablar con un editor. Cada valor conserva su texto original: un mensaje puede devolver una parte de
//! otro tal como llegó, y las pruebas comparan los resultados con los que escribió la 3.0.0.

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

impl Default for Value<'_> {
    /// `null`.
    fn default() -> Self {
        Self {
            raw: "null",
            kind: Kind::Plain,
        }
    }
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

    /// El número, si es entero y no negativo.
    pub fn as_index(&self) -> Option<u32> {
        match self.kind {
            Kind::Plain => self.raw.parse().ok(),
            _ => None,
        }
    }

    /// Si esto es `true`.
    pub fn is_true(&self) -> bool {
        self.raw == "true"
    }

    /// Lo que tiene, si esto es una lista.
    pub fn items(&self) -> &[Value<'a>] {
        match &self.kind {
            Kind::List(items) => items,
            _ => &[],
        }
    }
}

/// Un objeto a medio escribir. Las claves quedan en el orden en que se añaden.
#[derive(Debug, Default)]
pub struct Object(String);

impl Object {
    /// Uno sin nada.
    pub const fn new() -> Self {
        Self(String::new())
    }

    /// Añade una clave y su valor, que ya es JSON.
    pub fn field(mut self, name: &str, json: impl AsRef<str>) -> Self {
        self.0.push(if self.0.is_empty() { '{' } else { ',' });
        self.0.push_str(&quote(name));
        self.0.push(':');
        self.0.push_str(json.as_ref());
        self
    }

    /// Añade una clave y un texto.
    pub fn text(self, name: &str, text: &str) -> Self {
        self.field(name, quote(text))
    }

    /// Añade una clave si hay algo que poner en ella.
    pub fn optional(self, name: &str, json: Option<String>) -> Self {
        match json {
            Some(json) => self.field(name, json),
            None => self,
        }
    }

    /// Añade una clave y una lista.
    pub fn list(self, name: &str, items: impl IntoIterator<Item = String>) -> Self {
        self.field(name, list(items))
    }

    /// El objeto terminado.
    pub fn end(mut self) -> String {
        if self.0.is_empty() {
            self.0.push('{');
        }
        self.0.push('}');
        self.0
    }
}

/// Escribe una lista de valores que ya son JSON.
pub fn list(items: impl IntoIterator<Item = String>) -> String {
    let mut written = String::from("[");

    for (index, item) in items.into_iter().enumerate() {
        if index > 0 {
            written.push(',');
        }
        written.push_str(&item);
    }
    written.push(']');
    written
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

    /// Un carácter fuera del plano básico ocupa dos escapes seguidos. Un editor puede enviar sólo una mitad, si se borró la otra.
    fn unicode(&mut self) -> Result<char, String> {
        let first = self.hexadecimal()?;
        let after = self.at;

        if (0xd800..0xdc00).contains(&first) && self.text[self.at..].starts_with("\\u") {
            self.at += 2;
            let second = self.hexadecimal()?;

            if (0xdc00..0xe000).contains(&second) {
                let code = 0x10000 + ((first - 0xd800) << 10) + (second - 0xdc00);

                return Ok(char::from_u32(code).unwrap_or(char::REPLACEMENT_CHARACTER));
            }
            self.at = after;
        }
        Ok(char::from_u32(first).unwrap_or(char::REPLACEMENT_CHARACTER))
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
    use super::{Kind, Object, list, parse, quote};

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
        assert_eq!(
            parse(r#""\ud83da\ude00\ud83d\u0041""#).unwrap().as_text(),
            Some("\u{fffd}a\u{fffd}\u{fffd}A")
        );
    }

    #[test]
    fn an_object_keeps_its_order() {
        let object = Object::new()
            .text("b", "x")
            .optional("falta", None)
            .list("a", ["1".to_owned(), "2".to_owned()])
            .end();

        assert_eq!(object, r#"{"b":"x","a":[1,2]}"#);
        assert_eq!(Object::new().end(), "{}");
        assert_eq!(list([]), "[]");

        let value = parse(&object).unwrap();

        assert_eq!(value.get("a").unwrap().items()[1].as_index(), Some(2));
        assert!(!value.is_true());
    }

    #[test]
    fn a_broken_text_is_an_error() {
        for broken in [
            "",
            "{",
            "[1,]",
            "\"a",
            "\"\\x\"",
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
