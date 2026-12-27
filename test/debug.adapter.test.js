import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { ExecutionControlFileSession } from "../extension/adapters/ExecutionControlFileSession.js";
import { CLRSDebugAdapter } from "../extension/debug/CLRSDebugAdapter.js";
import { CLRSDebugConfigurationProvider } from "../extension/debug/CLRSDebugConfigurationProvider.js";
import { CLRSDebugSources } from "../extension/debug/CLRSDebugSources.js";
import { linkProgram } from "../src/language/linking/ProgramLinker.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";

/** Lo que pide VS Code y lo que recibe el programa, sin abrir ninguno. */

const PROGRAM = path.resolve("/p/main.clrs");
const LOCATION = { startLine: 1, startColumn: 1, endLine: 1, endColumn: 5 };

function open(source, { launch = {}, breakpoints = [], files = {} } = {}) {
    const traces = new ExecutionTraceService({ parallel: true });
    const resolver = new MemorySourceResolver({ [PROGRAM]: source, ...files });
    const messages = [];
    const orders = [];
    let configuration = null;
    let traceId = null;
    const control = Object.fromEntries(["pause", "continue", "stepIn", "stepOver", "stepOut", "terminate"]
        .map(name => [name, () => orders.push(name)]));
    const adapter = new CLRSDebugAdapter({
        messageEmitter: { event: () => {}, fire: message => messages.push(message) },
        executionTraceService: traces,
        launchProgram: (received, owner) => {
            configuration = received;
            ({ traceId } = traces.start({ sourcePath: received.program, debug: true }, { owner }));
            return { controlSession: { ...control, setBreakpoints: list => orders.push(list.map(({ line }) => line)) } };
        },
        createDebugSources: program => new CLRSDebugSources(program, { resolver, link: linkProgram }),
        logger: { error: (...details) => assert.fail(details.join(" ")) }
    });
    let seq = 0;
    const request = (command, args) => {
        adapter.handleMessage({ type: "request", seq: seq += 1, command, arguments: args });

        return messages.find(message => message.type === "response" && message.request_seq === seq);
    };
    const setBreakpoints = (list, file = PROGRAM) =>
        request("setBreakpoints", { source: { path: file }, breakpoints: list }).body.breakpoints;

    request("launch", { program: PROGRAM, stopOnEntry: true, ...launch });
    const answered = setBreakpoints(breakpoints);
    request("configurationDone");

    return {
        messages, orders, request, setBreakpoints, answered,
        get configuration() { return configuration; },
        accept: event => traces.accept(traceId, event),
        stop: state => traces.accept(traceId, { type: "stopped", reason: "step", location: LOCATION, state })
    };
}

test("un punto en una línea sin instrucciones pasa a la siguiente, y si no hay ninguna se dice", () => {
    const { answered, configuration } = open([
        "// comentario", "", "datos = [", "    1,", "    2", "]", "si datos[0] == 1", "    escribir 1", "sino",
        "    escribir 2", "", "F()", "    escribir 3", "// final"
    ].join("\n"), { breakpoints: [1, 2, 5, 7, 9, 12, 14].map(line => ({ line })) });

    assert.deepEqual(answered.map(({ line, verified }) => [line, verified]),
        [[3, true], [3, true], [3, true], [7, true], [10, true], [13, true], [14, false]]);
    assert.match(answered.at(-1).message, /no hay ninguna instrucción/u);
    // El programa recibe la línea corregida, y cada punto conserva su identificador.
    assert.deepEqual(configuration.__clrsBreakpoints.map(({ id, line }) => [id, line]), [[1, 3], [2, 3], [3, 3], [4, 7], [5, 10], [6, 13]]);
});

test("con un programa que no se puede leer, los puntos se quedan donde están", () => {
    assert.deepEqual(open("escribir (", { breakpoints: [{ line: 40 }] }).answered, [{ id: 1, verified: true, line: 40 }]);
});

test("una condición no llama a una función del programa, aunque se llame como otra de la biblioteca", () => {
    const included = path.resolve("/p/util.clrs");
    const session = open("incluir \"./util.clrs\"\nescribir Longitud([1])", {
        files: { [included]: "Longitud(x)\n    retornar 99" },
        breakpoints: [{ line: 2, condition: "Longitud([1]) == 1" }]
    });

    assert.equal(session.answered[0].verified, false);
    assert.match(session.answered[0].message, /«Longitud», porque es una función de tu programa/u);
    assert.equal(open("escribir 1", { breakpoints: [{ line: 1, condition: "Longitud([1]) == 1" }] }).answered[0].verified, true);
    assert.match(open("escribir 1", { breakpoints: [{ line: 1, condition: "1 == 1\nescribir 2" }] }).answered[0].message, /una sola expresión/u);
});

test("sólo se ordena avanzar a un programa detenido: las pulsaciones de más no se acumulan", () => {
    const { orders, request, stop } = open("escribir 1");

    stop();
    for (let count = 0; count < 3; count += 1) { assert.equal(request("next").success, true); }
    assert.deepEqual(orders, ["stepOver"]);

    stop();
    request("continue");
    request("pause");
    assert.deepEqual(orders, ["stepOver", "continue", "pause"]);
});

