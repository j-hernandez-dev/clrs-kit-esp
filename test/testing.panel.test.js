import nodeTest from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { DebugConnection } from "../extension/sdk/DebugConnection.js";
import { runSdkTests } from "../extension/testing/SdkTestRun.js";
import { TestWorkspace } from "../extension/testing/TestWorkspace.js";
import { WITHOUT_SDK } from "./support/InstalledSdk.js";
import { draw, find, list, openPanel as open, ROOT, settle, states } from "./support/TestPanelHarness.js";

const test = (name, ...rest) => nodeTest(name, { skip: WITHOUT_SDK, ...(rest.length > 1 ? rest[0] : {}) }, rest.at(-1));

/**
 * El panel de pruebas de VS Code: el árbol se lee sin ejecutar nada, y al
 * ejecutar usa CLRS SDK, de verdad.
 */

const TST = "incluir \"clrs.lib.tst\"\n";
const FILE = "orden.prueba.clrs";

const PROGRAM = `${TST}incluir "./cuenta.clrs"

/* @etiquetas lenta, examen */
ProbarSuma()
    escribir "sumando"
    AfirmarIgual(3, Sumar(1, 2))

CasosRestar()
    retornar [["bien", 5, 3], ["mal", 5, 9]]

ProbarRestar(caso, a, esperado)
    AfirmarIgual(esperado, a - 2)

ProbarDeMas()
    Retirar(1, 2)

ProbarOmitida()
    OmitirPrueba("falta decidir")
`;
const LIBRARY = "incluir \"clrs.lib.std\"\nSumar(a, b)\n    retornar a + b\nRetirar(a, b)\n    LanzarError(\"Saldo insuficiente\")\n";
const PROJECT = Object.freeze({ [FILE]: PROGRAM, "cuenta.clrs": LIBRARY });

// Árbol --------------------------------------------------------------------------------------

test("el panel lista los archivos y sus pruebas sin ejecutar nada", async () => {
    const { vscode, tree } = await open({ ...PROJECT, "sub/otra.prueba.clrs": `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n`, "sub/vacia.prueba.clrs": TST });

    assert.deepEqual(draw(tree.controller.items), [
        { [FILE]: ["Suma", "Restar", "De mas", "Omitida"] }, { "sub/otra.prueba.clrs": ["X"] }
    ]);
    assert.deepEqual([tree.controller.id, tree.controller.label], ["clrs", "Pruebas CLRS"]);

    const suma = find(tree, FILE, "Suma");
    assert.deepEqual(suma.range.values, [4, 0, 4, 10]);
    assert.deepEqual(suma.tags.map(tag => tag.id), ["lenta", "examen"]);
    assert.equal(vscode.runs.length, 0);
});

test("sin pruebas no se ocupa el panel, y aparece al crear la primera", async () => {
    const { vscode, tree, runner } = await open({ "a.clrs": "escribir 1" });

    assert.equal(vscode.controllers.length, 0);
    assert.equal(runner.profile, null);

    vscode.files["nueva.prueba.clrs"] = `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n`;
    vscode.emit("create", vscode.uriOf(path.join(ROOT, "nueva.prueba.clrs")));
    await settle();
    assert.deepEqual(draw(tree.controller.items), [{ "nueva.prueba.clrs": ["X"] }]);
    assert.deepEqual([runner.profile, runner.debugProfile].map(({ values }) => values.slice(0, 2)), [["Ejecutar", 1], ["Depurar", 2]]);

    delete vscode.files["nueva.prueba.clrs"];
    vscode.emit("delete", vscode.uriOf(path.join(ROOT, "nueva.prueba.clrs")));
    assert.equal(tree.controller.items.size, 0);
    tree.dispose();
    assert.equal(vscode.controllers[0].isDisposed, true);
});

