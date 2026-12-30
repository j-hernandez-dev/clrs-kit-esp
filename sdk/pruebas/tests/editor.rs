//! `clrs lsp` contesta a un editor lo mismo que la extensión de la 3.0.0.
//!
//! `editor/preguntas.jsonl` guarda programas, lo que se pregunta de ellos y la huella de cada respuesta. Las crea
//! `scripts/sdk/update-editor.mjs`, y `scripts/sdk/compare-editor.mjs` compara cualquier otro programa y enseña las diferencias.

use std::collections::HashMap;
use std::fs;
use std::io::Cursor;
use std::path::Path;

use clrs::json::{Kind, Object, Value, list, parse, quote};
use pruebas::fingerprint;

/// Lo que no es igual a propósito: hablaba de GTK, o cambió con los componentes nuevos y los temas. Es la misma lista que en
/// `EditorQuestions.mjs`.
const CHANGED: [&str; 15] = [
    "SelectorColor",
    "BotonMenu",
    "BarraEstado",
    "Medidor",
    "EstablecerTema",
    "ObtenerTema",
    "EstablecerModoTema",
    "ObtenerModoTema",
    "VentanaAplicacion",
    "Imagen",
    "Anexar",
    "Preponer",
    "Quitar",
    "MarcarDia",
    "DesmarcarDia",
];

/// Una pregunta a la que hay que contestar.
struct Question<'a> {
    program: &'a str,
    uri: String,
    method: &'a str,
    parameters: &'a Value<'a>,
    expected: &'a str,
}

/// Lo que se le dice al servidor, como lo haría un editor.
#[derive(Default)]
struct Conversation {
    bytes: Vec<u8>,
}

impl Conversation {
    fn say(&mut self, message: Object) {
        let content = message.text("jsonrpc", "2.0").end();

        self.bytes
            .extend(format!("Content-Length: {}\r\n\r\n{content}", content.len()).into_bytes());
    }

    fn ask(&mut self, id: usize, method: &str, parameters: &str) {
        self.say(
            Object::new()
                .field("id", id.to_string())
                .text("method", method)
                .field("params", parameters),
        );
    }

    fn tell(&mut self, method: &str, parameters: &str) {
        self.say(
            Object::new()
                .text("method", method)
                .field("params", parameters),
        );
    }

    fn start() -> Self {
        let mut conversation = Self::default();

        conversation.ask(
            0,
            "initialize",
            r#"{"capabilities":{"textDocument":{"completion":{"completionItem":{"snippetSupport":true}}}},"initializationOptions":{"explanations":true}}"#,
        );
        conversation
    }

    /// Todo lo que contesta el servidor.
    fn finish(mut self) -> Vec<String> {
        self.ask(usize::MAX, "shutdown", "null");
        self.tell("exit", "null");

        let mut output = Vec::new();
        let has_left_well = clrsc::with_deep_stack(|| {
            clrs::editor::serve(Cursor::new(self.bytes), &mut output).expect("puede escribir")
        });

        assert!(has_left_well);
        split(&output)
    }
}

/// Los mensajes de una conversación.
fn split(output: &[u8]) -> Vec<String> {
    let mut messages = Vec::new();
    let mut rest = output;

    while !rest.is_empty() {
        let end = rest
            .windows(4)
            .position(|bytes| bytes == b"\r\n\r\n")
            .expect("tiene cabecera");
        let header = std::str::from_utf8(&rest[..end]).unwrap();
        let length: usize = header
            .strip_prefix("Content-Length: ")
            .expect("dice cuánto ocupa")
            .parse()
            .unwrap();
        let content = &rest[end + 4..end + 4 + length];

        messages.push(String::from_utf8(content.to_vec()).unwrap());
        rest = &rest[end + 4 + length..];
    }
    messages
}