test("«Ejecutar sin depurar» no se detiene en ningún sitio", () => {
    const { configuration, orders, setBreakpoints } = open("escribir 1", { launch: { noDebug: true }, breakpoints: [{ line: 1 }] });

    assert.equal(configuration.stopOnEntry, false);
    assert.deepEqual(configuration.__clrsBreakpoints, []);
    setBreakpoints([{ line: 1 }]);
    assert.deepEqual(orders, []);
});

test("una prueba con sólo puntos de registro se detiene al empezar", () => {
    const stopsOnEntry = breakpoints => open("escribir 1", { launch: { __clrsTests: "x" }, breakpoints }).configuration.stopOnEntry;

    assert.equal(stopsOnEntry([]), true);
    assert.equal(stopsOnEntry([{ line: 1, logMessage: "hola" }]), true);
    assert.equal(stopsOnEntry([{ line: 1 }]), false);
});

test("de un arreglo grande se ven sus primeros elementos y cuántos faltan, sin mezclarlos", () => {
    const { request, stop } = open("escribir 1");
    const item = (name, value) => ({ name, type: "número", value, children: [] });

    stop({ globals: [{ name: "A", type: "arreglo", value: "Arreglo(250)", indexed: true, children: [
        ...Array.from({ length: 100 }, (_, index) => item(String(index), "0")), item("…", "150 elementos más")
    ] }], frames: [] });

    const [{ id }] = request("stackTrace").body.stackFrames;
    const read = args => request("variables", args).body.variables;
    const [array] = read({ variablesReference: request("scopes", { frameId: id }).body.scopes[0].variablesReference });
    const { variablesReference } = array;

    // Con más de cien elementos con índice, VS Code los reparte en grupos.
    assert.deepEqual([array.indexedVariables, array.namedVariables], [100, 1]);
    assert.deepEqual(read({ variablesReference, filter: "named" }).map(({ value }) => value), ["150 elementos más"]);
    assert.deepEqual(read({ variablesReference, filter: "indexed", start: 98, count: 5 }).map(({ name }) => name), ["98", "99"]);
});

test("las órdenes que el programa no ha leído siguen en el canal, y una escritura que falla se repite", () => {
    const written = [];
    const timers = [];
    let isBusy = false;
    const control = new ExecutionControlFileSession({
        controlPath: "c", logger: { error() {} },
        fileSystem: {
            existsSync: () => false, unlinkSync() {},
            writeFileSync(_, text) {
                if (isBusy) { throw new Error("EBUSY"); }
                written.push(JSON.parse(text));
            }
        },
        setTimeout: callback => timers.push(callback), clearTimeout() {}
    }).start({ breakpoints: [{ id: 1, line: 2 }], stopOnEntry: true });
    const commands = () => written.at(-1).orders.map(({ command }) => command);

    control.continue();
    control.pause();
    control.setBreakpoints([]);
    assert.deepEqual(commands(), ["continue", "pause"]);
    assert.deepEqual(written.at(-1).orders.map(({ sequence }) => sequence), [2, 3]);
    assert.equal(written.at(-1).sequence, 4);

    isBusy = true;
    control.stepIn();
    isBusy = false;
    timers.at(-1)();
    assert.deepEqual(commands(), ["continue", "pause", "stepIn"]);

    // El caso siguiente de una prueba es otro proceso.
    control.clearOrders();
    assert.deepEqual(commands(), []);
});

test("launch.json admite rutas relativas y variables, y las pruebas siguen su propio camino", () => {
    const calls = [];
    const errors = [];
    const root = path.resolve("/p");
    const folder = { uri: { fsPath: root } };
    const provider = new CLRSDebugConfigurationProvider({
        capabilities: { check: () => null }, debugType: "clrs", debugName: "Depurar",
        host: { getActiveDocument: () => ({ filePath: PROGRAM, version: 3 }) },
        presenter: { error: message => errors.push(message) },
        debugTests: (...args) => calls.push(args)
    });
    const complete = program => provider.resolveDebugConfigurationWithSubstitutedVariables(folder, { program });

    assert.equal(complete("main.clrs").program, PROGRAM);
    assert.equal(complete("main.clrs").__clrsDocumentVersion, 3);
    assert.equal(complete(path.join(root, "otro.clrs")).__clrsDocumentVersion, null);

    // Antes de sustituir las variables todavía no se sabe qué archivo es.
    for (const program of ["${workspaceFolder}/a.prueba.clrs", "${input:programa}"]) {
        assert.equal(provider.resolveDebugConfiguration(folder, { program }).program, program);
    }
    assert.deepEqual([calls, errors], [[], []]);

    complete("a.prueba.clrs");
    provider.resolveDebugConfiguration(folder, { program: path.join(root, "a.prueba.clrs"), noDebug: true });
    assert.deepEqual(calls, [true, false].map(isDebugging => [path.join(root, "a.prueba.clrs"), { isDebugging }]));
});
