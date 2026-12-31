import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";

import { VSCodeProgramRunner } from "../extension/adapters/VSCodeProgramRunner.js";
import { VSCodeSdkHost } from "../extension/adapters/VSCodeSdkHost.js";
import { SDK_FOLDER_SETTING } from "../extension/config/ExtensionConfiguration.js";
import { DebugConnection } from "../extension/sdk/DebugConnection.js";
import { InstalledSdk } from "../extension/sdk/InstalledSdk.js";
import { PREVIOUS_VERSION, SdkLocator, SdkProblem } from "../extension/sdk/SdkLocator.js";
import { SdkProgramRun } from "../extension/sdk/SdkProgramRun.js";
import { SdkTrace } from "../extension/sdk/SdkTrace.js";
import { MINIMUM_SDK_VERSION, checkVersion, compareVersions, readVersion } from "../extension/sdk/SdkVersion.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import { readTestSteps } from "../src/testing/TestSteps.js";
import { INSTALLED_SDK } from "./support/SdkDouble.js";
import { trustedTestCapabilities } from "./support/trusted-workspace.js";
import { describeExecutionStep } from "../frontend/src/execution/ExecutionTraceState.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { getDiagramNodes } from "../src/api/shared/visualization.js";
import { readDiagram } from "./support/DiagramReading.js";

const findNodeById = (model, id) => getDiagramNodes(model).find(node => node.id === id);

const COMMAND = process.platform === "win32" ? "clrs.exe" : "clrs";
const CURRENT = `clrs ${MINIMUM_SDK_VERSION} (bytecode 1)\n`;

/** Deja que ocurra lo que quedó pendiente. */
const settle = () => new Promise(resolve => { setImmediate(() => setImmediate(resolve)); });

// La versión -----------------------------------------------------------------------------------------------

test("las versiones se ordenan como dice Semantic Versioning", () => {
    const ordered = ["4.0.0-alpha", "4.0.0-beta.1", "4.0.0-beta.2", "4.0.0-beta.11", "4.0.0-beta.x", "4.0.0-beta.x.1", "4.0.0-rc.1", "4.0.0", "4.0.1", "4.2.0", "4.10.0", "5.0.0"];

    for (const [index, version] of ordered.entries()) {
        for (const [other, own] of ordered.entries()) {
            assert.equal(Math.sign(compareVersions(version, own)), Math.sign(index - other), `${version} y ${own}`);
        }
    }
});

test("sirven la versión mínima y las siguientes de su serie", () => {
    assert.deepEqual(["3.9.9", "4.0.0-alpha.9", "4.0.0-beta.1", "4.0.0", "4.7.2-rc.1", "5.0.0-beta.1"].map(version => checkVersion(version, "4.0.0-beta.1")),
        ["old", "old", "supported", "supported", "supported", "new"]);
    // Lo que contesta el SDK de verdad, y lo que podría contestar otro programa.
    assert.deepEqual([CURRENT, "clrs 4.1.0 (bytecode 12)\r\n", "clrs 4.1.0", "clrs cuatro (bytecode 1)", "Python 3.14.0", ""].map(readVersion),
        [MINIMUM_SDK_VERSION, "4.1.0", null, null, null, null]);
});

// Dónde está -----------------------------------------------------------------------------------------------

/** Un equipo de mentira: sus carpetas, y lo que contesta cada `clrs`. */
function createComputer(t) {
    const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "clrs-sdk-")));
    const answers = new Map(), asked = [];
    let installations = 0;
    const settings = { folder: "" };
    const environment = { LOCALAPPDATA: path.join(root, "local"), PATH: "" };

    t.after(() => rmSync(root, { recursive: true, force: true }));

    const locate = system => new SdkLocator({
        readFolder: () => settings.folder, environment, home: path.join(root, "home"), ...system,
        async ask(command) {
            asked.push(command);
            if (answers.get(command) instanceof Error) { throw answers.get(command); }

            return answers.get(command);
        }
    });

    return {
        root, asked, settings, environment, locate,
        /** Donde lo dejan los instaladores en este sistema. */
        home: process.platform === "win32" ? path.join(root, "local", "Programs", "CLRS SDK") : path.join(root, "home", ".local", "share", "clrs-sdk"),
        install(folder, answer = CURRENT) {
            const command = path.join(folder, COMMAND);

            mkdirSync(folder, { recursive: true });
            writeFileSync(command, String(answer));
            chmodSync(command, 0o755);
            // Cada instalación es posterior a la anterior, aunque aquí se hagan en el mismo instante.
            utimesSync(command, 0, installations += 1);
            answers.set(command, answer);

            return command;
        },
        // Las pruebas no dependen del procesador del equipo.
        locator: locate({ architecture: "x64" })
    };
}

const failsWith = (code, pattern) => error => {
    assert.equal(error.code, code);
    assert.match(error.publicMessage, pattern);

    return true;
};