fn uri_of(path: &str) -> String {
    match path.as_bytes() {
        [drive, b':', ..] => format!(
            "file:///{}%3A{}",
            char::from(*drive).to_ascii_lowercase(),
            &path[2..]
        ),
        _ => format!("file://{path}"),
    }
}

/// Las claves en orden, para que no importe cuál se escribió antes.
fn sort_keys(value: &Value<'_>) -> String {
    match &value.kind {
        Kind::Plain => value.raw.to_owned(),
        Kind::Text(text) => quote(text),
        Kind::List(items) => list(items.iter().map(sort_keys)),
        Kind::Object(entries) => {
            let mut entries: Vec<_> = entries.iter().collect();

            entries.sort_by(|(left, _), (right, _)| left.cmp(right));
            entries
                .into_iter()
                .fold(Object::new(), |object, (name, value)| {
                    object.field(name, sort_keys(value))
                })
                .end()
        }
    }
}

fn text_of<'a>(value: &'a Value<'_>, name: &str) -> &'a str {
    value.get(name).and_then(Value::as_text).unwrap_or_default()
}

/// Una respuesta, como la deja `normalizeAnswer`.
fn normalize(method: &str, answer: &Value<'_>, uri: &str) -> String {
    match method {
        "textDocument/completion" => {
            let mut items: Vec<_> = answer
                .items()
                .iter()
                .filter(|item| {
                    let label = text_of(item, "label");
                    let is_entry =
                        matches!(item.get("kind").and_then(Value::as_index), Some(17 | 19));

                    !CHANGED.contains(&label) && (!is_entry || matches!(label, "./" | "../"))
                })
                .collect();

            items.sort_by_key(|item| {
                let order = text_of(item, "sortText");

                if order.is_empty() {
                    text_of(item, "label")
                } else {
                    order
                }
                .to_owned()
            });
            list(items.into_iter().map(sort_keys))
        }
        "textDocument/references" => {
            let mut places: Vec<_> = answer.items().iter().map(sort_keys).collect();

            places.sort();
            list(places)
        }
        // La 3.0.0 sólo enseñaba los lugares relacionados si el programa tenía varios archivos.
        "textDocument/publishDiagnostics" => list(answer.items().iter().map(|problem| {
            let related = problem
                .get("relatedInformation")
                .map_or(&[][..], Value::items)
                .iter()
                .filter(|related| {
                    related.get("location").map(|place| text_of(place, "uri")) != Some(uri)
                })
                .map(sort_keys);
            let mut fields: Vec<_> = ["code", "message", "range", "severity", "source", "tags"]
                .into_iter()
                .filter_map(|name| Some((name, sort_keys(problem.get(name)?))))
                .chain([("relatedInformation", list(related))])
                .collect();

            fields.sort();
            fields
                .into_iter()
                .fold(Object::new(), |object, (name, value)| {
                    object.field(name, value)
                })
                .end()
        })),
        _ => sort_keys(answer),
    }
}

/// Una función sin lo que sólo le sirve al servidor.
fn without_data(item: &Value<'_>) -> String {
    let Kind::Object(entries) = &item.kind else {
        return "null".to_owned();
    };
    let kept = Value {
        raw: "",
        kind: Kind::Object(
            entries
                .iter()
                .filter(|(name, _)| name != "data")
                .cloned()
                .collect(),
        ),
    };

    sort_keys(&kept)
}