test("el árbol sigue lo que se escribe, y un error pasajero no lo vacía", async () => {
    const { vscode, tree } = await open(PROJECT);
    const uri = vscode.uris.get(FILE);
    const suma = find(tree, FILE, "Suma");
    let text = PROGRAM;
    const document = { uri, getText: () => text };
    const write = async value => { text = value; vscode.emit("edit", { document }); await settle(); };

    vscode.documents.push(document);
    await write(PROGRAM.replace("ProbarOmitida()", "ProbarOmitida("));
    assert.deepEqual(draw(tree.controller.items), [{ [FILE]: ["Suma", "Restar", "De mas", "Omitida"] }]);
    await write(PROGRAM.replace("ProbarOmitida()", "ProbarNueva()").replace("\n\n/*", "\n\n\n\n/*"));
    assert.deepEqual(draw(tree.controller.items), [{ [FILE]: ["Suma", "Restar", "De mas", "Nueva"] }]);
    // El mismo elemento conserva su último resultado.
    assert.equal(find(tree, FILE, "Suma"), suma);
    assert.equal(suma.range.values[0], 6);
    await write("escribir 1");
    assert.equal(tree.controller.items.size, 0);

    const broken = await open({ [FILE]: "ProbarX(\n" });
    assert.match(find(broken.tree, FILE).error, /\(línea \d+\)$/u);
});

test("mover o borrar una carpeta actualiza sus archivos, aunque VS Code no los nombre", async () => {
    const body = `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n`;
    const { vscode, tree } = await open({ "a.prueba.clrs": body, "sub/b.prueba.clrs": body });
    const folder = name => vscode.uriOf(path.join(ROOT, name));
    const names = () => list(tree.controller.items).map(({ label }) => label).sort();
    let searches = 0;
    const { findFiles } = vscode.api.workspace;
    vscode.api.workspace.findFiles = (...values) => { searches += 1; return findFiles(...values); };

    delete vscode.files["sub/b.prueba.clrs"];
    vscode.files["otra/b.prueba.clrs"] = body;
    vscode.uris.set("otra/b.prueba.clrs", vscode.uriOf(path.join(ROOT, "otra", "b.prueba.clrs")));
    vscode.emit("folder-delete", folder("sub"));
    vscode.emit("folder-create", folder("otra"));
    await settle();
    assert.deepEqual(names(), ["a.prueba.clrs", "otra/b.prueba.clrs"]);
    // Los dos avisos son un solo cambio, y lo que no es una carpeta con pruebas no cuenta.
    assert.equal(searches, 1);
    vscode.emit("folder-create", folder("dato.txt"));
    vscode.emit("folder-delete", folder("dato.txt"));
    vscode.emit("folder-delete", folder("otr"));
    await settle();
    assert.equal(searches, 1);

    delete vscode.files["otra/b.prueba.clrs"];
    vscode.emit("folder-delete", folder("otra"));
    await settle();
    assert.deepEqual(names(), ["a.prueba.clrs"]);
});

test("con varias carpetas abiertas, el nombre empieza por la suya", async () => {
    const { vscode, tree } = await open({ "sub/a.prueba.clrs": `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n` });

    vscode.api.workspace.workspaceFolders.push({ name: "otra", uri: vscode.uriOf(path.join(ROOT, "..", "otra")) });
    assert.equal(tree.workspace.describeFile(vscode.uris.get("sub/a.prueba.clrs")), "proyecto/sub/a.prueba.clrs");
    assert.deepEqual(draw(tree.controller.items), [{ "sub/a.prueba.clrs": ["X"] }]);
});

test("un archivo que se abre suelto también aparece, y sale al cerrarlo y actualizar", async () => {
    const { vscode, tree } = await open({ "a.clrs": "escribir 1" });
    const uri = vscode.uriOf(path.join(ROOT, "..", "suelto.prueba.clrs"));
    const document = { uri, isClosed: false, getText: () => `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n` };

    vscode.documents.push(document, { uri: { ...uri, scheme: "untitled" }, getText: () => "" });
    vscode.emit("open", document);
    await settle();
    assert.deepEqual(draw(tree.controller.items), [{ "suelto.prueba.clrs": ["X"] }]);
    await tree.refresh();
    assert.equal(tree.controller.items.size, 1);
    // VS Code puede conservar el documento de un archivo borrado.
    document.isDeleted = true;
    await tree.refresh();
    assert.equal(tree.controller.items.size, 0);
    document.isDeleted = false;
    await tree.refresh();
    assert.equal(tree.controller.items.size, 1);
    document.isClosed = true;
    await tree.refresh();
    assert.equal(tree.controller.items.size, 0);
});