test("se busca donde lo deja el instalador y después en el PATH", async t => {
    const { root, home, environment, locator, install } = createComputer(t);
    const other = path.join(root, "otro sitio");

    await assert.rejects(locator.find(), failsWith(SdkProblem.NOT_FOUND, /hace falta instalar CLRS SDK\. Desde la versión 4/u));

    // Una carpeta relativa no cuenta, y otro programa que se llame igual, tampoco.
    install(path.join(root, "ajeno"), "clrs: otra cosa");
    environment.PATH = ["bin", path.join(root, "ajeno"), other].join(path.delimiter);
    await assert.rejects(locator.find(), failsWith(SdkProblem.NOT_FOUND, /hace falta/u));

    // Al instalarlo se reconoce sin crear otro localizador.
    const inPath = install(other);

    assert.deepEqual(await locator.find(), { command: inPath, folder: other, version: MINIMUM_SDK_VERSION });

    const installed = install(path.join(home, "bin"));

    assert.equal((await locator.find()).command, installed);
});

test("donde no hay un SDK se dice, y con qué versión se puede seguir", async t => {
    const { root, settings, locate, install } = createComputer(t);
    const system = async (platform, architecture) => {
        try {
            await locate({ platform, architecture }).find();
        } catch ({ code, publicMessage }) {
            return [code, /no funciona en ([^,]+),/u.exec(publicMessage)?.[1] ?? null];
        }
    };

    assert.deepEqual([await system("darwin", "arm64"), await system("darwin", "x64"), await system("linux", "arm64"), await system("freebsd", "x64")], [
        [SdkProblem.UNSUPPORTED, "macOS"], [SdkProblem.UNSUPPORTED, "macOS"],
        [SdkProblem.UNSUPPORTED, "Linux para arm64"], [SdkProblem.UNSUPPORTED, "este sistema"]
    ]);
    // Windows para ARM abre los programas de x64.
    assert.deepEqual([await system("linux", "x64"), await system("win32", "arm64")], [[SdkProblem.NOT_FOUND, null], [SdkProblem.NOT_FOUND, null]]);
    await assert.rejects(locate({ platform: "darwin" }).find(), failsWith(SdkProblem.UNSUPPORTED, new RegExp(`La versión ${PREVIOUS_VERSION} sí funciona aquí`, "u")));

    // Quien lo compiló por su cuenta puede usarlo.
    settings.folder = path.join(root, "propio");
    install(settings.folder);
    assert.equal((await locate({ architecture: "arm64" }).find()).version, MINIMUM_SDK_VERSION);
});

/** El SDK de un equipo de mentira, y lo que se ve en VS Code. `chosen` es la carpeta que se elige al preguntar. */
function createInstalled(t, { chosen = null } = {}) {
    const computer = createComputer(t);
    const seen = { explained: [], inTerminals: [], shown: [], welcomed: [], downloads: 0 };
    const sdk = new InstalledSdk(computer.locator, /** @type {any} */ ({
        explain: ({ code }) => seen.explained.push(code), addToTerminals: ({ version }) => seen.inTerminals.push(version),
        show: (found, error) => seen.shown.push(found?.version ?? error.code), welcome: ({ version }) => seen.welcomed.push(version),
        openDownload: async () => { seen.downloads += 1; }, askForFolder: async () => typeof chosen === "function" ? chosen(computer) : chosen,
        saveFolder: async folder => { computer.settings.folder = folder; }
    }));

    t.after(() => sdk.dispose());

    return { ...computer, sdk, seen, folder: path.join(computer.home, "bin") };
}

test("quien encuentra un SDK distinto se lo cuenta a los demás, también si es el mismo y se actualizó", async t => {
    const { sdk, install, folder, seen: { explained, inTerminals, shown } } = createInstalled(t);
    const told = [];
    const listener = sdk.onDidChange(({ version }) => told.push(version));

    await assert.rejects(sdk.find());
    // Lo que se abre aunque falte también lo dice.
    await sdk.explainIfMissing();
    install(folder);
    await sdk.explainIfMissing();
    assert.deepEqual(explained, [SdkProblem.NOT_FOUND]);
    assert.equal(await sdk.find(), await sdk.find());
    install(folder, "clrs 4.0.0 (bytecode 1)");
    await sdk.find();
    assert.deepEqual([told, inTerminals], [[MINIMUM_SDK_VERSION, "4.0.0"], [MINIMUM_SDK_VERSION, "4.0.0"]]);
    listener.dispose();
    install(folder, "clrs 4.1.0 (bytecode 1)");
    await sdk.find();
    assert.equal(told.length, 2);
    // Se enseña cada cambio, y sólo los cambios.
    assert.deepEqual(shown, [SdkProblem.NOT_FOUND, MINIMUM_SDK_VERSION, "4.0.0", "4.1.0"]);
});

