//! `clrs lsp`, con un editor de mentira al otro lado. Lo que contesta sobre un programa se compara en `pruebas`; aquí, cómo se
//! habla con él.

mod support;

use std::path::Path;

use clrs::json::{Object, Value, parse, quote};
use support::{Folder, Server};

struct Editor {
    server: Server,
    last_id: usize,
}

impl Editor {
    fn open(options: &str) -> Self {
        let mut editor = Self {
            server: Server::open(&["lsp"]),
            last_id: 0,
        };

        editor.ask("initialize", options);
        editor
    }

    fn send(&mut self, content: &str) {
        self.server.send(content);
    }

    fn wait(&mut self, accepts: impl Fn(&Value<'_>) -> bool) -> String {
        self.server.wait(accepts)
    }

    fn tell(&mut self, method: &str, parameters: &str) {
        self.send(&format!(
            r#"{{"jsonrpc":"2.0","method":"{method}","params":{parameters}}}"#
        ));
    }

    /// Pregunta, y espera la respuesta entera.
    fn ask(&mut self, method: &str, parameters: &str) -> String {
        self.last_id += 1;
        let id = self.last_id;

        self.send(&format!(
            r#"{{"jsonrpc":"2.0","id":{id},"method":"{method}","params":{parameters}}}"#
        ));
        self.wait(|message| message.get("id").map(|id| id.raw) == Some(&id.to_string()))
    }

    fn open_document(&mut self, uri: &str, text: &str) {
        self.tell(
            "textDocument/didOpen",
            &format!(
                r#"{{"textDocument":{{"uri":"{uri}","languageId":"clrs-es","version":1,"text":{}}}}}"#,
                quote(text)
            ),
        );
    }

    /// Los códigos de los siguientes problemas que publica de un documento.
    fn problems(&mut self, uri: &str) -> Vec<String> {
        let message = self.wait(|message| {
            method_of(message) == "textDocument/publishDiagnostics"
                && message.get("params").unwrap().get("uri").unwrap().as_text() == Some(uri)
        });
        let message = parse(&message).unwrap();

        message
            .get("params")
            .unwrap()
            .get("diagnostics")
            .unwrap()
            .items()
            .iter()
            .map(|problem| problem.get("code").unwrap().as_text().unwrap().to_owned())
            .collect()
    }

    /// Se despide como pide el protocolo, y da su código de salida.
    fn close(mut self) -> Option<i32> {
        self.ask("shutdown", "null");
        self.tell("exit", "null");
        self.server.exit_code()
    }
}

fn method_of<'a>(message: &'a Value<'_>) -> &'a str {
    message
        .get("method")
        .and_then(Value::as_text)
        .unwrap_or_default()
}

fn uri_of(path: &Path) -> String {
    let path = path.to_str().unwrap().replace('\\', "/");

    if path.starts_with('/') {
        format!("file://{path}")
    } else {
        format!("file:///{path}")
    }
}

/// El documento y una posición, como parámetros.
fn at(uri: &str, line: u32, character: u32) -> String {
    format!(
        r#"{{"textDocument":{{"uri":"{uri}"}},"position":{{"line":{line},"character":{character}}}}}"#
    )
}

/// Los nombres de unas sugerencias.
fn labels(answer: &str) -> Vec<String> {
    parse(answer)
        .unwrap()
        .get("result")
        .unwrap()
        .items()
        .iter()
        .map(|item| item.get("label").unwrap().as_text().unwrap().to_owned())
        .collect()
}

#[test]
fn a_conversation_starts_and_ends_well() {
    let mut editor = Editor::open("{}");

    assert!(editor.ask("no/existe", "{}").contains("-32601"));
    assert!(
        editor
            .ask("textDocument/hover", &at("file:///p/no-abierto.clrs", 0, 0))
            .contains("no está abierto")
    );

    // Un mensaje que no se entiende no corta la conversación.
    editor.send("{esto no es JSON");
    editor.wait(|message| {
        message
            .get("error")
            .and_then(|error| error.get("code"))
            .map(|code| code.raw)
            == Some("-32700")
    });
    assert!(editor.ask("clrs/catalog", "null").contains("\"Longitud\""));
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn leaving_without_a_word_is_a_failure() {
    let mut editor = Editor::open("{}");

    editor.tell("exit", "null");
    assert_eq!(editor.server.exit_code(), Some(1));

    let mut editor = Editor::open("{}");

    // El editor se cerró de golpe.
    drop(editor.server.input.take());
    assert_eq!(editor.server.exit_code(), Some(1));
}

#[test]
fn changes_are_followed_while_writing() {
    let uri = "file:///p/a.clrs";
    let mut editor = Editor::open("{}");

    editor.open_document(uri, "x = \"😀\"\nescribir x\n");
    assert!(editor.problems(uri).is_empty());

    // Las posiciones cuentan unidades de UTF-16: el emoji ocupa dos.
    editor.tell(
        "textDocument/didChange",
        &format!(
            r#"{{"textDocument":{{"uri":"{uri}","version":2}},"contentChanges":[
                {{"range":{{"start":{{"line":0,"character":7}},"end":{{"line":0,"character":8}}}},"text":""}},
                {{"range":{{"start":{{"line":1,"character":9}},"end":{{"line":1,"character":10}}}},"text":"y"}}]}}"#
        ),
    );
    assert_eq!(editor.problems(uri), ["CLRS_LEXICAL_ERROR"]);

    editor.tell(
        "textDocument/didChange",
        &format!(
            r#"{{"textDocument":{{"uri":"{uri}","version":3}},"contentChanges":[{{"text":"escribir z\n"}}]}}"#
        ),
    );
    assert_eq!(editor.problems(uri), ["CLRS_UNDEFINED_IDENTIFIER"]);

    editor.tell(
        "textDocument/didClose",
        &format!(r#"{{"textDocument":{{"uri":"{uri}"}}}}"#),
    );
    assert!(editor.problems(uri).is_empty());
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn an_included_file_changes_the_document_that_uses_it() {
    let folder = Folder::new();

    folder.write("a.clrs", "incluir \"./b.clrs\"\nescribir Doble(2)\n");
    folder.write("b.clrs", "Doble(n)\n    retornar n * 2\n");

    let (main, included) = (
        uri_of(&folder.path().join("a.clrs")),
        uri_of(&folder.path().join("b.clrs")),
    );
    let mut editor = Editor::open(
        r#"{"capabilities":{"workspace":{"didChangeWatchedFiles":{"dynamicRegistration":true,"relativePatternSupport":true}}}}"#,
    );

    editor.open_document(&main, "incluir \"./b.clrs\"\nescribir Doble(2)\n");
    assert!(editor.problems(&main).is_empty());

    // Pide que se vigile su carpeta.
    let request = editor.wait(|message| method_of(message) == "client/registerCapability");

    assert!(request.contains("\"*.clrs\""), "{request}");

    // Cambia en el disco.
    folder.write("b.clrs", "Triple(n)\n    retornar n * 3\n");
    editor.tell(
        "workspace/didChangeWatchedFiles",
        &format!(r#"{{"changes":[{{"uri":"{included}","type":2}}]}}"#),
    );
    assert_eq!(editor.problems(&main), ["CLRS_UNDEFINED_IDENTIFIER"]);

    // Se abre, y vale lo que hay escrito aunque no esté guardado.
    editor.open_document(&included, "Doble(n)\n    retornar n\n");
    assert!(editor.problems(&main).is_empty());

    // Se cierra sin guardar: vuelve a valer lo del disco.
    editor.tell(
        "textDocument/didClose",
        &format!(r#"{{"textDocument":{{"uri":"{included}"}}}}"#),
    );
    assert_eq!(editor.problems(&main), ["CLRS_UNDEFINED_IDENTIFIER"]);
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn a_document_that_was_never_saved_cannot_include_files() {
    let uri = "untitled:Untitled-1";
    let mut editor = Editor::open("{}");

    editor.open_document(
        uri,
        "incluir \"clrs.lib.std\"\nincluir \"./b.clrs\"\nx = 1\n",
    );
    assert_eq!(editor.problems(uri), ["CLRS_INCLUDE_UNSAVED"]);

    let other = "untitled:Untitled-2";

    editor.open_document(
        other,
        "incluir \"clrs.lib.std\"\nescribir Longitud([1])\nincluir \"\n",
    );
    assert_eq!(
        labels(&editor.ask("textDocument/completion", &at(other, 2, 9))),
        ["clrs.lib.gui", "clrs.lib.tst", "clrs.lib.mem"]
    );
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn a_path_is_completed_with_what_is_in_the_folder() {
    let folder = Folder::new();

    folder.write("a.clrs", "");
    folder.write("lib/pila.clrs", "");
    folder.write("listas.clrs", "");
    folder.write("lista.txt", "");

    let uri = uri_of(&folder.path().join("a.clrs"));
    let mut editor = Editor::open("{}");
    let suggest = |editor: &mut Editor, written: &str| {
        editor.open_document(&uri, written);
        labels(&editor.ask(
            "textDocument/completion",
            &at(&uri, 0, u32::try_from(written.len()).unwrap() - 1),
        ))
    };

    assert_eq!(
        suggest(&mut editor, "incluir \"./\""),
        ["lib/", "listas.clrs"]
    );
    assert_eq!(suggest(&mut editor, "incluir \"./lis\""), ["listas.clrs"]);
    assert_eq!(suggest(&mut editor, "incluir \"./lib/\""), ["pila.clrs"]);
    assert_eq!(suggest(&mut editor, "incluir \".\""), ["./", "../"]);
    assert!(suggest(&mut editor, "incluir \"./nada/\"").is_empty());
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn only_what_the_editor_can_do_is_offered() {
    let uri = "file:///p/a.clrs";
    let source = "Doble(n)\n    retornar n * 2\nescribir Do\nescribir falta\n";
    let ask = |options: &str| {
        let mut editor = Editor::open(options);

        editor.open_document(uri, source);

        let written = editor.ask("textDocument/completion", &at(uri, 2, 11));
        // Un espacio en el código no pide nada.
        let after_space = Object::new()
            .field("textDocument", Object::new().text("uri", uri).end())
            .field("position", r#"{"line":2,"character":9}"#)
            .field("context", r#"{"triggerKind":2,"triggerCharacter":" "}"#)
            .end();

        assert!(labels(&editor.ask("textDocument/completion", &after_space)).is_empty());

        let actions = editor.ask(
            "textDocument/codeAction",
            &format!(
                r#"{{"textDocument":{{"uri":"{uri}"}},"range":{{"start":{{"line":3,"character":9}},"end":{{"line":3,"character":9}}}},"context":{{"diagnostics":[]}}}}"#
            ),
        );

        assert_eq!(editor.close(), Some(0));
        (
            written.contains("Doble(${1:n})"),
            actions.contains("Explicar cómo inicializar"),
        )
    };

    assert_eq!(ask("{}"), (false, false));
    assert_eq!(
        ask(
            r#"{"capabilities":{"textDocument":{"completion":{"completionItem":{"snippetSupport":true}}}},"initializationOptions":{"explanations":true}}"#
        ),
        (true, true)
    );
}

#[test]
fn a_program_is_given_with_the_tree_of_each_file() {
    let folder = Folder::new();

    folder.write("b.clrs", "Doble(n)\n    retornar n * 2\n");
    folder.write("roto.clrs", "x = (\n");

    let uri = uri_of(&folder.path().join("a.clrs"));
    let mut editor = Editor::open("{}");
    let mut program = |source: &str| {
        editor.open_document(&uri, source);
        editor.ask(
            "clrs/program",
            &format!(r#"{{"textDocument":{{"uri":"{uri}"}}}}"#),
        )
    };
    let whole = program("incluir \"./b.clrs\"\nescribir Doble(2)\n");
    let whole = parse(&whole).unwrap();
    let result = whole.get("result").unwrap();
    let files = result.get("files").unwrap().items();
    let names: Vec<_> = files
        .iter()
        .map(|file| file.get("name").unwrap().as_text().unwrap())
        .collect();

    assert_eq!(names, ["a.clrs", "b.clrs"]);
    assert_eq!(result.get("order").unwrap().raw, "[1,0]");
    assert_eq!(result.get("problems").unwrap().raw, "[]");
    assert!(result.get("isCorrect").unwrap().is_true());
    // Cada uno ve lo suyo y lo que incluye.
    assert_eq!(files[0].get("sees").unwrap().raw, "[0,1]");
    assert_eq!(files[1].get("sees").unwrap().raw, "[1]");
    for file in files {
        let tree = file.get("tree").unwrap();

        assert_eq!(tree.get("type").unwrap().as_text(), Some("Program"));
        // Con varios archivos, cada lugar dice en cuál está.
        assert_eq!(
            tree.get("location")
                .unwrap()
                .get("sourceId")
                .unwrap()
                .as_text(),
            file.get("path").unwrap().as_text()
        );
    }

    // El de un archivo incluido no se repite si el editor dice que ya lo tiene.
    let mark = files[1].get("mark").unwrap().as_text().unwrap();
    let known = editor.ask(
        "clrs/program",
        &format!(r#"{{"textDocument":{{"uri":"{uri}"}},"known":["{mark}"]}}"#),
    );

    assert!(files[0].get("mark").is_none());
    assert!(
        known.contains(&format!(r#""libraries":[],"mark":"{mark}"}}"#)),
        "{known}"
    );

    let mut program = |source: &str| {
        editor.open_document(&uri, source);
        editor.ask(
            "clrs/program",
            &format!(r#"{{"textDocument":{{"uri":"{uri}"}}}}"#),
        )
    };
    let broken = program("incluir \"./roto.clrs\"\nescribir 1\n");

    assert!(broken.contains("\"isCorrect\":false"));
    assert!(broken.contains("\"code\":\"CLRS_INCLUDE_FAILED\""));
    assert!(broken.contains("\"tree\":null"));

    let unread = program("x = (\n");

    assert!(unread.contains("\"files\":[],\"order\":[]"));
    assert!(unread.contains("\"code\":\"CLRS_PARSER_ERROR\""));
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn a_program_can_be_asked_with_its_own_text() {
    let uri = "file:///p/a.clrs";
    let mut editor = Editor::open("{}");
    let mut program = |uri: &str, text: &str| {
        editor.ask(
            "clrs/program",
            &format!(
                r#"{{"textDocument":{{"uri":"{uri}"}},"text":{}}}"#,
                quote(text)
            ),
        )
    };

    // No hace falta que esté abierto, ni guardado.
    assert!(program(uri, "x = 1\n").contains(r#""path":"/p/a.clrs""#));

    let unsaved = program(
        "untitled:Sin-1",
        "incluir \"clrs.lib.std\"\nincluir \"./b.clrs\"\n",
    );

    assert!(unsaved.contains("CLRS_INCLUDE_UNSAVED"));
    assert!(
        unsaved.contains(r#""path":null"#) && unsaved.contains(r#""libraries":["clrs.lib.std"]"#)
    );
    assert!(!unsaved.contains("sourceId"));
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn a_text_is_read_without_opening_it() {
    let mut editor = Editor::open("{}");
    let mut ask = |request: &str, text: &str, more: &str| {
        editor.ask(request, &format!(r#"{{"text":{}{more}}}"#, quote(text)))
    };
    let lines = "    x = 1\n    escribir x\n";

    // Unas líneas con sangría sólo se pueden leer sabiendo que son una parte de un programa.
    assert!(
        ask("clrs/tree", lines, "")
            .contains(r#""tree":null,"problems":[{"code":"CLRS_PARSER_ERROR""#)
    );
    assert!(
        ask("clrs/tree", lines, r#","isFragment":true"#).contains(r#""tree":{"type":"Program""#)
    );

    let source = "x = 1\nPersona.Saludar()\n    x = (\n    escribir \"hola\"\nx = Doble(2)\n";

    assert!(
        ask("clrs/functions", source, "")
            .contains(r#""result":[[1,null],[2,"Persona.Saludar"],[5,null]]"#)
    );
    assert!(ask("clrs/words", "escribir Doble(2.5), \"añil\"\n", "").contains(
        r#""result":[[1,1,8,"keyword"],[1,10,5,"function"],[1,16,3,"number"],[1,22,6,"string"]]"#
    ));
    // Un paréntesis en la línea siguiente es de otra instrucción, salvo que ya haya uno abierto.
    assert!(
        ask("clrs/words", "x = z\n(*p).edad = 1\n", "").contains(r#""result":[[2,13,1,"number"]]"#)
    );
    assert!(ask("clrs/words", "x = (F\n  (z))\n", "").contains(r#""result":[[1,6,1,"function"]]"#));
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn an_editor_knows_when_an_included_file_changes_a_program() {
    let folder = Folder::new();
    let uri = |name: &str| uri_of(&folder.path().join(name));
    let mut editor = Editor::open(r#"{"initializationOptions":{"programChanges":true}}"#);
    let source = "incluir \"./b.clrs\"\nescribir Uno()\n";

    folder.write("b.clrs", "Uno()\n    retornar 1\n");
    editor.open_document(&uri("b.clrs"), "Uno()\n    retornar 1\n");
    editor.open_document(&uri("a.clrs"), source);
    assert!(editor.problems(&uri("a.clrs")).is_empty());
    editor.tell(
        "textDocument/didChange",
        &format!(
            r#"{{"textDocument":{{"uri":"{}","version":2}},"contentChanges":[{{"text":"x = 1"}}]}}"#,
            uri("b.clrs")
        ),
    );

    let told = editor.wait(|message| {
        message.get("method").and_then(Value::as_text) == Some("clrs/programChanged")
    });

    assert!(told.contains(&uri("a.clrs")), "{told}");
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn a_cancelled_question_has_one_answer() {
    let uri = "file:///p/a.clrs";
    let mut editor = Editor::open("{}");

    editor.open_document(uri, "x = 1\n");
    editor.send(&format!(
        r#"{{"jsonrpc":"2.0","id":"a","method":"textDocument/completion","params":{}}}"#,
        at(uri, 0, 0)
    ));
    editor.tell("$/cancelRequest", r#"{"id":"a"}"#);

    let answer = editor.wait(|message| message.get("id").map(|id| id.raw) == Some("\"a\""));

    // Según lo que tarde en llegar, ya se había contestado.
    assert!(answer.contains("-32800") || answer.contains("\"result\""));
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn the_tests_of_a_file_are_listed_without_opening_it() {
    let mut editor = Editor::open("{}");
    let mut ask = |text: &str| editor.ask("clrs/tests", &format!(r#"{{"text":{}}}"#, quote(text)));
    let answer = ask("/* @etiquetas lenta */\nProbarDosVeces(n)\n    x = n\n");

    assert!(
        answer.contains(
            r#""result":{"tests":[{"name":"ProbarDosVeces","title":"Dos veces","tags":["lenta"],"hasCases":true,"range":{"start":{"line":1,"character":0},"end":{"line":1,"character":14}}}]}"#
        ),
        "{answer}"
    );
    assert!(ask("escribir 1\n").contains(r#""result":{"tests":[]}"#));

    let problem = ask("ProbarA(\n");

    assert!(problem.contains(r#""problem":{"message":"#) && problem.contains(r#""line":1"#));
    assert_eq!(editor.close(), Some(0));
}

#[test]
fn a_deleted_file_is_missing_even_if_the_editor_keeps_it() {
    let folder = Folder::new();
    let uri = |name: &str| uri_of(&folder.path().join(name));
    let mut editor = Editor::open("{}");

    folder.write("a.clrs", "incluir \"./b.clrs\"\nescribir Uno()\n");
    folder.write("b.clrs", "Uno()\n    retornar 1\n");
    editor.open_document(&uri("b.clrs"), "Uno()\n    retornar 1\n");
    editor.open_document(&uri("a.clrs"), "incluir \"./b.clrs\"\nescribir Uno()\n");
    assert!(editor.problems(&uri("a.clrs")).is_empty());

    let mut change = |kind: u32| {
        editor.tell(
            "workspace/didChangeWatchedFiles",
            &format!(
                r#"{{"changes":[{{"uri":"{}","type":{kind}}}]}}"#,
                uri("b.clrs")
            ),
        );
        editor.problems(&uri("a.clrs"))
    };

    folder.remove("b.clrs");
    assert_eq!(change(3), ["CLRS_INCLUDE_NOT_FOUND"]);
    folder.write("b.clrs", "Uno()\n    retornar 1\n");
    assert!(change(1).is_empty());
}