// Ejecución ------------------------------------------------------------------------------------

test("ejecutar todo muestra cada resultado, con sus casos y su lugar", async () => {
    const { vscode, tree, runner, errors } = await open(PROJECT);
    await runner.run({});
    const [run] = vscode.runs;

    assert.deepEqual(errors, []);
    assert.equal(run.isEnded, true);
    assert.deepEqual(draw(tree.controller.items), [{ [FILE]: ["Suma", { Restar: ["bien", "mal"] }, "De mas", "Omitida"] }]);
    // De una prueba con casos responden ellos: VS Code reúne sus estados.
    assert.deepEqual(states(run), { Suma: "passed", bien: "passed", mal: "failed", "De mas": "errored", Omitida: "skipped" });
    assert.deepEqual(run.events.slice(0, 4).map(([kind, item]) => `${kind} ${item.label}`),
        ["enqueued Suma", "enqueued De mas", "enqueued Omitida", "started Suma"]);

    const messageOf = label => run.events.find(([kind, item]) => item.label === label && ["failed", "errored"].includes(kind))[2];
    assert.equal(messageOf("mal").message, "Se esperaba 9 y se obtuvo 3.");
    assert.deepEqual([messageOf("mal").location.uri, messageOf("mal").location.range.values], [vscode.uris.get(FILE), [12, 4, 12, 33]]);
    // Un error en otro archivo lleva a ese archivo.
    assert.equal(messageOf("De mas").message, "Saldo insuficiente");
    assert.equal(path.basename(messageOf("De mas").location.uri.fsPath), "cuenta.clrs");
    assert.equal(messageOf("De mas").location.range.values[0], 4);

    // La salida es la de la terminal.
    const output = run.output.replaceAll(/\u001b\[[0-9]*m/gu, "");
    assert.match(output, /● Pruebas CLRS\r\n[^]*▶ orden\.prueba\.clrs\r\n[^]*✓ Suma\r\n[^]*✕ 1 falló, 1 tuvo un error, 2 pasaron y 1 omitida\r\n/u);
    assert.doesNotMatch(output, /(?<!\r)\n/u);
});

test("el mensaje junto al código dice los dos valores, también si falló antes de la prueba", async () => {
    const { vscode, runner } = await open({
        "a.prueba.clrs": `${TST}ProbarA(x)\n    AfirmarIgual(1, x)\nCasosA()\n    AfirmarContiene(3, [1, 2])\n    retornar [[1]]\n`,
        "b.prueba.clrs": `${TST}AfirmarIgual(1, 2)\nProbarB()\n    AfirmarIgual(1, 1)\n`
    });

    await runner.run({});
    assert.deepEqual(vscode.runs[0].events.filter(([kind]) => kind === "errored").map(([, , { message }]) => message), [
        "«CasosA» no pudo dar los casos. Se buscaba 3 en [1, 2].",
        "No se pudo cargar el programa. Se esperaba 1 y se obtuvo 2."
    ]);
});

test("se ejecuta un archivo, una prueba, un caso o lo que quede al excluir", async () => {
    const { vscode, tree, runner } = await open(PROJECT);
    const ran = async request => {
        await runner.run(request);
        return vscode.runs.at(-1).events.filter(([kind]) => !["enqueued", "started"].includes(kind)).map(([, item]) => item.label);
    };

    assert.deepEqual(await ran({ include: [find(tree, FILE, "Suma")] }), ["Suma"]);
    assert.deepEqual(await ran({ include: [find(tree, FILE, "Restar")] }), ["bien", "mal"]);

    assert.deepEqual(vscode.runs.at(-1).events[0].slice(0, 2).map(value => value.label ?? value), ["started", "bien"]);

    const [good, bad] = ["bien", "mal"].map(label => find(tree, FILE, "Restar", label));
    assert.deepEqual(await ran({ include: [bad] }), ["mal"]);
    assert.deepEqual(vscode.runs.at(-1).events.map(([kind]) => kind), ["enqueued", "started", "failed"]);
    // Ejecutar un solo caso no borra los demás.
    assert.equal(find(tree, FILE, "Restar", "bien"), good);
    assert.deepEqual(await ran({ include: [bad, find(tree, FILE, "Restar")] }), ["bien", "mal"]);
    assert.deepEqual(await ran({ include: [find(tree, FILE)], exclude: [good, find(tree, FILE, "Suma"), find(tree, FILE, "De mas")] }), ["mal", "Omitida"]);
    assert.deepEqual(await ran({ exclude: [find(tree, FILE)] }), []);
});

test("se ejecuta lo que se ve en el editor, y los casos que ya no salen desaparecen", async () => {
    const { vscode, tree, runner } = await open(PROJECT);
    await runner.run({ include: [find(tree, FILE, "Restar")] });

    const text = PROGRAM.replace("[\"bien\", 5, 3], [\"mal\", 5, 9]", "[\"único\", 5, 3]");
    vscode.documents.push({ uri: vscode.uris.get(FILE), getText: () => text });
    await runner.run({ include: [find(tree, FILE, "Restar")] });
    assert.deepEqual(draw(find(tree, FILE, "Restar").children), ["único"]);
});

test("lo que se ejecuta en el panel también se puede ver paso a paso en el diagrama", async () => {
    const { vscode, tree, runner, resultStore } = await open(PROJECT);
    const uri = vscode.uris.get(FILE);
    const stored = () => {
        const { results, ...file } = resultStore.getSnapshot(uri.fsPath);
        return { ...file, results: results.map(({ name, caseName, status, steps, run }) => [name, caseName, status, steps.steps.length > 0, run]) };
    };

    vscode.documents.push({ uri, version: 6, getText: () => PROGRAM });
    await runner.run({});
    assert.deepEqual(stored(), {
        sourcePath: uri.fsPath, documentVersion: 6, run: 1, isRunning: false,
        results: [
            ["ProbarSuma", null, "passed", true, 1], ["ProbarRestar", "bien", "passed", true, 1], ["ProbarRestar", "mal", "failed", true, 1],
            ["ProbarDeMas", null, "errored", true, 1], ["ProbarOmitida", null, "skipped", true, 1]
        ]
    });
    // Repetir un caso sólo cambia el suyo, también al medir la cobertura.
    await runner.run({ include: [find(tree, FILE, "Restar", "mal")] }, undefined, { measuresCoverage: true });
    assert.deepEqual(stored().results.map(([, caseName, , , run]) => [caseName, run]), [[null, 1], ["bien", 1], [null, 1], [null, 1], ["mal", 2]]);
});

test("si el programa tiene errores, falla el archivo y dice dónde", async () => {
    const { vscode, tree, runner } = await open({ ...PROJECT, [FILE]: PROGRAM.replace("Sumar(1, 2)", "noExiste") });
    await runner.run({});

    const [, item, messages] = vscode.runs[0].events.at(-1);
    assert.equal(item, find(tree, FILE));
    assert.deepEqual(messages.map(({ message, location }) => [message, location.range.values[0]]), [["El identificador «noExiste» no está definido.", 6]]);
    assert.match(vscode.runs[0].output, /noExiste/u);

    delete vscode.files[FILE];
    await runner.run({ include: [item] });
    assert.equal(vscode.runs[1].events.at(-1)[2][0].message, "El archivo ya no existe.");
});

test("sin confianza en el espacio de trabajo no se ejecuta nada", async () => {
    const { vscode, runner } = await open(PROJECT, { isTrusted: false });
    await runner.run({});

    const { events, isEnded } = vscode.runs[0];
    assert.equal(isEnded, true);
    assert.deepEqual(events.filter(([kind]) => kind !== "enqueued").map(([kind, item]) => [kind, item.label]), [["errored", FILE]]);
    assert.match(events.at(-1)[2][0].message, /modo restringido no permite ejecutar pruebas/u);
});

test("cancelar detiene la ejecución y no inventa resultados", { timeout: 60000 }, async () => {
    const { vscode, runner } = await open({ [FILE]: `${TST}ProbarA()\n    AfirmarIgual(1, 1)\nProbarCiclo()\n    mientras VERDAD\n        x = 1\nProbarB()\n    AfirmarIgual(1, 1)\n` });
    let cancel;
    const pending = runner.run({}, { isCancellationRequested: false, onCancellationRequested(callback) { cancel = callback; return { dispose() {} }; } });

    while (!vscode.runs[0]?.events.some(([kind, item]) => kind === "started" && item.label === "Ciclo")) {
        assert.notEqual(vscode.runs[0]?.isEnded, true, vscode.runs[0]?.output);
        await settle();
    }
    cancel();
    await pending;
    assert.deepEqual(states(vscode.runs[0]), { A: "passed", Ciclo: "started", B: "enqueued" });
    assert.match(vscode.runs[0].output, /■ Cancelado: 1 pasó/u);
    assert.equal(vscode.runs[0].isEnded, true);
});

test("cambiar el nombre de una prueba mientras se ejecuta no afecta a las demás", async () => {
    const source = `${TST}ProbarFila(caso)\n    AfirmarIgual(caso, caso)\nCasosFila()\n    retornar [["a"], ["b"]]\nProbarLenta()\n    para i = 1 hasta 5000000\n        x = i\n`;
    const { vscode, tree, runner, errors } = await open({ [FILE]: source });
    const uri = vscode.uris.get(FILE);
    let text = source;
    const document = { uri, isClosed: false, getText: () => text };

    vscode.documents.push(document);
    const running = runner.run({});
    while (!vscode.runs[0]?.events.some(([kind, item]) => kind === "started" && item.label === "Lenta")) {
        assert.notEqual(vscode.runs[0]?.isEnded, true, vscode.runs[0]?.output);
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    text = source.replaceAll("Fila", "Otra");
    vscode.emit("edit", { document });
    await settle();
    assert.deepEqual(draw(tree.controller.items), [{ [FILE]: ["Otra", "Lenta"] }]);
    await running;

    assert.deepEqual(errors, []);
    assert.deepEqual(states(vscode.runs[0]), { a: "passed", b: "passed", Lenta: "passed" });
});

test("sin CLRS SDK se dice una vez, y no se intenta con los demás archivos", async () => {
    const body = `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n`;
    const missing = Object.assign(new Error("interno"), { code: "CLRS_SDK_NOT_FOUND", publicMessage: "Hace falta CLRS SDK." });
    const { vscode, runner, errors, explained } = await open({ "a.prueba.clrs": body, "b.prueba.clrs": body },
        { sdk: { find: async () => { throw missing; } } });

    await runner.run({});
    assert.deepEqual([errors, explained], [[], [missing]]);
    assert.deepEqual(vscode.runs[0].events.filter(([kind]) => kind !== "enqueued").map(([kind, item, [{ message }]]) => [kind, item.label, message]),
        [["errored", "a.prueba.clrs", "Hace falta CLRS SDK."]]);
    assert.equal(vscode.runs[0].isEnded, true);
});

test("si el SDK se cierra a medias, el archivo lo dice y lo que ya había terminado se queda", async () => {
    const connect = (command, options) => new DebugConnection(command, {
        ...options,
        onEvent(event, body) {
            options.onEvent(event, body);
            if (event === "clrs/testFinished") { options.onClose("Se cortó."); }
        }
    });
    const { vscode, runner } = await open(PROJECT, { runTests: (sdk, request) => runSdkTests(sdk, { ...request, connect }) });

    await runner.run({});
    const { events, isEnded } = vscode.runs[0];
    assert.deepEqual([events.find(([kind]) => kind === "passed")[1].label, isEnded], ["Suma", true]);
    assert.match(events.at(-1)[2][0].message, /CLRS SDK terminó antes de tiempo\. Se cortó\./u);
});

test("se ejecuta lo que está escrito sin guardar, también de los archivos que se incluyen", () => {
    const document = (fsPath, isDirty, extra = {}) => ({ uri: { scheme: "file", fsPath }, isDirty, getText: () => fsPath, ...extra });
    const workspace = new TestWorkspace({ workspace: { textDocuments: [
        document("/p/a.clrs", true), document("/p/b.clrs", false), document("/p/notas.md", true),
        document("/p/c.clrs", true, { isClosed: true }), document("Sin título", true, { uri: { scheme: "untitled", fsPath: "a.clrs" } })
    ] } });

    assert.deepEqual(workspace.listUnsaved(), [{ path: "/p/a.clrs", text: "/p/a.clrs" }]);
});