test("después de decir que falta se mira cada poco, y se avisa una vez cuando está", async t => {
    t.mock.timers.enable({ apis: ["setInterval", "Date"] });

    const pass = async ms => { t.mock.timers.tick(ms); await settle(); await settle(); };
    const { sdk, install, folder, asked, seen } = createInstalled(t);

    // Buscarlo no es esperarlo: quien no lo ha pedido no recibe avisos.
    await assert.rejects(sdk.find());
    install(folder);
    await pass(10_000);
    assert.deepEqual([asked.length, seen.welcomed], [0, []]);

    rmSync(folder, { recursive: true });
    await sdk.explainIfMissing();
    await pass(6000);
    assert.deepEqual([seen.explained, seen.welcomed], [[SdkProblem.NOT_FOUND], []]);
    install(folder);
    await pass(3000);
    assert.deepEqual([seen.explained.length, seen.welcomed], [1, [MINIMUM_SDK_VERSION]]);
    await pass(60_000);
    await sdk.find();
    assert.equal(seen.welcomed.length, 1);

    // Volver a descargarlo, para actualizarlo, no es que falte.
    await sdk.download();
    await pass(3000);
    assert.deepEqual([seen.downloads, seen.welcomed.length], [1, 1]);

    // Tampoco se mira para siempre: después basta con volver a la ventana.
    rmSync(folder, { recursive: true });
    await assert.rejects(sdk.find());
    await sdk.download();
    await pass(21 * 60_000);
    install(folder, "clrs 4.0.0 (bytecode 1)");
    await pass(3000);
    assert.equal(seen.welcomed.length, 1);
    await sdk.find();
    assert.deepEqual(seen.welcomed, [MINIMUM_SDK_VERSION, "4.0.0"]);
});

test("un programa que no se puede abrir no se intenta abrir cada poco", async t => {
    t.mock.timers.enable({ apis: ["setInterval", "Date"] });

    const { sdk, install, folder, asked, seen } = createInstalled(t);

    install(folder, new Error("Falta una biblioteca."));
    await sdk.explainIfMissing();
    t.mock.timers.tick(30_000);
    await settle();
    assert.deepEqual([seen.explained, asked.length], [[SdkProblem.BROKEN], 1]);
});

test("la carpeta que se elige sólo se guarda si ahí está el SDK", async t => {
    const other = ({ root }) => path.join(root, "mi sdk");
    const { sdk, root, install, settings, seen } = createInstalled(t, { chosen: other });

    await sdk.chooseFolder();
    assert.deepEqual([settings.folder, seen.explained], ["", [SdkProblem.WRONG_FOLDER]]);

    install(path.join(other({ root }), "bin"));
    await sdk.chooseFolder();
    assert.deepEqual([settings.folder, seen.welcomed], [other({ root }), [MINIMUM_SDK_VERSION]]);
    // Si ya se usaba ése, también se confirma.
    await sdk.chooseFolder();
    assert.equal(seen.welcomed.length, 2);

    const cancelled = createInstalled(t);

    await cancelled.sdk.chooseFolder();
    assert.deepEqual([cancelled.settings.folder, cancelled.seen.explained, cancelled.seen.shown], ["", [], []]);
});

test("la carpeta que indica la persona manda, y vale la del SDK, la de sus programas o el propio clrs", async t => {
    const { root, home, settings, locator, install } = createComputer(t);
    const chosen = path.join(root, "mi sdk");

    install(path.join(home, "bin"));
    settings.folder = chosen;
    // No se usa otro sin decirlo.
    await assert.rejects(locator.find(), failsWith(SdkProblem.WRONG_FOLDER, /mi sdk/u));

    const command = install(path.join(chosen, "bin"));

    for (const folder of [chosen, path.join(chosen, "bin"), command]) {
        settings.folder = folder;
        assert.equal((await locator.find()).command, command);
    }

    settings.folder = "mi sdk";
    await assert.rejects(locator.find(), failsWith(SdkProblem.WRONG_FOLDER, /no está CLRS SDK: mi sdk/u));
});

test("sólo se pregunta la versión cuando el programa cambia, y se explica por qué uno no sirve", async t => {
    const { home, asked, locator, install } = createComputer(t);
    const folder = path.join(home, "bin");

    install(folder);
    await locator.find();
    await locator.find();
    assert.equal(asked.length, 1);

    install(folder, "clrs 3.9.10 (bytecode 1)");
    await assert.rejects(locator.find(), failsWith(SdkProblem.OLD, /necesita CLRS SDK 4\.0\.0-beta\.1 o posterior, y el instalado es el 3\.9\.10\. Para actualizarlo, descarga el nuevo e instálalo encima/u));
    install(folder, "clrs 5.0.0 (bytecode 20)");
    await assert.rejects(locator.find(), failsWith(SdkProblem.NEW, /no conoce CLRS SDK 5\.0\.0\. Actualiza la extensión/u));
    install(folder, "otro programa cualquiera");
    await assert.rejects(locator.find(), failsWith(SdkProblem.BROKEN, /no es el de CLRS SDK/u));
    install(folder, new Error("Necesita Ubuntu 22.04."));
    await assert.rejects(locator.find(), failsWith(SdkProblem.BROKEN, /no se pudo abrir: Necesita Ubuntu 22\.04\./u));
    // Un fallo no se recuerda: la siguiente vez se vuelve a intentar.
    const count = asked.length;

    await assert.rejects(locator.find());
    assert.equal(asked.length, count + 1);
});

