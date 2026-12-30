//! Los mensajes de DAP: lo que pide el editor y lo que se le contesta.

use std::io::{self, Write};

use crate::json::{Object, Value};
use crate::transport;

/// Lo que pide el editor.
#[derive(Clone, Copy)]
pub struct Request<'a> {
    /// Su número, que lleva la respuesta.
    pub number: &'a str,
    pub command: &'a str,
    /// Con qué datos. Si no lleva ninguno, es el propio mensaje: no tiene nada con sus nombres.
    pub arguments: &'a Value<'a>,
}

impl<'a> Request<'a> {
    /// La de un mensaje. Nada, si no es una petición.
    pub fn read(message: &'a Value<'a>) -> Option<Self> {
        (message.get("type")?.as_text()? == "request").then_some(())?;
        Some(Self {
            number: message.get("seq")?.raw,
            command: message.get("command")?.as_text()?,
            arguments: message.get("arguments").unwrap_or(message),
        })
    }

    /// Un dato que es un número.
    pub fn index(&self, name: &str) -> Option<u32> {
        self.arguments.get(name)?.as_index()
    }

    /// Un dato que es un texto.
    pub fn text(&self, name: &str) -> Option<&str> {
        self.arguments.get(name)?.as_text()
    }

    /// Si pide que el programa termine.
    pub fn is_ending(&self) -> bool {
        self.is_farewell() || self.command == "terminate"
    }

    /// Si además el editor se despide. Después ya no espera nada más.
    pub fn is_farewell(&self) -> bool {
        self.command == "disconnect"
    }
}

/// Quien habla con el editor. Sus mensajes van numerados.
pub struct Client<W> {
    output: W,
    last: u32,
}

impl<W: Write> Client<W> {
    pub const fn new(output: W) -> Self {
        Self { output, last: 0 }
    }

    fn next(&mut self) -> String {
        self.last += 1;
        self.last.to_string()
    }

    /// Empieza un mensaje. Su número va siempre delante.
    fn start(&mut self, kind: &str) -> Object {
        Object::new().field("seq", self.next()).text("type", kind)
    }

    fn send(&mut self, message: Object) -> io::Result<()> {
        transport::write(&mut self.output, &message.end())
    }

    /// Contesta a una petición.
    pub fn respond(&mut self, request: &Request<'_>, body: Option<String>) -> io::Result<()> {
        let message = self
            .start("response")
            .field("request_seq", request.number)
            .field("success", "true")
            .text("command", request.command)
            .optional("body", body);

        self.send(message)
    }

    /// Dice por qué no se hace lo que se pide.
    pub fn refuse(&mut self, request: &Request<'_>, problem: &str) -> io::Result<()> {
        let message = self
            .start("response")
            .field("request_seq", request.number)
            .field("success", "false")
            .text("command", request.command)
            .text("message", problem);

        self.send(message)
    }

    /// Avisa de algo.
    pub fn tell(&mut self, event: &str, body: Option<String>) -> io::Result<()> {
        let message = self
            .start("event")
            .text("event", event)
            .optional("body", body);

        self.send(message)
    }

    /// Escribe una línea en la consola de depuración.
    pub fn say(&mut self, text: &str, is_error: bool) -> io::Result<()> {
        let category = if is_error { "stderr" } else { "console" };
        let body = Object::new()
            .text("category", category)
            .text("output", &format!("{text}\n"))
            .end();

        self.tell("output", Some(body))
    }

    /// Pide algo al editor.
    pub fn ask(&mut self, command: &str, arguments: String) -> io::Result<()> {
        let message = self
            .start("request")
            .text("command", command)
            .field("arguments", arguments);

        self.send(message)
    }

    /// Envía un mensaje que escribió otro [`Client`], con el número que le toca aquí.
    pub fn forward(&mut self, message: &str) -> io::Result<()> {
        let (_, rest) = message
            .split_once(',')
            .expect("empieza por su número, y lleva algo más");
        let number = self.next();

        transport::write(&mut self.output, &format!("{{\"seq\":{number},{rest}"))
    }
}

#[cfg(test)]
mod tests {
    use super::{Client, Request};
    use crate::json::parse;

    #[test]
    fn a_forwarded_message_takes_its_own_number() {
        let (mut first, mut second) = (Vec::new(), Vec::new());

        Client::new(&mut first).tell("uno", None).unwrap();

        let message = String::from_utf8(first).unwrap();
        let (_, content) = message.split_once("\r\n\r\n").unwrap();
        let mut client = Client::new(&mut second);

        client.tell("otro", None).unwrap();
        client.forward(content).unwrap();
        assert!(
            String::from_utf8(second)
                .unwrap()
                .ends_with(r#"{"seq":2,"type":"event","event":"uno"}"#)
        );
    }

    #[test]
    fn only_a_request_is_attended() {
        let is_request = |text: &str| Request::read(&parse(text).unwrap()).is_some();

        assert!(is_request(r#"{"seq":1,"type":"request","command":"next"}"#));
        assert!(!is_request(
            r#"{"seq":1,"type":"response","command":"next"}"#
        ));
        assert!(!is_request(r#"{"type":"request","command":"next"}"#));
        assert!(!is_request("[]"));
    }
}
