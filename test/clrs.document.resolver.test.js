import assert from "node:assert/strict";
import test from "node:test";

import { VSCodeClrsDocumentResolver } from "../extension/adapters/VSCodeClrsDocumentResolver.js";
import { VSCodeCodeHost } from "../extension/adapters/VSCodeCodeHost.js";
import { VSCodeDebugHost } from "../extension/adapters/VSCodeDebugHost.js";
import { registerCodeCommands } from "../extension/commands/CodeCommands.js";
import { registerComplexityReportCommands } from "../extension/commands/ComplexityReportCommands.js";
import { registerDebugCommands } from "../extension/commands/DebugCommands.js";
import { registerDiagramCommands } from "../extension/commands/DiagramCommands.js";
import { registerRequirementCommands } from "../extension/commands/RequirementCommands.js";
import { CodeCommandController } from "../extension/controllers/CodeCommandController.js";
import { DebugCommandController } from "../extension/controllers/DebugCommandController.js";
import { EditorDouble } from "./support/EditorDouble.js";
import { createSdkDouble } from "./support/SdkDouble.js";
import { trustedTestCapabilities } from "./support/trusted-workspace.js";

/** A qué programa se refiere cada orden, según dónde esté el foco y qué botón se pulse. */

const FILES = { "C:/p/uno.clrs": "escribir 1\n", "C:/p/dos.clrs": "escribir 2\n", "C:/p/notas.md": "# Notas\n" };

function start(files = FILES) {
    const editor = new EditorDouble(files);
    const resolver = new VSCodeClrsDocumentResolver(editor.vscode, "clrs-es");

    return { editor, resolver, inUse: uri => resolver.getDocument(uri)?.uri.fsPath ?? null };
}

test("el programa en uso sigue siéndolo desde el inicio guiado, una ventana de CLRS o el panel Salida", () => {
    const { editor, inUse } = start();

    assert.equal(inUse(), null);
    editor.show("C:/p/uno.clrs");
    assert.equal(inUse(), "C:/p/uno.clrs");
    editor.focusView();
    assert.equal(inUse(), "C:/p/uno.clrs");
    // Ahí quedan las órdenes de npm al exportar, y es normal copiarlas.
    editor.focusOutput();
    assert.equal(inUse(), "C:/p/uno.clrs");
});

test("pasar a otro archivo o cerrar el programa lo hace olvidar", () => {
    const { editor, resolver, inUse } = start();

    editor.show("C:/p/uno.clrs");
    editor.show("C:/p/notas.md");
    assert.equal(inUse(), null);
    editor.focusView();
    assert.equal(inUse(), null);

    editor.show("C:/p/dos.clrs");
    editor.focusView();
    editor.close("C:/p/dos.clrs");
    assert.equal(inUse(), null);

    resolver.dispose();
    editor.show("C:/p/uno.clrs");
    editor.focusView();
    assert.equal(inUse(), null, "Ya no escucha al editor.");
});

test("un botón se refiere al programa de su editor, aunque el activo sea otro", () => {
    const { editor, inUse } = start();
    const { uri } = editor.show("C:/p/uno.clrs").document;

    editor.show("C:/p/dos.clrs");
    assert.equal(inUse(), "C:/p/dos.clrs");
    assert.equal(inUse(uri), "C:/p/uno.clrs");
    // Windows no distingue mayúsculas en una ruta; el botón puede traer otra forma de la misma.
    assert.equal(inUse({ ...uri, fsPath: "c:\\P\\Uno.clrs" }), "C:/p/uno.clrs");
    // Nunca se toma otro programa en su lugar.
    editor.close("C:/p/uno.clrs");
    assert.equal(inUse(uri), null);
});

test("un archivo con otra extensión se puede ejecutar, pero no lo que muestra el panel Salida", () => {
    const { editor, resolver } = start();
    const readable = uri => resolver.getTextEditor(uri)?.document.uri.fsPath ?? null;

    editor.show("C:/p/notas.md");
    assert.equal(readable(), "C:/p/notas.md");
    editor.focusOutput();
    assert.equal(readable(), null);
    editor.show("C:/p/uno.clrs");
    editor.focusOutput();
    assert.equal(readable(), "C:/p/uno.clrs");
});

// Un programa nuevo -----------------------------------------------------------------------------------------

/** Las órdenes de ejecutar y depurar, con sus anfitriones reales y sin terminal. */
function createCommands(editor, resolver) {
    const started = [], failures = [];
    const presenter = { info() {}, present: result => failures.push(...result.errors.map(({ message }) => message)) };
    const host = new VSCodeCodeHost(editor.vscode, { outputChannelName: "CLRS" }, {
        documentResolver: resolver
    });
    const debugHost = new VSCodeDebugHost(editor.vscode, resolver);

    host.withExportProgress = run => run();
    debugHost.getWorkspaceFolder = () => undefined;
    debugHost.startDebugging = async (_, { program }) => started.push([program]);

    const code = new CodeCommandController({
        capabilities: trustedTestCapabilities, host, presenter,
        ...createSdkDouble({ run: (_sdk, { filePath, version }) => started.push([filePath, version]) }),
        generateJavaScriptUseCase: { execute: async () => assert.fail("No hay dónde crear el proyecto.") }
    });
    const debug = new DebugCommandController({
        capabilities: trustedTestCapabilities, host: debugHost, presenter, debugTests: async () => {}, debugType: "clrs", debugName: "Depurar"
    });

    return { started, failures, run: () => code.runProgram(), debug: () => debug.startDebugging(), generate: () => code.generateJavaScript() };
}