// Lo que se dice en VS Code --------------------------------------------------------------------------------

/** `answer` es el botón que se pulsa, y `fail`, la orden que no se puede cumplir. */
function createSdkHost({ answer, folder = "", remoteName, chosen, fail } = {}) {
    const shown = [], done = [];
    const variables = new Map();
    const status = { isDisposed: false, dispose() { status.isDisposed = true; } };
    const terminalEnvironment = {
        get: name => variables.get(name),
        prepend(name, value, options) { variables.set(name, { value, options }); done.push(name); }
    };
    const show = async (message, ...buttons) => {
        shown.push([message, buttons]);

        return typeof answer === "function" ? answer(buttons) : answer;
    };
    const host = new VSCodeSdkHost({
        workspace: { getConfiguration: () => ({
            get: name => name === SDK_FOLDER_SETTING ? folder : undefined,
            async update(...change) { done.push(["ajuste", ...change]); }
        }) },
        window: { showErrorMessage: show, showInformationMessage: show, async showOpenDialog() { return chosen; } },
        languages: { createLanguageStatusItem(id, selector) { return Object.assign(status, { id, selector }); } },
        LanguageStatusSeverity: { Information: 0, Error: 2 },
        env: { remoteName, async openExternal(uri) { done.push(["abre", uri]); } },
        Uri: { parse: text => text },
        commands: { async executeCommand(...args) {
            done.push(args);
            if (args[0] === fail) { throw new Error("sin conexión"); }
        } }
    }, { languageId: "clrs-es", downloadUrl: "https://ejemplo.test/descargar", terminalEnvironment, logger: { error() {} } });

    return { host, shown, done, status, terminalEnvironment };
}

test("cada problema ofrece su arreglo, y pulsarlo lo hace", async () => {
    const attend = async (code, answer, options) => {
        const { host, shown, done } = createSdkHost({ answer, ...options });

        host.explain({ code, publicMessage: "Falta." });
        await settle();

        return { shown, done };
    };
    const offered = async code => (await attend(code)).shown[0][1];
    const first = async (code, options) => attend(code, buttons => buttons[0], options);
    const extension = "j-hernandez-dev.clrs-kit-esp";

    assert.deepEqual(await attend(SdkProblem.NOT_FOUND), { shown: [["Falta.", ["Descargar CLRS SDK", "Indicar su carpeta"]]], done: [] });
    assert.deepEqual(await offered(SdkProblem.WRONG_FOLDER), ["Indicar otra carpeta", "Abrir el ajuste", "Descargar CLRS SDK"]);
    // Uno más nuevo no se arregla descargando otro.
    assert.deepEqual(await offered(SdkProblem.NEW), ["Actualizar CLRS Kit", "Indicar otra carpeta"]);
    assert.deepEqual(await offered(SdkProblem.UNSUPPORTED), [`Volver a la ${PREVIOUS_VERSION}`]);
    for (const [code, order] of [
        [SdkProblem.NOT_FOUND, ["CLRS.downloadSdk"]], [SdkProblem.OLD, ["CLRS.downloadSdk"]], [SdkProblem.BROKEN, ["CLRS.downloadSdk"]],
        [SdkProblem.WRONG_FOLDER, ["CLRS.chooseSdkFolder"]], [SdkProblem.NEW, ["extension.open", extension]],
        [SdkProblem.UNSUPPORTED, ["CLRS.installPreviousVersion"]]
    ]) {
        assert.deepEqual((await first(code)).done, [order], code);
    }
    assert.deepEqual((await attend(SdkProblem.WRONG_FOLDER, "Abrir el ajuste")).done, [["workbench.action.openSettings", "clrs.sdk.carpeta"]]);

    // Conectado a otro equipo, instalarlo en éste no sirve de nada.
    assert.match((await attend(SdkProblem.NOT_FOUND, undefined, { remoteName: "wsl" })).shown[0][0], /^Falta\. Instálalo en el equipo remoto/u);
    assert.equal((await attend(SdkProblem.OLD, undefined, { remoteName: "wsl" })).shown[0][0], "Falta.");
    assert.deepEqual((await first(SdkProblem.UNSUPPORTED, { fail: "CLRS.installPreviousVersion" })).shown[1], [`No se pudo completar «Volver a la ${PREVIOUS_VERSION}».`, []]);
});

