import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { access, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { VSCodeCodeHost } from "../extension/adapters/VSCodeCodeHost.js";
import { createGenerationContext } from "../src/compiler/GenerationContext.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { NodeProgramRunner } from "../src/compiler/adapters/NodeProgramRunner.js";
import { configureRuntimeTrace } from "../src/compiler/runtime/CliTraceConfiguration.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { createTemporaryRunFiles, removeAbandonedRunFiles, RunFilesPrefix } from "../src/infrastructure/process/TemporaryRunFiles.js";
import { createProgramEnvironment, createTerminalEnvironment, createTestProcessEnvironment }
    from "../src/infrastructure/process/ProcessEnvironment.js";
import { terminateProcess } from "../src/infrastructure/process/NodeProcessLifecycle.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { TestSessionProcess } from "../src/testing/index.js";

test("los helpers de generación pertenecen al artefacto, incluso al reutilizar el generador", () => {
    const generator = new JavaScriptGenerator();
    const ast = parseSource("datos = []\ndatos[0] = 1\ndato = datos[0]\nleer dato\nescribir dato").ast;
    const baseline = generator.generate(ast);
    for (const programKey of ["ejecucion_a", "ejecucion_b"]) {
        const generationContext = createGenerationContext(programKey);
        const result = generator.generate(ast, { generationContext });
        assert.ok(Object.isFrozen(generationContext));
        for (const helper of ["readValue", "writeLine", "registerRuntimeGlobals", "setRuntimeLocation"]) {
            assert.ok(result.userCode.includes(`${helper}_${programKey}(`), helper);
            assert.ok(result.generatedCode.includes(`function ${helper}_${programKey}(`), helper);
        }
        for (const rule of ["readItem", "writeItem"]) {
            assert.ok(result.userCode.includes(`${rule}_${programKey}(`), rule);
            assert.ok(result.generatedCode.includes(`${rule}: ${rule}_${programKey}`), rule);
        }
        assert.doesNotMatch(result.generatedCode, /_clrs\(|globalThis\.ProgramKey/u);
    }
    assert.deepEqual(generator.generate(ast), baseline);
    assert.throws(() => createGenerationContext("../otro"));
});

test("el entorno de cada lanzamiento es independiente y no hereda precargas de Node", () => {
    const base = {
        Path: "bin", SystemRoot: "C:\\Windows", NODE_OPTIONS: "inherited",
        Node_Path: "modules", electron_run_as_node: "1", DISPLAY: ":5",
        CLRS_TRACE_FILE: "original", CLRS_CONTROL_FILE: "control-anterior",
        PERSONAL: "entorno de consola"
    };
    const a = createProgramEnvironment(base, { CLRS_TRACE_FILE: "a.jsonl", CLRS_CONTROL_FILE: null });
    const b = createProgramEnvironment(base, { CLRS_TRACE_FILE: "b.jsonl" });
    assert.equal(a.CLRS_TRACE_FILE, "a.jsonl");
    assert.equal(a.CLRS_CONTROL_FILE, undefined);
    assert.equal(a.PERSONAL, base.PERSONAL);
    assert.equal(b.CLRS_TRACE_FILE, "b.jsonl");
    assert.equal(base.CLRS_TRACE_FILE, "original");
    for (const key of ["NODE_OPTIONS", "Node_Path", "electron_run_as_node"]) {
        assert.equal(a[key], undefined);
        assert.equal(createTerminalEnvironment(base, {}, "linux")[key], null);
    }
    const windowsBase = { Clrs_Trace_File: "heredada", Clrs_Control_File: "viejo", Node_Options: "inherited" };
    assert.deepEqual(createProgramEnvironment(windowsBase, { CLRS_TRACE_FILE: "nueva", CLRS_CONTROL_FILE: null }, "win32"),
        { CLRS_TRACE_FILE: "nueva" });
    assert.equal(createTerminalEnvironment(windowsBase, { CLRS_CONTROL_FILE: "nuevo" }, "win32").CLRS_CONTROL_FILE, "nuevo");
    assert.deepEqual(createTestProcessEnvironment(base, { seed: 15, tracePath: "privada", platform: "win32" }), {
        PATH: "bin", SYSTEMROOT: "C:\\Windows", LANG: "C", LC_ALL: "C",
        CLRS_TEST_MODE: "1", CLRS_TEST_SEED: "15", CLRS_TRACE_FILE: "privada"
    });
    assert.equal(createTestProcessEnvironment(base, { gui: true }).DISPLAY, ":5");
    assert.deepEqual(configureRuntimeTrace(["origen.clrs", "--trace-file", "solo-una.jsonl"]), {
        sourceArgs: ["origen.clrs"], traceFile: "solo-una.jsonl", controlFile: null
    });
});

test("el directorio temporal sólo contiene archivos propiedad de la ejecución", async t => {
    const root = await workspace(t);
    const files = await createTemporaryRunFiles({ tmpdir: () => root });
    const sibling = path.join(root, "conservar.txt");
    await writeFile(sibling, "exterior");
    for (const name of ["..", ".", "../conservar.txt", "..\\conservar.txt", "C:conservar.txt"]) {
        assert.throws(() => files.file(name));
    }
    await writeFile(files.file("interior.txt"), "interior");
    await Promise.all([files.dispose(), files.dispose()]);
    await assert.rejects(access(files.directory), { code: "ENOENT" });
    assert.equal(await readFile(sibling, "utf8"), "exterior");

    let removed = false;
    await assert.rejects(createTemporaryRunFiles({
        tmpdir: () => root,
        mkdtemp: async () => root,
        remove: async () => { removed = true; }
    }), /no pertenece/u);
    assert.equal(removed, false);
});

test("sólo se retiran las carpetas abandonadas de CLRS", async t => {
    const root = await workspace(t);
    const now = Date.now();
    const old = new Date(now - 25 * 60 * 60 * 1000);
    const make = async (name, { isOld = true, file = null } = {}) => {
        await mkdir(path.join(root, name));
        if (file != null) {
            await writeFile(path.join(root, name, "trace.jsonl"), "");
            if (file === "vieja") { await utimes(path.join(root, name, "trace.jsonl"), old, old); }
        }
        if (isOld) { await utimes(path.join(root, name), old, old); }
    };
    const abandoned = ["clrs-terminal-41-AbC123", "clrs-run-41-AbC123", "clrs-pruebas-41-AbC123", "clrs-terminal-AbC123"];
    const kept = ["clrs-terminal-77-AbC123", "clrs-terminal-41-reCien", "clrs-terminal-41-enUso1", "clrs-run-environment-AbC123", "clrs-mem-AbC123", "otra"];

    for (const name of abandoned) { await make(name, { file: "vieja" }); }
    for (const name of kept) {
        await make(name, { isOld: !name.endsWith("reCien"), file: name.endsWith("enUso1") ? "nueva" : "vieja" });
    }
    await writeFile(path.join(root, "clrs-run-41-fichE1"), "no es una carpeta");

    assert.equal(await removeAbandonedRunFiles({ tmpdir: () => root, now: () => now, isRunning: id => id === 77 }), abandoned.length);
    assert.deepEqual((await readdir(root)).sort(), [...kept, "clrs-run-41-fichE1"].sort());
    // El propio proceso de las pruebas sigue abierto.
    const own = path.join(root, "propias");
    await mkdir(own);
    for (const prefix of Object.values(RunFilesPrefix)) {
        const files = await createTemporaryRunFiles({ tmpdir: () => own, prefix });
        await utimes(files.directory, old, old);
        assert.equal(await removeAbandonedRunFiles({ tmpdir: () => own }), 0, prefix);
        await files.dispose();
    }
    assert.equal(await removeAbandonedRunFiles({ tmpdir: () => path.join(root, "no-existe") }), 0);
});

test("fallar al escribir o cancelar durante la preparación no deja temporales ni lanza Node", async t => {
    const root = await workspace(t);
    const createRunFiles = () => createTemporaryRunFiles({ tmpdir: () => root });
    const abort = new AbortController();
    let writes = 0;
    const service = new CompilationService({
        createRunFiles,
        programRunner: { run() { assert.fail("No se debe iniciar Node."); } },
        fileEmitter: {
            async writeArtifact(artifact) {
                writes += 1;
                await writeFile(artifact.outputPath, artifact.generatedCode);
                if (writes === 1) { throw new Error("fallo de escritura"); }
                abort.abort();
            }
        }
    });
    await assert.rejects(service.runSource("escribir 1", "origen.clrs"), /fallo de escritura/u);
    await assert.rejects(service.runSource("escribir 1", "origen.clrs", { signal: abort.signal }),
        { code: "CLRS_RUNTIME_CANCELLED" });
    assert.deepEqual(await readdir(root), []);

    const session = new TestSessionProcess({
        createRunFiles,
        spawn() { assert.fail("No se deben iniciar las pruebas con archivos incompletos."); }
    });
    await assert.rejects(session.run({ programCode: "void 0;", plan: { get tests() { throw new Error("fallo preparando el plan"); } } }),
        /fallo preparando el plan/u);
    assert.deepEqual(await readdir(root), []);
});

test("dos ejecuciones reales del mismo archivo separan helpers, temporales, trazas y cancelación", { timeout: 12_000 }, async t => {
    const root = await workspace(t);
    await writeFile(path.join(root, "package.json"), '{"type":"commonjs"}');
    const createRunFiles = () => createTemporaryRunFiles({ tmpdir: () => root });
    const paths = ["traza-a.jsonl", "traza-b.jsonl"].map(name => path.join(root, name));
    const ready = paths.map(() => Promise.withResolvers());
    const children = [];
    const outputs = ["", ""];
    const processes = new NodeProgramRunner({
        command: process.execPath,
        logger: { log() {}, error() {} },
        standardOutput: { write() {} },
        signalSource: null,
        environment: { ...process.env, NODE_OPTIONS: "--invalid-clrs-test-option" },
        spawn(command, args, options) {
            const index = paths.indexOf(options.env.CLRS_TRACE_FILE);
            assert.ok(index >= 0);
            assert.equal(options.shell, false);
            const child = spawn(command, args, { ...options, stdio: ["pipe", "pipe", "pipe"] });
            children.push(child);
            child.stdout.on("data", text => { outputs[index] += text; });
            child.once("error", ready[index].reject);
            child.stdout.once("data", () => ready[index].resolve({ child, artifactPath: args[0] }));
            child.once("close", code => ready[index].reject(new Error(`El hijo terminó antes del saludo (${code}).`)));
            return child;
        }
    });
    t.after(() => { for (const child of children) { terminateProcess(child); } });
    const service = new CompilationService({ programRunner: processes, createRunFiles });
    const abort = new AbortController();
    const programPath = path.join(root, "misma fuente.clrs");
    const environment = index => ({
        CLRS_TEST_MODE: "1", CLRS_TEST_SEED: String(index), CLRS_TRACE_FILE: paths[index]
    });
    const source = marker => `escribir "listo ${marker}"\nnombre = NULO\nleer nombre\nescribir "${marker}", nombre`;
    const stopped = assert.rejects(
        service.runSource(source("A"), programPath, { signal: abort.signal, environment: environment(0) }),
        { code: "CLRS_RUNTIME_EXIT_ERROR" }
    );
    const successful = service.runSource(source("B"), programPath, { environment: environment(1) });
    // Si una condición previa falla, el siguiente await sigue siendo el dueño del rechazo.
    successful.catch(() => {});
    const [first, second] = await Promise.all(ready.map(value => value.promise));
    await access(first.artifactPath);
    await access(second.artifactPath);
    assert.notEqual(path.dirname(first.artifactPath), path.dirname(second.artifactPath));
    const [a, b] = await Promise.all([first, second].map(({ artifactPath }) => readFile(artifactPath, "utf8")));
    const keyA = /function setRuntimeLocation_(run_[a-f0-9]+)/u.exec(a)?.[1];
    const keyB = /function setRuntimeLocation_(run_[a-f0-9]+)/u.exec(b)?.[1];
    assert.ok(keyA && keyB);
    assert.notEqual(keyA, keyB);

    abort.abort();
    await stopped;
    await assert.rejects(access(path.dirname(first.artifactPath)), { code: "ENOENT" });
    await access(second.artifactPath);
    second.child.stdin.end("respuesta\n", "utf8");
    const result = await successful;
    assert.equal(result.artifact.generationContext.programKey, keyB);
    assert.equal(result.execution.status, "Correct");
    await assert.rejects(access(path.dirname(second.artifactPath)), { code: "ENOENT" });

    const [traceA, traceB] = await Promise.all(paths.map(async file =>
        (await readFile(file, "utf8")).trim().split("\n").map(line => JSON.parse(line))));
    assert.doesNotMatch(outputs[0], /listo B|respuesta/u);
    assert.match(outputs[1], /^listo B\r?\nB respuesta\r?\n$/u);
    // La cancelada no llegó a su final; la otra sí.
    assert.ok(traceA.every(event => event.type !== "end"));
    assert.deepEqual(traceB.at(-1), { type: "end", status: "correct" });
});

test("un programa entrega toda su salida aunque quien la lee vaya más lento", () => {
    // Como en Linux y macOS: cada escritura queda en espera y termina después.
    const slowReader = `
        import { writeSync } from "node:fs";
        import { Writable } from "node:stream";
        for (const [name, descriptor] of [["stdout", 1], ["stderr", 2]]) {
            const value = new Writable({
                decodeStrings: false,
                write(text, encoding, done) { setTimeout(() => { writeSync(descriptor, text); done(); }, 1); }
            });
            Object.defineProperty(process, name, { value });
        }`;
    const execute = source => {
        const service = new CompilationService();
        const { ast, semanticModel } = service.prepareSource(source, "programa.clrs");
        const preload = `data:text/javascript,${encodeURIComponent(slowReader)}`;

        return spawnSync(process.execPath, ["--import", preload, "--input-type=module"], {
            input: service.generator.generate(ast, { semanticModel }).generatedCode,
            encoding: "utf8", timeout: 30_000, windowsHide: true
        });
    };
    const correct = execute("para i = 1 hasta 40\n    escribir i");
    const failed = execute("para i = 1 hasta 40\n    escribir i\nLeer(A)\n    retornar A[0]\nescribir Leer(NULO)");

    assert.equal(correct.status, 0, correct.stderr);
    assert.deepEqual(correct.stdout.trim().split(/\r?\n/u), Array.from({ length: 40 }, (_, index) => String(index + 1)));
    assert.equal(failed.status, 70);
    assert.match(failed.stdout, /\b40\s*$/u);
    assert.match(failed.stderr, /Error de ejecución[\s\S]*Línea 4/u);
});

test("la cancelación de descendientes exige que el proceso esté identificado y aislado", () => {
    const calls = [];
    const child = { pid: 4321, exitCode: null, kill: signal => calls.push(["directo", signal]) };
    terminateProcess(child, { platform: "linux", grouped: true, killGroup: (pid, signal) => calls.push([pid, signal]) });
    assert.deepEqual(calls, [[-4321, "SIGTERM"]]);
    let taskkill;
    terminateProcess(child, { platform: "win32", treeOnWindows: true, start(command, args, options) {
        taskkill = new EventEmitter();
        calls.push([path.win32.basename(command), args, options.shell]);
        return taskkill;
    } });
    assert.deepEqual(calls.at(-1), ["taskkill.exe", ["/PID", "4321", "/T", "/F"], false]);
    taskkill.emit("close", 1);
    assert.deepEqual(calls.at(-1), ["directo", "SIGTERM"]);
    child.exitCode = 0;
    terminateProcess(child, { platform: "linux", grouped: true, killGroup() { assert.fail("El proceso ya cerró."); } });
    assert.equal(calls.length, 3);
});

test("la orden interactiva lanza el CLI real con la ruta exacta transportada por datos", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "cuenta $precio & envío.clrs");
    await writeFile(sourcePath, 'escribir "Ruta recibida"');
    let terminalOptions, command;
    const host = new VSCodeCodeHost({
        workspace: { isTrusted: true },
        window: {
            createTerminal(options) {
                terminalOptions = options;
                return { show() {}, sendText(text) { command = text; } };
            }
        }
    }, { terminalName: "CLRS" }, {
        createRunFiles() { return { dispose() {} }; },
        setTimeout: callback => callback()
    });
    host.runCli(path.resolve("src/compiler/CliEntry.js"), sourcePath);
    const code = /^node --input-type=commonjs -e "([^"]+)"$/u.exec(command)?.[1];
    assert.ok(code);
    assert.ok(!code.includes(sourcePath));
    const cli = spawnSync(process.execPath, ["--input-type=commonjs", "-e", code], {
        cwd: root,
        env: createProgramEnvironment(process.env, terminalOptions.env),
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        encoding: "utf8", timeout: 60_000, windowsHide: true
    });
    host.dispose();
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /Ruta recibida/u);
    assert.match(cli.stdout, /Estado: Correcto/u);
});

async function workspace(t) {
    const parent = path.resolve(tmpdir());
    const root = await mkdtemp(path.join(parent, "clrs-block6-"));
    t.after(async () => {
        assert.equal(path.dirname(root), parent);
        assert.ok(path.basename(root).startsWith("clrs-block6-"));
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
    });
    return root;
}
