import assert from "node:assert/strict";
import test from "node:test";

import { RequirementChangeMonitor } from "../extension/adapters/RequirementChangeMonitor.js";
import { CLRSRequirementDiagnosticsProvider } from "../extension/providers/RequirementDiagnosticsProvider.js";
import { MemorySourceResolver } from "./support/MemorySourceResolver.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { programReader } from "./support/ProgramReader.js";

const requirement = id => `/*\n#id ${id}\n#requisito Nombre\n#descripcion Texto.\n*/\n`;
const link = id => `/* #implementa ${id} */\nx = 1\n`;

/** Un editor con los archivos abiertos de `open`; `disk` son los demás. */
function createEditor(open, disk = {}) {
    const listeners = {};
    const files = new Map(Object.entries(disk).map(([name, text]) => [`/p/${name}`, text]));
    const documents = [];
    const published = new Map();
    // Cada evento puede tener varios suscriptores; al quedarse sin ninguno, desaparece.
    const event = name => listener => {
        const subscribers = listeners[name]?.subscribers ?? new Set();
        listeners[name] ??= Object.assign(value => subscribers.forEach(notify => notify(value)), { subscribers });
        subscribers.add(listener);
        return {
            dispose: () => {
                subscribers.delete(listener);
                if (subscribers.size === 0) {
                    delete listeners[name];
                }
            }
        };
    };
    const openDocument = (name, text, uri = { scheme: "file", fsPath: `/p/${name}` }) => {
        const document = {
            text, languageId: "clrs-es", fileName: name, uri: { ...uri, toString: () => `${uri.scheme}:${name}` },
            getText() { return this.text; }, get lineCount() { return this.text.split("\n").length; },
            lineAt(line) { return { text: this.text.split("\n")[line] }; }
        };
        documents.push(document);
        return document;
    };

    for (const [name, text] of Object.entries(open)) {
        openDocument(name, text);
    }

    const vscode = {
        Diagnostic: class { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
        DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
        DiagnosticRelatedInformation: class { constructor(location, message) { Object.assign(this, { location, message }); } },
        Location: class { constructor(uri, range) { Object.assign(this, { uri, range }); } },
        Range: class { constructor(...values) { this.values = values; } },
        Uri: { file: fsPath => ({ fsPath }) },
        languages: {
            createDiagnosticCollection: () => ({
                set: (uri, items) => published.set(uri.toString(), items),
                delete: uri => published.delete(uri.toString()),
                dispose: () => published.clear()
            })
        },
        workspace: {
            textDocuments: documents,
            onDidOpenTextDocument: event("open"),
            onDidChangeTextDocument: event("change"),
            onDidSaveTextDocument: event("save"),
            onDidCloseTextDocument: event("close"),
            onDidRenameFiles: event("renamed"),
            onDidDeleteFiles: event("removed"),
            createFileSystemWatcher: () => ({
                onDidCreate: event("created"), onDidChange: event("changed"), onDidDelete: event("deleted"), dispose() {}
            })
        },
        window: { onDidChangeWindowState: event("focus") }
    };
    // Los documentos abiertos existen también en el disco, con su texto actual.
    const resolver = {
        canonicalize: path => memory().canonicalize(path),
        read: path => memory().read(path),
        listDirectory: directory => memory().listDirectory(directory)
    };
    const memory = () => new MemorySourceResolver(Object.fromEntries([
        ...files,
        ...documents.filter(({ uri }) => uri.scheme === "file").map(({ uri, text }) => [uri.fsPath, text])
    ]));
    const errors = [];
    const projectService = new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: resolver });
    const monitor = new RequirementChangeMonitor({ vscodeApi: vscode, languageId: "clrs-es" });
    const provider = new CLRSRequirementDiagnosticsProvider({
        vscodeApi: vscode, projectService, changeMonitor: monitor, languageId: "clrs-es", debounceMs: 0,
        developerLogger: { error: message => errors.push(message) }
    });

    return {
        provider, monitor, projectService, documents, listeners, files, errors, openDocument,
        codes: () => Object.fromEntries([...published].map(([key, items]) => [
            key, items.map(({ code }) => code.replace("CLRS_REQUIREMENT_", ""))
        ])),
        published
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test("cada documento abierto recibe sus avisos, y uno sin requisitos no carga nada", async () => {
    const editor = createEditor({
        "principal.clrs": `/* #proyecto P */\n${requirement("RF-001")}`,
        "a.clrs": link("RF-009"),
        "b.clrs": "/* nota @param x */\nx = 1\n"
    }, { "cerrado.clrs": requirement("RF-1") });
    let loads = 0;
    const load = editor.projectService.load.bind(editor.projectService);
    editor.projectService.load = document => {
        loads += 1;
        return load(document);
    };

    assert.equal(await editor.provider.refresh(), true);
    assert.deepEqual(editor.codes(), { "file:principal.clrs": [], "file:a.clrs": ["UNKNOWN_ID"] });
    // Los dos documentos del proyecto comparten la misma carga.
    assert.equal(loads, 1);

    const [diagnostic] = editor.published.get("file:a.clrs");
    assert.deepEqual([diagnostic.source, diagnostic.severity], ["CLRS", 1]);
    assert.deepEqual(diagnostic.range.values, [0, 15, 0, 21]);
    assert.deepEqual(editor.errors, []);
});

test("un cambio en un archivo actualiza los avisos de los demás", async () => {
    const editor = createEditor({
        "principal.clrs": "/* #proyecto P */\n", "a.clrs": link("RF-001"), "b.clrs": "x = 1\n"
    });

    editor.provider.start();
    await settle();
    assert.deepEqual(editor.codes()["file:a.clrs"], ["UNKNOWN_ID"]);

    editor.documents[2].text = requirement("RF-001");
    editor.listeners.change({ document: editor.documents[2] });
    await settle();
    assert.deepEqual(editor.codes(), { "file:principal.clrs": [], "file:a.clrs": [], "file:b.clrs": [] });

    // También uno que aparece en el disco sin abrirse.
    editor.files.set("/p/c.clrs", requirement("RF-001"));
    editor.listeners.created();
    await settle();
    assert.deepEqual(editor.codes()["file:b.clrs"], ["DUPLICATE_ID"]);
    const [{ relatedInformation }] = editor.published.get("file:b.clrs");
    assert.equal(relatedInformation[0].location.uri.fsPath, "/p/c.clrs");

    // Al quitar sus requisitos, el documento deja de tener avisos.
    editor.documents[0].text = "x = 1\n";
    editor.documents[1].text = "x = 1\n";
    editor.listeners.save(editor.documents[0]);
    await settle();
    assert.deepEqual(editor.codes(), { "file:b.clrs": [] });
});

test("dos #proyecto en una carpeta se marcan como error", async () => {
    const editor = createEditor({ "a.clrs": "/* #proyecto Uno */\n", "b.clrs": "/* #proyecto Dos */\n" });

    await editor.provider.refresh();
    assert.deepEqual(editor.codes(), { "file:a.clrs": ["PROJECT_CONFLICT"], "file:b.clrs": ["PROJECT_CONFLICT"] });
    assert.equal(editor.published.get("file:a.clrs")[0].severity, 0);
});

test("sin #proyecto cada documento ve sólo lo que incluye", async () => {
    const editor = createEditor({
        "principal.clrs": `incluir "./a.clrs"\n${requirement("RF-001")}`, "a.clrs": link("RF-001")
    });

    await editor.provider.refresh();
    assert.deepEqual(editor.codes(), { "file:principal.clrs": [], "file:a.clrs": ["UNKNOWN_ID"] });
});

test("un documento sin guardar tiene avisos; la versión de Git y otros lenguajes, no", async () => {
    const editor = createEditor({});
    editor.openDocument("Untitled-1", link("RF-001"), { scheme: "untitled" });
    editor.openDocument("a.clrs", link("RF-001"), { scheme: "git", fsPath: "/p/a.clrs" });
    editor.openDocument("a.js", link("RF-001")).languageId = "javascript";

    await editor.provider.refresh();
    assert.deepEqual(editor.codes(), { "untitled:Untitled-1": ["UNKNOWN_ID"] });
});

test("una carga anterior no pisa a la nueva, y cerrar limpia los avisos", async () => {
    const editor = createEditor({ "a.clrs": link("RF-001") });
    const first = editor.provider.refresh();
    editor.documents[0].text = `${requirement("RF-001")}${link("RF-001")}`;
    const second = editor.provider.refresh();

    assert.deepEqual(await Promise.all([first, second]), [false, true]);
    assert.deepEqual(editor.codes(), { "file:a.clrs": [] });

    editor.provider.start();
    const [document] = editor.documents.splice(0);
    editor.listeners.close(document);
    await settle();
    assert.deepEqual(editor.codes(), {});

    // Al desactivar no queda ninguna suscripción ni carga pendiente.
    editor.openDocument("b.clrs", link("RF-001"));
    editor.provider.schedule();
    editor.provider.dispose();
    editor.monitor.dispose();
    await settle();
    assert.deepEqual([editor.listeners, editor.codes()], [{}, {}]);
});

test("un fallo al cargar se registra y no deja avisos antiguos", async () => {
    const editor = createEditor({ "a.clrs": link("RF-001") });
    await editor.provider.refresh();
    editor.projectService.load = () => Promise.reject(new Error("disco"));
    await editor.provider.refresh();

    assert.deepEqual(editor.codes(), { "file:a.clrs": [] });
    assert.equal(editor.errors.length, 1);
});

test("volver a cargar sólo analiza lo que cambió", async () => {
    const files = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [
        `f${index}.clrs`, requirement(`RF-${String(index).padStart(3, "0")}`)
    ]));
    const editor = createEditor({ "principal.clrs": "/* #proyecto P */\n" }, files);
    const source = { sourceCode: "/* #proyecto P */\n", documentName: "principal.clrs", sourcePath: "/p/principal.clrs" };
    const first = await editor.projectService.load(source);
    const second = await editor.projectService.load(source);

    // El contenido leído es el mismo objeto; los proyectos son independientes.
    assert.notEqual(first, second);
    assert.equal(first.requirements.length, 300);
    assert.ok(first.requirements.every(({ description }, index) => description === second.requirements[index].description));
});