test("la descarga es una página, la carpeta se elige y se guarda en el equipo, y se puede volver a la versión anterior", async () => {
    const { host, done } = createSdkHost({ chosen: [{ fsPath: "C:/mi sdk" }], answer: "Volver a cargar la ventana" });

    await host.openDownload();
    assert.equal(await host.askForFolder(), "C:/mi sdk");
    assert.equal(await createSdkHost().host.askForFolder(), null);
    await host.saveFolder("C:/mi sdk");
    await host.installPreviousVersion();
    assert.deepEqual(done, [
        ["abre", "https://ejemplo.test/descargar"], ["ajuste", "clrs.sdk.carpeta", "C:/mi sdk", true],
        ["workbench.extensions.installExtension", `j-hernandez-dev.clrs-kit-esp@${PREVIOUS_VERSION}`], ["workbench.action.reloadWindow"]
    ]);
});

test("la barra de estado y la guía saben si hay un SDK", () => {
    const { host, done, status } = createSdkHost();

    host.show(null, { code: SdkProblem.NOT_FOUND });
    assert.deepEqual([status.selector, status.text, status.severity, status.command.command], [{ language: "clrs-es" }, "Falta instalar CLRS SDK", 2, "CLRS.downloadSdk"]);
    host.show(INSTALLED_SDK);
    assert.deepEqual([status.text, status.severity, status.command], [`CLRS SDK ${INSTALLED_SDK.version}`, 0, undefined]);
    assert.deepEqual(done, [["setContext", "clrs.sdkReady", false], ["setContext", "clrs.sdkReady", true]]);
    host.dispose();
    assert.equal(status.isDisposed, true);
});

test("las terminales de VS Code encuentran clrs, y no se cambia dos veces lo mismo", () => {
    const { host, done, terminalEnvironment } = createSdkHost({ folder: "  C:/mi sdk " });

    host.addToTerminals(INSTALLED_SDK);
    host.addToTerminals(INSTALLED_SDK);
    assert.deepEqual(done, ["PATH"]);
    assert.equal(terminalEnvironment.get("PATH").value, INSTALLED_SDK.folder + path.delimiter);
    assert.equal(terminalEnvironment.persistent, false);
    assert.equal(host.readFolder(), "C:/mi sdk");
});

// La conversación ------------------------------------------------------------------------------------------

test("los mensajes se entienden aunque lleguen partidos o juntos, y las respuestas van a quien preguntó", async () => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, kill() {} });
    const sent = [], events = [], closings = [];
    const connection = new DebugConnection("clrs", {
        folder: "/p", open: (...args) => { sent.push(args.slice(0, 2)); return child; },
        onEvent: (name, body) => events.push([name, body]),
        onRequest: command => { if (command !== "runInTerminal") { throw new Error("No sé."); } },
        onClose: reason => closings.push(reason)
    });
    const receive = (...messages) => Buffer.concat(messages.map(message => {
        const content = Buffer.from(JSON.stringify(message));

        return Buffer.concat([Buffer.from(`Content-Length: ${content.length}\r\n\r\n`), content]);
    }));
    let written = "";

    child.stdin.setEncoding("utf8").on("data", text => { written += text; });
    const [first, second, third] = ["initialize", "launch", "terminate"].map(command => connection.request(command));
    const bytes = receive(
        { type: "event", event: "output", body: { output: "¡Añade «ñ» y 🎲!" } },
        { type: "response", request_seq: 2, success: false, message: "No se puede." },
        { type: "response", request_seq: 1, success: true, body: { ok: true } },
        { type: "request", seq: 7, command: "runInTerminal", arguments: {} },
        { type: "request", seq: 8, command: "startDebugging", arguments: {} },
        { type: "event", event: "terminated" }
    );

    // Byte a byte: también se parten la cabecera y las letras acentuadas.
    for (const byte of bytes.subarray(0, 200)) { child.stdout.write(Buffer.from([byte])); }
    child.stdout.write(bytes.subarray(200));

    assert.deepEqual(await first, { ok: true });
    await assert.rejects(second, { publicMessage: "No se puede." });
    await settle();
    assert.deepEqual(events, [["output", { output: "¡Añade «ñ» y 🎲!" }], ["terminated", {}]]);
    assert.deepEqual(sent, [["clrs", ["dap"]]]);
    assert.match(written, /"request_seq":7,"command":"runInTerminal","success":true/u);
    assert.match(written, /"request_seq":8,"command":"startDebugging","success":false,"message":"No sé\."/u);

    child.stderr.write("Falta una biblioteca.\n");
    await settle();
    child.emit("close");
    child.emit("close");
    await assert.rejects(third, { publicMessage: "CLRS SDK terminó antes de tiempo. Falta una biblioteca." });
    await assert.rejects(connection.request("threads"), /terminó antes de tiempo/u);
    assert.deepEqual(closings, ["Falta una biblioteca."]);
});