#[test]
fn an_editor_gets_the_same_answers_as_before() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("editor/preguntas.jsonl");
    let content = fs::read_to_string(path).expect("están las preguntas");
    let programs: Vec<_> = content
        .lines()
        .map(|line| parse(line).expect("cada línea es un programa"))
        .collect();
    let mut questions = Vec::new();
    let mut conversation = Conversation::start();

    for program in &programs {
        let Some(Kind::Object(files)) = program.get("files").map(|files| &files.kind) else {
            panic!("un programa tiene archivos");
        };
        let uris: Vec<_> = files.iter().map(|(path, _)| uri_of(path)).collect();

        // El primero es el que se consulta: se abre al final, cuando ya están los que incluye.
        for ((_, text), uri) in files.iter().zip(&uris).rev() {
            let document = Object::new()
                .text("uri", uri)
                .text("languageId", "clrs-es")
                .field("version", "1")
                .field("text", quote(text.as_text().unwrap()))
                .end();

            conversation.tell(
                "textDocument/didOpen",
                &Object::new().field("textDocument", document).end(),
            );
        }
        for question in program.get("questions").unwrap().items() {
            let [method, parameters, expected] = question.items() else {
                panic!("una pregunta tiene tres partes");
            };
            let question = Question {
                program: text_of(program, "id"),
                uri: uris[0].clone(),
                method: method.as_text().unwrap(),
                parameters,
                expected: expected.as_text().unwrap(),
            };
            // Lo publicado al abrirlo llega antes que la respuesta a cualquier petición.
            let method = if question.method == "textDocument/publishDiagnostics" {
                "textDocument/documentLink"
            } else {
                question.method
            };

            questions.push(question);
            conversation.ask(
                questions.len(),
                method,
                &with_document(parameters, &uris[0]),
            );
        }
        for uri in &uris {
            conversation.tell(
                "textDocument/didClose",
                &with_document(&Value::default(), uri),
            );
        }
    }

    let answers = conversation.finish();
    let answers: Vec<_> = answers
        .iter()
        .map(|answer| parse(answer).expect("contesta JSON"))
        .collect();
    let mut published: HashMap<&str, &Value<'_>> = HashMap::new();
    let mut notices = Vec::new();
    let mut found: Vec<Option<String>> = vec![None; questions.len()];

    for answer in &answers {
        let parameters = answer.get("params");

        match (answer.get("method").and_then(Value::as_text), parameters) {
            (Some("textDocument/publishDiagnostics"), Some(parameters)) => {
                published.insert(
                    text_of(parameters, "uri"),
                    parameters.get("diagnostics").unwrap(),
                );
                continue;
            }
            (Some("window/showMessage"), Some(parameters)) => {
                notices.push(quote(text_of(parameters, "message")));
                continue;
            }
            _ => {}
        }

        let Some(number) = answer
            .get("id")
            .and_then(Value::as_index)
            .and_then(|id| (id as usize).checked_sub(1))
            .filter(|number| *number < questions.len())
        else {
            continue;
        };
        let question = &questions[number];
        let result = answer.get("result");

        found[number] = Some(match (question.method, result) {
            ("textDocument/publishDiagnostics", _) => {
                normalize(question.method, published[&*question.uri], &question.uri)
            }
            (_, None) => Object::new()
                .field(
                    "error",
                    sort_keys(answer.get("error").unwrap().get("message").unwrap()),
                )
                .end(),
            ("textDocument/rename", Some(edit)) => Object::new()
                .field("edit", sort_keys(edit))
                .list("messages", std::mem::take(&mut notices))
                .end(),
            (_, Some(result)) => normalize(question.method, result, &question.uri),
        });
    }
    follow_calls(&questions, &answers, &mut found);

    let different: Vec<_> = questions
        .iter()
        .zip(&found)
        .filter(|(question, answer)| {
            answer.as_deref().map(fingerprint).as_deref() != Some(question.expected)
        })
        .map(|(question, answer)| {
            format!(
                "{}: {} {}\n    {}",
                question.program,
                question.method,
                question.parameters.raw,
                answer
                    .as_deref()
                    .unwrap_or("sin respuesta")
                    .chars()
                    .take(400)
                    .collect::<String>()
            )
        })
        .collect();

    assert!(
        different.is_empty(),
        "{} de {} respuestas son distintas:\n{}",
        different.len(),
        questions.len(),
        different[..different.len().min(10)].join("\n")
    );
    assert!(questions.len() > 10_000);
}