test("el vigilante avisa de lo que puede cambiar un proyecto, y de nada más", () => {
    const editor = createEditor({ "a.clrs": "x = 1\n" });
    const [document] = editor.documents;
    let changes = 0;
    const subscription = editor.monitor.onDidChange(() => { changes += 1; });
    const count = notify => {
        const before = changes;
        notify();
        return changes - before;
    };

    for (const name of ["open", "save", "close"]) {
        assert.equal(count(() => editor.listeners[name](document)), 1, name);
        assert.equal(count(() => editor.listeners[name]({ ...document, languageId: "json" })), 0, name);
        assert.equal(count(() => editor.listeners[name]({ ...document, uri: { scheme: "git" } })), 0, name);
    }

    assert.equal(count(() => editor.listeners.change({ document })), 1);
    for (const name of ["created", "changed", "deleted", "renamed", "removed"]) {
        assert.equal(count(() => editor.listeners[name]({})), 1, name);
    }

    // Al volver a VS Code pudo cambiar algo que no vigila.
    assert.equal(count(() => editor.listeners.focus({ focused: true })), 1);
    assert.equal(count(() => editor.listeners.focus({ focused: false })), 0);

    subscription.dispose();
    assert.equal(count(() => editor.listeners.change({ document })), 0);
    editor.monitor.dispose();
    assert.deepEqual(editor.listeners, {});
});