test("un clrs que no se puede abrir lo dice", async () => {
    const closing = Promise.withResolvers();

    new DebugConnection(path.resolve("no-existe", COMMAND), { folder: process.cwd(), onEvent() {}, onRequest() {}, onClose: closing.resolve });
    assert.match(await closing.promise, /ENOENT/u);
});

// Los pasos ------------------------------------------------------------------------------------------------

test("los pasos del SDK llegan al diagrama como los de siempre", () => {
    const service = new ExecutionTraceService();
    const main = path.resolve("/p/a.clrs"), library = path.resolve("/p/lib/util.clrs");
    const traceId = service.start({ sourcePath: main, documentVersion: 3 });
    const trace = new SdkTrace(event => service.accept(traceId, event));

    trace.start({ files: [main, library] });
    trace.addSteps({ places: [[0, 2, 1, 2, 8], [1, 1, 1, 3, 21]], steps: [0, [1, "enter", 0, "Doble", 1, null]], isTruncated: false });
    // Los lugares siguen contando desde el envío anterior.
    trace.addSteps({ places: [[1, 2, 5, 2, 20]], steps: [2, [1, "return", 0, "Doble", 1, null], 0], isTruncated: true });

    const { steps, truncated } = service.getSnapshot();

    assert.equal(truncated, true);
    assert.deepEqual(steps.map(({ location: { startLine }, sourceName = null, flow }) => [startLine, sourceName, flow?.kind ?? null, flow?.functionName ?? null]), [
        [2, null, null, null], [1, "lib/util.clrs", "enter", "Doble"], [2, "lib/util.clrs", null, null], [1, "lib/util.clrs", "return", "Doble"], [2, null, null, null]
    ]);
    assert.deepEqual(steps[1].flow, { kind: "enter", contextId: 1, frameId: 1, functionName: "Doble" });
});

test("cada respuesta a un evento sigue su propio camino en el diagrama, y se ve cuál espera a la persona", () => {
    const model = readDiagram([
        "incluir \"clrs.lib.gui\"", "CAMBIO(id, texto)", "    copia = texto", "    ruta = AbrirArchivo(\"f\", NULO)", "    escribir copia, ruta",
        "", "Principal()", "    Ventana(\"v\", \"V\")", "    Mostrar(\"v\")"
    ].join("\n"));
    const service = new ExecutionTraceService();
    const traceId = service.start({ sourcePath: path.resolve("/p/a.clrs"), documentVersion: 1 });
    const trace = new SdkTrace(event => service.accept(traceId, event));
    const at = (line, column = 5) => [0, line, column, line, 40];
    const add = (places, ...steps) => {
        trace.addSteps({ places, steps, isTruncated: false });

        const playback = createDiagramPlaybackTrace(model, service.getSnapshot());
        const waiting = findNodeById(model, playback.presentationState?.nodeId)?.label ?? null;

        return [describeExecutionStep(service.getSnapshot().steps.at(-1)), waiting, playback.steps];
    };
    const idle = "Esperando eventos: la ventana permanece abierta";
    const dialog = ["Esperando un cuadro de diálogo: AbrirArchivo", "ruta = AbrirArchivo(\"f\", NULO)"];

    trace.start({ files: [path.resolve("/p/a.clrs")] });
    assert.deepEqual(add([at(7, 1), at(8), at(9)],
        [0, "enter", 0, "Principal", 1, null], 1, 2, [0, "return", 0, "Principal", 1, null], [null, "idle", 0]).slice(0, 2), [idle, null]);
    assert.deepEqual(add([at(2, 1), at(3), at(4)],
        [3, "enter", 1, "CAMBIO", 2, null], 4, 5, [5, "wait", 1, "AbrirArchivo"]).slice(0, 2), dialog);
    // La segunda termina antes: se vuelve a esperar a la primera, que sigue donde estaba.
    assert.deepEqual(add([at(5)],
        [3, "enter", 2, "CAMBIO", 3, null], 4, 5, [5, "wait", 2, "AbrirArchivo"], 6, [6, "return", 2, "CAMBIO", 3, null],
        [5, "wait", 1, "AbrirArchivo"]).slice(0, 2), dialog);

    const [text, waiting, steps] = add([], [6, "statement", 1], [6, "return", 1, "CAMBIO", 2, null], [null, "idle", 0]);

    assert.deepEqual([text, waiting], [idle, null]);
    assert.deepEqual(steps.slice(5).map(step => [findDiagramExecutionNode(model, step).label, step.presentation.frameId]), [
        ["CAMBIO(id, texto)", 2], ["copia = texto", 2], ["ruta = AbrirArchivo(\"f\", NULO)", 2],
        ["CAMBIO(id, texto)", 3], ["copia = texto", 3], ["ruta = AbrirArchivo(\"f\", NULO)", 3], ["Salida copia, ruta", 3], ["Fin", 3],
        ["Salida copia, ruta", 2], ["Fin", 2]
    ]);
});

