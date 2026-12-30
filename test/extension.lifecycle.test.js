import assert from "node:assert/strict";
import test from "node:test";

import { DisposableStore } from "../extension/application/DisposableStore.js";
import { TestTree } from "../extension/testing/TestTree.js";
import { TestWorkspace } from "../extension/testing/TestWorkspace.js";

test("los ámbitos liberan recursos en orden inverso, incluso si uno falla", () => {
    const disposed = [];
    const monitor = { dispose: () => disposed.push("monitor") };
    const editor = new DisposableStore();
    const execution = new DisposableStore();
    const root = new DisposableStore();
    const failure = new Error("fallo al eliminar el panel");
    const panel = { dispose() { disposed.push("panel"); throw failure; } };
    editor.add({ dispose: () => disposed.push("editor") });
    execution.add({ dispose: () => disposed.push("terminal") }, panel, panel);
    root.add(monitor, editor, execution);

    assert.throws(() => root.dispose(), error =>
        error instanceof AggregateError && error.errors[0].errors[0] === failure);
    assert.deepEqual(disposed, ["panel", "terminal", "editor", "monitor"]);
    root.dispose();
    const late = { dispose: () => disposed.push("registro tardío") };
    execution.add(late, late);
    assert.deepEqual(disposed, ["panel", "terminal", "editor", "monitor", "registro tardío"]);
    assert.equal(root.resources.length, 0);
    assert.equal(execution.resources.length, 0);
});

test("crear los observadores de pruebas es reversible si falla uno", () => {
    const failure = new Error("segundo observador no disponible");
    const disposed = [];
    const resource = name => ({ dispose() { disposed.push(name); } });
    const workspace = new TestWorkspace({
        workspace: {
            createFileSystemWatcher: () => ({
                ...resource("observador"), onDidCreate: () => resource("crear"), onDidChange: () => resource("cambiar"),
                onDidDelete() { throw failure; }
            })
        }
    });

    assert.throws(() => workspace.subscribe({ onChange() {}, onDelete() {}, onReset() {} }), error => error === failure);
    assert.deepEqual(disposed, ["cambiar", "crear", "observador"]);
});

test("una lectura pendiente no repuebla el panel de pruebas después de desactivar", async () => {
    const reading = Promise.withResolvers();
    const uri = { toString: () => "file:///p/tardia.prueba.clrs" };
    let removals = 0;
    let listener;
    const tree = new TestTree({
        vscodeApi: { tests: { createTestController() { assert.fail("No debe abrir un panel."); } } },
        workspace: {
            subscribe(value) { listener = value; return { dispose() { removals += 1; } }; },
            listFiles: async () => [uri],
            read: () => reading.promise
        },
        listTests: async () => ({ tests: [{ name: "ProbarX", title: "X", tags: [], hasCases: false, range: { start: {}, end: {} } }] }),
        debounceMs: 0, developerLogger: { error: message => assert.fail(message) }
    });
    const ready = tree.start();

    await new Promise(resolve => setImmediate(resolve));
    tree.dispose();
    listener.onChange(uri);
    reading.resolve("incluir \"clrs.lib.tst\"\nProbarX()\n    AfirmarIgual(1, 1)\n");
    await ready;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual([removals, tree.controller, tree.getFile(uri)], [1, null, null]);
});
