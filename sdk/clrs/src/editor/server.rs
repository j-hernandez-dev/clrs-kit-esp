//! El estado del servidor y lo que hace con cada mensaje.
//!
//! Atiende los mensajes de uno en uno. Mientras se escribe, los problemas se publican al hacer una pausa: así no aparecen y
//! desaparecen con cada letra.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::io::{self, BufRead, Write};
use std::panic::{self, AssertUnwindSafe};
use std::rc::Rc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use servicio_lenguaje::{Document, Text};

use super::answers::{Abilities, answer, problems};
use super::files::{Files, key};
use super::shapes::{Shaper, color_legend, read_range};
use super::{own, uris};
use crate::json::{Object, Value, list, parse, quote};
use crate::transport;

/// Cuánto se espera desde el último cambio para publicar los problemas.
const PAUSE: Duration = Duration::from_millis(300);
/// Cómo se dice que un archivo se borró del disco.
const DELETED: u32 = 3;

/// Los errores del protocolo.
mod codes {
    pub const PARSE_ERROR: i32 = -32700;
    pub const METHOD_NOT_FOUND: i32 = -32601;
    pub const INTERNAL_ERROR: i32 = -32603;
    pub const INVALID_REQUEST: i32 = -32600;
    pub const REQUEST_CANCELLED: i32 = -32800;
    pub const REQUEST_FAILED: i32 = -32803;
}

/// Atiende a un editor hasta que se despide o cierra la entrada. Dice si se despidió como pide el protocolo.
///
/// Un programa con muchos niveles necesita [`with_deep_stack`](clrsc::with_deep_stack).
pub fn serve(
    mut input: impl BufRead + Send + 'static,
    output: &mut impl Write,
) -> io::Result<bool> {
    let (sender, messages) = mpsc::channel();

    // Leer aparte permite saber qué se canceló antes de empezar a contestarlo.
    thread::spawn(move || {
        while let Ok(Some(message)) = transport::read(&mut input) {
            if sender.send(message).is_err() {
                break;
            }
        }
    });

    Server {
        output,
        files: Files::default(),
        documents: HashMap::new(),
        abilities: Abilities::default(),
        watches: Watches::default(),
        is_leaving: false,
    }
    .run(&messages)
}

struct Server<'a, W> {
    output: &'a mut W,
    files: Files,
    /// Los documentos abiertos, por el nombre que les da el editor.
    documents: HashMap<String, OpenDocument>,
    abilities: Abilities,
    watches: Watches,
    /// Si el editor ya avisó de que se va.
    is_leaving: bool,
}

struct OpenDocument {
    path: Option<String>,
    version: Option<String>,
    text: Text,
    /// Su análisis, si nada ha cambiado desde entonces.
    analyzed: Option<Rc<Document>>,
    /// Los archivos de los que depende, aunque haya que volver a analizarlo.
    dependencies: BTreeSet<String>,
    /// Cuándo hay que publicar sus problemas.
    due: Option<Instant>,
}

/// Los archivos que vigila el editor, para avisar si cambian en el disco.
#[derive(Default)]
struct Watches {
    /// Si admite que se le pida.
    is_possible: bool,
    /// Si admite vigilar una carpeta concreta.
    is_precise: bool,
    folders: BTreeSet<String>,
    requests: usize,
}

/// Qué pasa después de un mensaje.
enum Next {
    Continue,
    Leave,
}