test("el resultado de cada prueba llega con sus pasos", () => {
    const results = [];
    const trace = new SdkTrace(event => { if (event.type === "test") { results.push(event.result); } });

    trace.start({ files: [path.resolve("/p/a.prueba.clrs"), path.resolve("/p/doble.clrs")] });
    trace.addTest({
        name: "ProbarDoble", title: "Doble", case: { index: 1, name: "tres" }, status: "failed", message: "No.",
        steps: { places: [[0, 9, 1, 11, 36], [1, 2, 5, 2, 20]], steps: [[0, "enter", 0, "ProbarDoble", 1, null], [1, "enter", 0, "Doble", 2, 1], 1, [1, "enter", 0, "Doble", 3, 2]], isTruncated: false }
    });
    trace.addTest({ name: "ProbarUno", title: "Uno", case: null, status: "passed", message: null, steps: null });

    const [first, second] = results;

    assert.deepEqual({ ...first, steps: null },
        { name: "ProbarDoble", title: "Doble", caseIndex: 1, caseName: "tres", status: "failed", message: "No.", steps: null });
    assert.deepEqual(first.steps.flows.map(({ functionName }) => functionName), ["ProbarDoble", "Doble"]);
    assert.deepEqual(readTestSteps(first.steps).map(({ location: { startLine }, sourceName = null, flow }) => [startLine, sourceName, flow?.frameId ?? null, flow?.parentFrameId ?? null]),
        [[9, null, 1, null], [2, "doble.clrs", 2, 1], [2, "doble.clrs", null, null], [2, "doble.clrs", 3, 2]]);
    assert.deepEqual([second.caseIndex, second.caseName, second.steps], [null, null, null]);
});

// Ejecutar -------------------------------------------------------------------------------------------------

/** VS Code con un SDK que contesta lo que se le diga. */
function createRunner({ folder = null } = {}) {
    const terminals = [], servers = [], problems = [], later = [], orders = [];
    const service = new ExecutionTraceService();
    let onClose;
    const vscode = {
        Uri: { file: fsPath => ({ fsPath }) },
        commands: { async executeCommand(...order) { orders.push(order); } },
        workspace: { getWorkspaceFolder: () => folder == null ? undefined : { uri: { fsPath: folder } } },
        window: {
            onDidCloseTerminal(listener) { onClose = listener; return { dispose() {} }; },
            createTerminal(options) {
                const terminal = {
                    options, text: "", isClosed: false, show() {}, sendText(text) { terminal.text += text; },
                    dispose() { terminal.isClosed = true; onClose(terminal); }
                };

                terminals.push(terminal);
                return terminal;
            }
        }
    };
    const connect = (command, { onEvent, onRequest, onClose: onEnd }) => {
        const server = {
            command, requests: [], isDisposed: false, launching: Promise.withResolvers(), tell: onEvent, end: onEnd,
            askTerminal: (order = ["clrs", "dap", "--conectar", "50000:abc"]) => onRequest("runInTerminal", { args: order })
        };

        servers.push(server);
        return {
            request(name, args) {
                server.requests.push([name, args]);
                return name === "launch" ? server.launching.promise : Promise.resolve({});
            },
            dispose() { server.isDisposed = true; }
        };
    };
    const runner = new VSCodeProgramRunner(vscode, {
        capabilities: trustedTestCapabilities, terminalName: "CLRS", traceService: service, onProblem: message => problems.push(message),
        createRun: options => new SdkProgramRun({ ...options, connect }), setTimeout: run => later.push(run)
    });
    const document = { filePath: path.resolve("/p/a.clrs"), version: 8 };

    return {
        runner, terminals, servers, problems, later, orders, service, document, close: terminal => onClose(terminal),
        /** Ejecuta un programa hasta que está en la terminal. */
        async begin(own = document) {
            const running = runner.run(INSTALLED_SDK, own);
            const server = servers.at(-1);

            await settle();
            server.askTerminal();
            await running;
            server.launching.resolve({});
            await settle();

            return server;
        }
    };
}