for (const command of ["run", "debug"]) {
    test(`un programa nuevo se guarda, sigue abierto y es el que se ${command === "run" ? "ejecuta" : "depura"}`, async () => {
        const { editor, resolver, inUse } = start();
        const commands = createCommands(editor, resolver);

        editor.show("C:/p/dos.clrs");
        editor.showUntitled("Untitled-1", "escribir 3\n");
        // Desde el inicio guiado no hay un editor activo.
        editor.focusView();

        assert.equal((await commands[command]()).value.cancelled, true);
        assert.deepEqual([commands.started, inUse()], [[], "Untitled-1"], "Cancelar «Guardar como» no hace nada.");

        editor.saveAs = "C:/p/nuevo.clrs";
        assert.equal((await commands[command]()).ok, true);
        assert.equal(commands.started[0][0], "C:/p/nuevo.clrs");
        assert.equal(editor.disk["C:/p/nuevo.clrs"], "escribir 3\n");
        assert.deepEqual([inUse(), editor.vscode.window.activeTextEditor.document.uri.fsPath], ["C:/p/nuevo.clrs", "C:/p/nuevo.clrs"]);
        assert.deepEqual(commands.failures, []);
    });
}

test("sin un programa se pide abrirlo, y uno nuevo se guarda antes de exportarlo", async () => {
    const { editor, resolver } = start();
    const { run, debug, generate, failures } = createCommands(editor, resolver);

    await run();
    await debug();
    await generate();
    editor.showUntitled("Untitled-1", "escribir 3\n");
    await generate();
    assert.deepEqual(failures.map(message => /^(?:No hay un programa CLRS abierto|Abre un archivo CLRS|Guarda el programa)/u.exec(message)?.[0]), [
        "No hay un programa CLRS abierto", "Abre un archivo CLRS", "No hay un programa CLRS abierto", "Guarda el programa"
    ]);
});

test("los botones del editor pasan su documento a cada orden; la paleta, ninguno", () => {
    const uri = { scheme: "file", fsPath: "C:/p/uno.clrs", toString: () => "file:///C:/p/uno.clrs" };
    const handlers = new Map(), received = {};
    const vscodeApi = {
        commands: { registerCommand: (name, run) => { handlers.set(name, run); return { dispose() {} }; } },
        languages: { registerCodeLensProvider: () => ({ dispose() {} }) },
        debug: { registerDebugConfigurationProvider: () => ({ dispose() {} }), registerDebugAdapterDescriptorFactory: () => ({ dispose() {} }) }
    };
    const lifecycle = { add() {} };
    const sdk = { explainIfMissing: async () => {} };
    const note = name => (...values) => { received[name] = values.at(-1); };
    const provider = { refresh() {}, provideCodeLenses() {}, start() {} };

    registerCodeCommands({ vscodeApi, lifecycle, viewState: {}, config: {}, codeLensProvider: provider, costDecorator: provider, controller: {
        runProgram: note("CLRS.runCode"), generateJavaScript: note("CLRS.generateCode"), stopProgram() {}, toggleCost() {}
    } });
    registerDebugCommands({ vscodeApi, lifecycle, controller: { startDebugging: note("CLRS.debugCode") } });
    registerDiagramCommands({}, { vscodeApi, lifecycle, sdk, controller: { toggleDiagram: note("CLRS.toggleDiagram") } });
    registerRequirementCommands({ vscodeApi, lifecycle, controller: { open: note("CLRS.showRequirements") } });
    registerComplexityReportCommands({}, { vscodeApi, lifecycle, sdk, controller: { openReport: note("CLRS.showComplexityReport") } });

    const actions = ["CLRS.runCode", "CLRS.generateCode", "CLRS.debugCode", "CLRS.toggleDiagram", "CLRS.showRequirements"];
    const call = (name, argument) => { handlers.get(name)(argument); return received[name]; };

    assert.deepEqual(actions.map(name => call(name, uri)), actions.map(() => uri));
    assert.deepEqual(actions.map(name => call(name, undefined)), actions.map(() => null));
    // El informe también se abre sobre una función.
    assert.deepEqual(call("CLRS.showComplexityReport", uri), { functionId: null, uri });
    assert.deepEqual(call("CLRS.showComplexityReport", { functionId: "TF" }), { functionId: "TF", uri: null });
});