impl<W: Write> Server<'_, W> {
    fn run(mut self, messages: &Receiver<String>) -> io::Result<bool> {
        let mut waiting: VecDeque<String> = VecDeque::new();

        loop {
            if waiting.is_empty() {
                let due = self
                    .documents
                    .values()
                    .filter_map(|document| document.due)
                    .min();
                let received = match due {
                    None => messages.recv().map_err(|_| RecvTimeoutError::Disconnected),
                    Some(due) => {
                        messages.recv_timeout(due.saturating_duration_since(Instant::now()))
                    }
                };

                match received {
                    Ok(message) => waiting.push_back(message),
                    Err(RecvTimeoutError::Timeout) => {
                        self.publish_due(Instant::now())?;
                        continue;
                    }
                    Err(RecvTimeoutError::Disconnected) => return Ok(false),
                }
            }
            waiting.extend(messages.try_iter());
            self.cancel(&mut waiting)?;

            if let Some(message) = waiting.pop_front()
                && let Next::Leave = self.receive(&message)?
            {
                return Ok(self.is_leaving);
            }
        }
    }

    /// Quita lo que el editor ya no quiere saber.
    fn cancel(&mut self, waiting: &mut VecDeque<String>) -> io::Result<()> {
        let cancelled: Vec<String> = waiting
            .iter()
            .filter(|message| message.contains("$/cancelRequest"))
            .filter_map(|message| {
                let message = parse(message).ok()?;

                (message.get("method")?.as_text()? == "$/cancelRequest")
                    .then(|| message.get("params")?.get("id").map(|id| id.raw.to_owned()))
                    .flatten()
            })
            .collect();

        if cancelled.is_empty() {
            return Ok(());
        }

        let mut kept = VecDeque::with_capacity(waiting.len());

        for message in waiting.drain(..) {
            let id = parse(&message).ok().and_then(|message| {
                message.get("method")?;
                Some(message.get("id")?.raw.to_owned())
            });

            match id.filter(|id| cancelled.contains(id)) {
                Some(id) => fail(
                    self.output,
                    &id,
                    codes::REQUEST_CANCELLED,
                    "Ya no hace falta.",
                )?,
                None => kept.push_back(message),
            }
        }
        *waiting = kept;
        Ok(())
    }

    fn receive(&mut self, message: &str) -> io::Result<Next> {
        let message = match parse(message) {
            Ok(message) => message,
            Err(problem) => {
                fail(self.output, "null", codes::PARSE_ERROR, &problem)?;
                return Ok(Next::Continue);
            }
        };
        // La respuesta a algo que se pidió al editor no dice nada nuevo.
        let Some(method) = message.get("method").and_then(Value::as_text) else {
            return Ok(Next::Continue);
        };
        let nothing = Value::default();
        let parameters = message.get("params").unwrap_or(&nothing);

        match message.get("id") {
            Some(id) => self.request(id.raw, method, parameters)?,
            None if method == "exit" => return Ok(Next::Leave),
            None => self.notice(method, parameters)?,
        }
        Ok(Next::Continue)
    }

    // ---- Peticiones

    fn request(&mut self, id: &str, method: &str, parameters: &Value<'_>) -> io::Result<()> {
        if self.is_leaving {
            return fail(
                self.output,
                id,
                codes::INVALID_REQUEST,
                "El servidor ya se despidió.",
            );
        }
        match method {
            "initialize" => {
                let result = self.initialize(parameters);

                return reply(self.output, id, &result);
            }
            "shutdown" => {
                self.is_leaving = true;
                return reply(self.output, id, "null");
            }
            _ => {}
        }
        // Las que no son sobre ningún documento.
        match panic::catch_unwind(|| own::answer(method, parameters)) {
            Ok(Some(result)) => return reply(self.output, id, &result),
            Ok(None) => {}
            Err(_) => return fail_inside(self.output, id),
        }

        // Una petición sobre las llamadas de una función lleva el documento desde el que se preguntó.
        let document = parameters
            .get("textDocument")
            .or_else(|| parameters.get("item")?.get("data")?.get("textDocument"));
        let uri = document
            .and_then(|document| document.get("uri").unwrap_or(document).as_text())
            .unwrap_or_default()
            .to_owned();
        // Un fallo del servidor no lo detiene: el editor sigue sin esa respuesta.
        let answered = panic::catch_unwind(AssertUnwindSafe(|| {
            let document = self.asked(&uri, parameters)?;
            let shaper = Shaper {
                document: &document,
                uri: &uri,
                files: &self.files,
            };

            answer(method, parameters, shaper, self.abilities)
        }));

        match answered {
            Err(_) => fail_inside(self.output, id),
            Ok(None) if self.documents.contains_key(&uri) || uri.is_empty() => fail(
                self.output,
                id,
                codes::METHOD_NOT_FOUND,
                &format!("No existe la petición «{method}»."),
            ),
            Ok(None) => fail(
                self.output,
                id,
                codes::REQUEST_FAILED,
                "Ese documento no está abierto.",
            ),
            Ok(Some(Err(problem))) => fail(self.output, id, codes::REQUEST_FAILED, &problem),
            Ok(Some(Ok(answer))) => {
                if let Some(notice) = answer.notice {
                    notify(
                        self.output,
                        "window/showMessage",
                        &Object::new()
                            .field("type", "3")
                            .text("message", &notice)
                            .end(),
                    )?;
                }
                reply(self.output, id, &answer.result)
            }
        }
    }

    fn initialize(&mut self, parameters: &Value<'_>) -> String {
        let find = |path: &[&str]| {
            path.iter()
                .try_fold(parameters, |value, name| value.get(name))
        };
        let can = |path: &[&str]| find(path).is_some_and(Value::is_true);
        let folders = find(&["workspaceFolders"]).map_or(&[][..], Value::items);
        let root = folders
            .is_empty()
            .then(|| find(&["rootUri"]))
            .flatten()
            .and_then(Value::as_text);

        self.abilities = Abilities {
            snippets: can(&[
                "capabilities",
                "textDocument",
                "completion",
                "completionItem",
                "snippetSupport",
            ]),
            explanations: can(&["initializationOptions", "explanations"]),
            program_changes: can(&["initializationOptions", "programChanges"]),
        };
        self.watches.is_possible = can(&[
            "capabilities",
            "workspace",
            "didChangeWatchedFiles",
            "dynamicRegistration",
        ]);
        self.watches.is_precise = can(&[
            "capabilities",
            "workspace",
            "didChangeWatchedFiles",
            "relativePatternSupport",
        ]);
        self.files.set_folders(
            folders
                .iter()
                .filter_map(|folder| folder.get("uri")?.as_text())
                .chain(root)
                .filter_map(uris::to_path),
        );

        let triggers = |characters: &[&str]| list(characters.iter().map(|text| quote(text)));
        let capabilities = Object::new()
            .text("positionEncoding", "utf-16")
            .field(
                "textDocumentSync",
                r#"{"openClose":true,"change":2,"save":true}"#,
            )
            .field(
                "completionProvider",
                Object::new()
                    .field(
                        "triggerCharacters",
                        triggers(&[".", "\"", "/", "@", " ", ","]),
                    )
                    .end(),
            )
            .field("hoverProvider", "true")
            .field(
                "signatureHelpProvider",
                Object::new()
                    .field("triggerCharacters", triggers(&["(", ","]))
                    .end(),
            )
            .field("definitionProvider", "true")
            .field("referencesProvider", "true")
            .field("documentSymbolProvider", "true")
            .field("codeActionProvider", r#"{"codeActionKinds":["quickfix"]}"#)
            .field("documentLinkProvider", "{}")
            .field("documentFormattingProvider", "true")
            .field("renameProvider", r#"{"prepareProvider":true}"#)
            .field("callHierarchyProvider", "true")
            .field("inlayHintProvider", "true")
            .field(
                "semanticTokensProvider",
                Object::new()
                    .field("legend", color_legend())
                    .field("full", "true")
                    .end(),
            )
            .field(
                "experimental",
                Object::new().field("requests", own::abilities()).end(),
            )
            .end();

        Object::new()
            .field("capabilities", capabilities)
            .field(
                "serverInfo",
                Object::new()
                    .text("name", "CLRS SDK")
                    .text("version", env!("CARGO_PKG_VERSION"))
                    .end(),
            )
            .end()
    }

    // ---- Avisos del editor

    fn notice(&mut self, method: &str, parameters: &Value<'_>) -> io::Result<()> {
        let document = parameters.get("textDocument");
        let uri = document
            .and_then(|document| document.get("uri")?.as_text())
            .unwrap_or_default();
        let version = document
            .and_then(|document| document.get("version"))
            .map(|version| version.raw.to_owned());

        match method {
            "textDocument/didOpen" => {
                let text = document
                    .and_then(|document| document.get("text")?.as_text())
                    .unwrap_or_default();

                self.open(uri, version, text)
            }
            "textDocument/didChange" => self.change(
                uri,
                version,
                parameters.get("contentChanges").map_or(&[], Value::items),
            ),
            "textDocument/didSave" => {
                if self
                    .documents
                    .get(uri)
                    .is_some_and(|document| document.due.is_some())
                {
                    self.publish(uri)?;
                }
                Ok(())
            }
            "textDocument/didClose" => self.close(uri),
            "workspace/didChangeWatchedFiles" => {
                for change in parameters.get("changes").map_or(&[][..], Value::items) {
                    if let Some(path) = change
                        .get("uri")
                        .and_then(Value::as_text)
                        .and_then(uris::to_path)
                    {
                        let is_deleted =
                            change.get("type").and_then(Value::as_index) == Some(DELETED);

                        self.files.set_deleted(&path, is_deleted);
                        self.invalidate(&path)?;
                    }
                }
                Ok(())
            }
            _ => Ok(()),
        }
    }

    fn open(&mut self, uri: &str, version: Option<String>, text: &str) -> io::Result<()> {
        let path = uris::to_path(uri);

        if let Some(path) = &path {
            self.files.open(path, uri, text);
        }
        self.documents.insert(
            uri.to_owned(),
            OpenDocument {
                path: path.clone(),
                version,
                text: Text::new(text),
                analyzed: None,
                dependencies: BTreeSet::new(),
                due: None,
            },
        );
        if let Some(path) = path {
            self.invalidate(&path)?;
        }
        self.publish(uri)
    }

    fn change(
        &mut self,
        uri: &str,
        version: Option<String>,
        changes: &[Value<'_>],
    ) -> io::Result<()> {
        let Some(document) = self.documents.get_mut(uri) else {
            return Ok(());
        };

        for change in changes {
            let new = change
                .get("text")
                .and_then(Value::as_text)
                .unwrap_or_default();

            document.text = match change.get("range").and_then(read_range) {
                None => Text::new(new),
                Some((first, last)) => {
                    let start = document.text.offset_at(first);
                    let end = document.text.offset_at(last).max(start);
                    let old = document.text.as_str();

                    Text::new(format!("{}{new}{}", &old[..start], &old[end..]))
                }
            };
        }
        document.version = version;
        document.analyzed = None;
        document.due = Some(Instant::now() + PAUSE);

        if let Some(path) = document.path.clone() {
            self.files.open(&path, uri, document.text.as_str());
            self.invalidate(&path)?;
        }
        Ok(())
    }

    fn close(&mut self, uri: &str) -> io::Result<()> {
        let Some(document) = self.documents.remove(uri) else {
            return Ok(());
        };

        // Al cerrarse sin guardar, su contenido vuelve a ser el del disco.
        if let Some(path) = &document.path {
            self.files.close(path);
            self.invalidate(path)?;
        }
        notify(
            self.output,
            "textDocument/publishDiagnostics",
            &Object::new()
                .text("uri", uri)
                .field("diagnostics", "[]")
                .end(),
        )
    }

    /// Un archivo cambió: los documentos que lo incluyen se vuelven a analizar. Si el editor pidió algo de ellos, ya no vale.
    fn invalidate(&mut self, path: &str) -> io::Result<()> {
        let changed = key(path);

        for (uri, document) in &mut self.documents {
            if document.dependencies.contains(&changed) {
                let was_analyzed = document.analyzed.take().is_some();

                document.due = Some(Instant::now() + PAUSE);
                if was_analyzed && self.abilities.program_changes {
                    notify(
                        self.output,
                        "clrs/programChanged",
                        &Object::new().text("uri", uri).end(),
                    )?;
                }
            }
        }
        Ok(())
    }

    // ---- Análisis

    /// El análisis del documento de una petición. Una puede llevar su texto: entonces no importa si está abierto, ni si el servidor ya
    /// sabe lo último que se escribió en él.
    fn asked(&mut self, uri: &str, parameters: &Value<'_>) -> Option<Rc<Document>> {
        let is_known = |text: &str| {
            self.documents
                .get(uri)
                .is_some_and(|document| document.text.as_str() == text)
        };

        match parameters.get("text").and_then(Value::as_text) {
            Some(text) if !is_known(text) => Some(Rc::new(Document::open(
                uris::to_path(uri).as_deref(),
                text,
                &self.files,
            ))),
            _ => self.analyze(uri),
        }
    }

    /// El análisis de un documento abierto.
    fn analyze(&mut self, uri: &str) -> Option<Rc<Document>> {
        let document = self.documents.get_mut(uri)?;

        if let Some(analyzed) = &document.analyzed {
            return Some(Rc::clone(analyzed));
        }

        let analyzed = Rc::new(Document::open(
            document.path.as_deref(),
            document.text.as_str(),
            &self.files,
        ));

        document.dependencies = analyzed
            .dependencies()
            .iter()
            .map(|path| key(path))
            .collect();
        document.analyzed = Some(Rc::clone(&analyzed));
        Some(analyzed)
    }

    fn publish_due(&mut self, now: Instant) -> io::Result<()> {
        let due: Vec<_> = self
            .documents
            .iter()
            .filter(|(_, document)| document.due.is_some_and(|due| due <= now))
            .map(|(uri, _)| uri.clone())
            .collect();

        for uri in due {
            self.publish(&uri)?;
        }
        Ok(())
    }

    fn publish(&mut self, uri: &str) -> io::Result<()> {
        if let Some(document) = self.documents.get_mut(uri) {
            document.due = None;
        }

        let found = panic::catch_unwind(AssertUnwindSafe(|| {
            let document = self.analyze(uri)?;

            let shaper = Shaper {
                document: &document,
                uri,
                files: &self.files,
            };

            Some((problems(shaper), document))
        }));
        let Ok(Some((problems, document))) = found else {
            return Ok(());
        };
        let version = self
            .documents
            .get(uri)
            .and_then(|document| document.version.clone());

        notify(
            self.output,
            "textDocument/publishDiagnostics",
            &Object::new()
                .text("uri", uri)
                .optional("version", version)
                .field("diagnostics", problems)
                .end(),
        )?;
        self.watch(&document)
    }

    /// Pide al editor que avise si cambia un archivo incluido, también si está fuera de sus carpetas o todavía no existe.
    fn watch(&mut self, document: &Document) -> io::Result<()> {
        if !self.watches.is_possible {
            return Ok(());
        }

        let mut added = Vec::new();

        for path in document.dependencies() {
            let folder = if self.watches.is_precise {
                path.rsplit_once('/').map_or("", |(folder, _)| folder)
            } else {
                ""
            };

            if self.watches.folders.insert(folder.to_owned()) {
                let pattern = if folder.is_empty() {
                    quote("**/*.clrs")
                } else {
                    Object::new()
                        .text("baseUri", &uris::from_path(folder))
                        .text("pattern", "*.clrs")
                        .end()
                };

                added.push(Object::new().field("globPattern", pattern).end());
            }
        }
        if added.is_empty() {
            return Ok(());
        }

        self.watches.requests += 1;

        let id = format!("clrs-{}", self.watches.requests);
        let registration = Object::new()
            .text("id", &id)
            .text("method", "workspace/didChangeWatchedFiles")
            .field(
                "registerOptions",
                Object::new().list("watchers", added).end(),
            )
            .end();

        send(
            self.output,
            Object::new()
                .text("id", &id)
                .text("method", "client/registerCapability")
                .field(
                    "params",
                    Object::new().list("registrations", [registration]).end(),
                ),
        )
    }
}

fn send(output: &mut impl Write, message: Object) -> io::Result<()> {
    transport::write(output, &message.text("jsonrpc", "2.0").end())
}

fn reply(output: &mut impl Write, id: &str, result: &str) -> io::Result<()> {
    send(
        output,
        Object::new().field("id", id).field("result", result),
    )
}

fn fail(output: &mut impl Write, id: &str, code: i32, message: &str) -> io::Result<()> {
    let error = Object::new()
        .field("code", code.to_string())
        .text("message", message)
        .end();

    send(output, Object::new().field("id", id).field("error", error))
}

fn fail_inside(output: &mut impl Write, id: &str) -> io::Result<()> {
    fail(
        output,
        id,
        codes::INTERNAL_ERROR,
        "El servidor de CLRS falló con esta petición.",
    )
}

fn notify(output: &mut impl Write, method: &str, parameters: &str) -> io::Result<()> {
    send(
        output,
        Object::new()
            .text("method", method)
            .field("params", parameters),
    )
}