test("un programa se ejecuta en una terminal normal, que sigue abierta al terminar", async () => {
    const { begin, terminals, orders, service, document, problems } = createRunner();
    const server = await begin();
    const [terminal] = terminals;

    // Marca su paso en el inicio guiado.
    assert.deepEqual(orders, [["setContext", "clrs.hasRunProgram", true]]);

    assert.equal(server.command, INSTALLED_SDK.command);
    assert.deepEqual(server.requests.map(([name]) => name), ["initialize", "launch", "configurationDone"]);
    // Sin una carpeta abierta, los archivos que use parten de la suya.
    assert.deepEqual(server.requests[1][1], {
        program: document.filePath, cwd: path.dirname(document.filePath), noDebug: true, stopOnEntry: false, reports: ["results", "steps"]
    });
    assert.deepEqual([terminal.options.name, terminal.options.cwd, terminal.text], ["CLRS", path.dirname(document.filePath), "clrs dap --conectar 50000:abc"]);

    server.tell("clrs/started", { files: [document.filePath] });
    server.tell("clrs/steps", { places: [[0, 1, 1, 1, 9]], steps: [0], isTruncated: false });
    assert.deepEqual([service.getSnapshot().status, service.getSnapshot().steps.length, service.getSnapshot().documentVersion], ["running", 1, 8]);
    server.tell("clrs/finished", { status: "correct" });
    server.tell("terminated", {});
    await settle();
    assert.equal(service.getSnapshot().status, "correct");
    assert.deepEqual([terminal.isClosed, server.isDisposed, problems], [false, true, []]);
    // Que el servidor se cierre después es lo normal.
    server.end("");
    assert.deepEqual(problems, []);

    // La siguiente ejecución sustituye esa terminal.
    await begin();
    assert.deepEqual(terminals.map(({ isClosed }) => isClosed), [true, false]);
});

test("los archivos de un programa parten de la carpeta abierta", async () => {
    const folder = path.resolve("/proyecto");
    const { begin, terminals } = createRunner({ folder });
    const server = await begin();

    assert.deepEqual([server.requests[1][1].cwd, terminals[0].options.cwd], [folder, folder]);
});

test("detener un programa cancela su traza y cierra su terminal cuando ha tenido tiempo de terminar", async () => {
    const { runner, begin, terminals, later, service, document } = createRunner();

    assert.equal(runner.stop(), false);

    const server = await begin();

    assert.equal(runner.stop(path.resolve("/p/otro.clrs")), false);
    assert.equal(runner.stop(document.filePath), true);
    assert.equal(runner.stop(), false);
    assert.equal(server.requests.at(-1)[0], "terminate");
    assert.deepEqual([service.getSnapshot().status, terminals[0].isClosed], ["cancelled", false]);
    // Lo último que diga ya no cambia nada.
    server.tell("clrs/finished", { status: "error" });
    server.tell("terminated", {});
    await settle();
    assert.equal(service.getSnapshot().status, "cancelled");
    later.forEach(run => run());
    assert.deepEqual([terminals[0].isClosed, server.isDisposed], [true, true]);
});

test("cerrar la terminal termina el programa, aunque no hubiera empezado", async () => {
    const { begin, terminals, close, service, problems } = createRunner();
    const server = await begin();

    close(terminals[0]);
    assert.equal(server.requests.at(-1)[0], "terminate");
    server.tell("terminated", {});
    await settle();
    assert.deepEqual([service.getSnapshot().status, problems], ["cancelled", []]);
});

test("ejecutar otra vez antes de que se abra la terminal deja sólo el último programa", async () => {
    const { runner, servers, terminals, service, document, problems } = createRunner();
    const first = runner.run(INSTALLED_SDK, document);
    const second = runner.run(INSTALLED_SDK, { ...document, version: 9 });

    await settle();
    assert.throws(() => servers[0].askTerminal(), /ya no se va a ejecutar/u);
    servers[0].tell("terminated", {});
    servers[1].askTerminal();
    await Promise.all([first, second]);
    assert.equal(terminals.length, 1);
    assert.deepEqual([service.getSnapshot().documentVersion, service.getSnapshot().status, problems], [9, "running", []]);
});

test("si no se puede ejecutar se dice por qué, una sola vez", async () => {
    const { runner, begin, servers, orders, service, document, problems } = createRunner();
    const running = runner.run(INSTALLED_SDK, document);

    // Lo que contesta `clrs dap` si no se abre la terminal: el motivo y, enseguida, que terminó.
    servers[0].launching.reject(Object.assign(new Error("interno"), { publicMessage: "No se pudo abrir la terminal." }));
    servers[0].tell("terminated", {});
    await assert.rejects(running, { publicMessage: "No se pudo abrir la terminal." });
    assert.deepEqual([service.getSnapshot().status, problems, orders], ["error", [], []]);

    // Una vez en la terminal, ya nadie espera: se avisa aparte.
    const server = await begin();

    server.end("Se cerró.");
    assert.deepEqual([service.getSnapshot().status, problems], ["error", ["CLRS SDK terminó antes de tiempo. Se cerró."]]);
});

test("en la terminal sólo se escribe lo que no necesita comillas", async () => {
    const { runner, servers, terminals, document } = createRunner();
    const running = runner.run(INSTALLED_SDK, document);

    assert.throws(() => servers[0].askTerminal(["clrs", "dap", "; borrar todo"]), /no se puede escribir/u);
    assert.equal(terminals.length, 0);
    servers[0].end("");
    await assert.rejects(running);
});