/// Los parámetros de una petición, con su documento.
fn with_document(parameters: &Value<'_>, uri: &str) -> String {
    let document = Object::new().text("uri", uri).end();
    let own = match &parameters.kind {
        Kind::Object(entries) => &entries[..],
        _ => &[],
    };

    own.iter()
        .fold(
            Object::new().field("textDocument", document),
            |object, (name, value)| object.field(name, value.raw),
        )
        .end()
}

/// Las llamadas de una función se piden después, con lo que contestó el servidor. Los documentos se vuelven a abrir.
fn follow_calls(questions: &[Question<'_>], answers: &[Value<'_>], found: &mut [Option<String>]) {
    let content =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("editor/preguntas.jsonl"))
            .unwrap();
    let programs: HashMap<_, _> = content
        .lines()
        .map(|line| parse(line).unwrap())
        .map(|program| (text_of(&program, "id").to_owned(), program))
        .collect();
    let by_id: HashMap<_, _> = answers
        .iter()
        .filter_map(|answer| Some((answer.get("id")?.as_index()? as usize, answer)))
        .collect();
    let mut conversation = Conversation::start();
    let mut open: Vec<String> = Vec::new();
    let mut last = "";
    let mut asked = Vec::new();

    for (number, question) in questions.iter().enumerate() {
        if question.method != "textDocument/prepareCallHierarchy" {
            continue;
        }

        let Some(item) = by_id[&(number + 1)]
            .get("result")
            .and_then(|items| items.items().first())
        else {
            continue;
        };

        if question.program != last {
            last = question.program;
            for uri in open.drain(..) {
                conversation.tell(
                    "textDocument/didClose",
                    &with_document(&Value::default(), &uri),
                );
            }

            let Some(Kind::Object(files)) = programs[last].get("files").map(|files| &files.kind)
            else {
                panic!("un programa tiene archivos");
            };

            for (path, text) in files.iter().rev() {
                let uri = uri_of(path);
                let document = Object::new()
                    .text("uri", &uri)
                    .field("text", quote(text.as_text().unwrap()))
                    .end();

                conversation.tell(
                    "textDocument/didOpen",
                    &Object::new().field("textDocument", document).end(),
                );
                open.push(uri);
            }
        }

        let parameters = Object::new().field("item", item.raw).end();

        for (offset, method) in ["callHierarchy/incomingCalls", "callHierarchy/outgoingCalls"]
            .into_iter()
            .enumerate()
        {
            conversation.ask(1 + 2 * number + offset, method, &parameters);
        }
        asked.push((number, item));
    }

    let answers = conversation.finish();
    let answers: HashMap<_, _> = answers
        .iter()
        .map(|answer| parse(answer).unwrap())
        .filter_map(|answer| {
            let id = answer.get("id")?.as_index()? as usize;

            Some((id, answer))
        })
        .collect();

    for (number, item) in asked {
        let is_program = item.get("kind").and_then(Value::as_index) == Some(2);
        let calls = |offset: usize, end: &str| {
            let mut calls: Vec<_> = answers[&(1 + 2 * number + offset)]
                .get("result")
                .map_or(&[][..], Value::items)
                .iter()
                .map(|call| {
                    let other = without_data(call.get(end).unwrap());
                    let ranges = sort_keys(call.get("fromRanges").unwrap());

                    // «from» y «to» van a un lado y otro de «fromRanges».
                    if end == "from" {
                        Object::new().field(end, other).field("fromRanges", ranges)
                    } else {
                        Object::new().field("fromRanges", ranges).field(end, other)
                    }
                    .end()
                })
                .collect();

            calls.sort();
            list(calls)
        };
        // La 3.0.0 no decía a quién llama el nivel principal.
        let outgoing = if is_program {
            "[]".to_owned()
        } else {
            calls(1, "to")
        };
        let whole = Object::new()
            .field("incoming", calls(0, "from"))
            .field("item", without_data(item))
            .field("outgoing", outgoing)
            .end();

        found[number] = Some(list([whole]));
    }
}
