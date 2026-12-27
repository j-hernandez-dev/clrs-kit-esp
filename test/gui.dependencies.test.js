import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { NodeGtkDependencyManager } from "../src/infrastructure/gui/NodeGtkDependencyManager.js";
import { PRIVATE_GUI_MANIFEST, validPrivateGuiLock } from "../src/infrastructure/gui/PrivateGuiProject.js";
import { GuiDependencyError } from "../src/infrastructure/gui/GuiDependencyError.js";
import { PrivateRuntimeLayout } from "../src/infrastructure/gui/PrivateRuntimeLayout.js";
import { acquirePrivateRuntimeLock } from "../src/infrastructure/gui/PrivateRuntimeLock.js";
import { GuiProcessAdapter, guiProcessEnvironment } from "../src/infrastructure/gui/GuiProcessAdapter.js";
import { NodeRuntimeInspector } from "../src/infrastructure/gui/NodeRuntimeInspector.js";
import { NodeGtkResolver } from "../src/infrastructure/gui/NodeGtkResolver.js";
import { NodeGtkProbe } from "../src/infrastructure/gui/NodeGtkProbe.js";
import { NpmProcessAdapter } from "../src/infrastructure/gui/NpmProcessAdapter.js";
import { resolveNodeExecutable, resolveNpmCli } from "../src/infrastructure/process/NodeToolchain.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { NodeProgramRunner } from "../src/compiler/adapters/NodeProgramRunner.js";
import { privateGuiLockFixture } from "./support/private-gui-lock.js";

const runtime = { executable: process.execPath, version: process.versions.node, abi: process.versions.modules,
    platform: process.platform, arch: process.arch };
const lock = privateGuiLockFixture();
const { integrity } = lock.packages["node_modules/node-gtk"];
const failure = code => error => error.code === code;

async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "clrs-gui-dependencies-"));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const calls = [];
    const options = { extensionRoot: root, lockOptions: { pollMs: 5, timeoutMs: 2000 },
        inspector: { async inspect() { calls.push("node"); return runtime; } },
        npm: { async install({ packages, locked }) {
            calls.push(locked ? "ci" : "install");
            await fs.writeFile(path.join(packages, "package-lock.json"), JSON.stringify(lock));
        } },
        resolver: { async resolve(packages) { calls.push("resolve"); return { entryUrl: pathToFileURL(path.join(packages, "entry.mjs")).href }; } },
        probe: { async check() { calls.push("probe"); return [4, 22, 4]; } } };
    const manager = new NodeGtkDependencyManager(options);
    return { root, calls, options, manager };
}

test("GUI dependencias: primera instalación transaccional y segunda ejecución sin npm", async t => {
    const { manager, calls, root } = await fixture(t);
    const result = await manager.ensure();
    assert.equal(manager.state, "READY");
    assert.match(result.entryUrl, /\/packages\/entry\.mjs$/u);
    assert.equal(result.nodeExecutable, process.execPath);
    assert.equal(calls.filter(x => x === "install").length, 1);
    assert.equal(calls.filter(x => x === "probe").length, 2, "Se comprueba staging y ubicación final");
    await manager.ensure();
    assert.equal(calls.filter(x => x === "install").length, 1);
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime", "staging")), []);
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime", "locks")), []);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, ".runtime/packages/package.json"))), PRIVATE_GUI_MANIFEST);
});

test("GUI dependencias: en Windows, una instalación ya comprobada no vuelve a cargar GTK mientras no cambie", async t => {
    const { calls, options, root } = await fixture(t);
    const windows = { ...runtime, platform: "win32" };
    options.inspector = { async inspect() { return windows; } };
    const bundle = path.join(root, ".runtime/packages/node_modules/node-gtk/lib/binding", `node-v${windows.abi}-win32-${windows.arch}`);
    options.resolver = { async resolve(packages) { calls.push("resolve"); return { entryUrl: pathToFileURL(path.join(packages, "node_modules/node-gtk/lib/index.mjs")).href }; } };
    options.npm = { async install({ packages }) {
        calls.push("install");
        await fs.writeFile(path.join(packages, "package-lock.json"), JSON.stringify(lock));
        const library = path.join(packages, "node_modules/node-gtk/lib"), binding = path.join(library, "binding", path.basename(bundle));
        for (const folder of ["girepository-1.0", "share/glib-2.0/schemas"]) { await fs.mkdir(path.join(binding, folder), { recursive: true }); }
        await fs.writeFile(path.join(library, "../package.json"), "{}"); await fs.writeFile(path.join(library, "index.mjs"), "");
        for (const file of ["node_gtk.node", "libgtk-4-1.dll", "share/glib-2.0/schemas/gschemas.compiled"]) { await fs.writeFile(path.join(binding, file), "x"); }
    } };
    // Cada programa se ejecuta en un proceso nuevo: lo que recuerda está en la carpeta privada.
    const again = async () => { calls.length = 0; const states = []; const ready = await new NodeGtkDependencyManager({ ...options, onState: state => states.push(state) }).ensure(); return { ready, states }; };
    const { ready } = await again();
    assert.equal(calls.filter(name => name === "probe").length, 2);
    const second = await again();
    assert.deepEqual(calls, []);
    assert.deepEqual([second.ready, second.states.at(-1)], [ready, "READY"]);

    // Un antivirus retira una biblioteca, cambia el esquema o se usa otro Node.
    for (const change of [() => fs.rm(path.join(bundle, "libgtk-4-1.dll")),
        () => fs.writeFile(path.join(bundle, "share/glib-2.0/schemas/gschemas.compiled"), "dañado"),
        () => { windows.version = "24.99.0"; }, () => fs.writeFile(path.join(root, ".runtime/validated.json"), "{")]) {
        await delay(20); await change();
        await again(); assert.deepEqual(calls, ["resolve", "probe"]);
        await again(); assert.deepEqual(calls, []);
    }
    // En otros sistemas GTK no es de CLRS: puede cambiar sin que cambie esta carpeta.
    windows.platform = "linux";
    await again(); await again(); assert.deepEqual(calls, ["resolve", "probe"]);
});

test("GUI dependencias: node-gtk sólo se confirma después del probe nativo", async t => {
    const { options } = await fixture(t);
    const events = [];

    options.onState = state =>
        events.push(state);
    options.probe = {
        async check() {
            events.push("PROBE_STARTED");
            return [4, 22, 4];
        }
    };
    const manager =
        new NodeGtkDependencyManager(
            options
        );

    await manager.ensure();

    const probeIndexes = events
        .map((event, index) =>
            event === "PROBE_STARTED"
                ? index
                : -1
        )
        .filter(index => index >= 0);
    const nodeGtkIndexes = events
        .map((event, index) =>
            event === "NODE_GTK_READY"
                ? index
                : -1
        )
        .filter(index => index >= 0);

    assert.equal(probeIndexes.length, 2);
    assert.equal(nodeGtkIndexes.length, 2);
    assert.ok(
        nodeGtkIndexes.every(
            (index, position) =>
                index > probeIndexes[position]
        )
    );
});

test("GUI dependencias: Node incompatible falla antes de crear carpetas o invocar npm", async t => {
    const { options, root, calls } = await fixture(t);
    options.inspector = { async inspect() { throw new GuiDependencyError("CLRS_GUI_DEP_NODE_UNSUPPORTED"); } };
    const manager = new NodeGtkDependencyManager(options);
    await assert.rejects(manager.ensure(), failure("CLRS_GUI_DEP_NODE_UNSUPPORTED"));
    assert.deepEqual(await fs.readdir(root), []);
    assert.deepEqual(calls, []);
    assert.equal(manager.state, "INCOMPATIBLE_NODE");
});

test("GUI dependencias: reparación usa lock válido con ci una sola vez", async t => {
    const { manager, calls, options } = await fixture(t);
    await manager.ensure();
    let checks = 0;
    options.probe.check = async () => {
        if (checks++ === 0) { throw new GuiDependencyError("CLRS_GUI_DEP_NATIVE_LOAD_FAILED"); }
        return [4, 22, 4];
    };
    await manager.ensure();
    assert.equal(calls.filter(x => x === "ci").length, 1);
    assert.equal(checks, 3);
});

test("GUI dependencias: una reparación fallida conserva la instalación anterior y libera staging/lock", async t => {
    const { manager, calls, options, root } = await fixture(t);
    await manager.ensure();
    await fs.writeFile(path.join(root, ".runtime/packages/previous-marker"), "preservado");
    options.probe.check = async () => { throw new GuiDependencyError("CLRS_GUI_DEP_NATIVE_LOAD_FAILED"); };
    await assert.rejects(manager.ensure(), failure("CLRS_GUI_DEP_NATIVE_LOAD_FAILED"));
    assert.equal(calls.filter(x => x === "ci").length, 1);
    assert.equal(await fs.readFile(path.join(root, ".runtime/packages/previous-marker"), "utf8"), "preservado");
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime/staging")), []);
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime/locks")), []);
    assert.equal(manager.state, "FAILED");
});

test("GUI dependencias: ausencia o versión antigua de GTK no provoca reinstalación npm", async t => {
    const { manager, calls, options } = await fixture(t);
    options.inspector.inspect = async () => ({ ...runtime, platform: "linux" });
    await manager.ensure();
    for (const code of ["CLRS_GUI_DEP_GTK_NOT_FOUND", "CLRS_GUI_DEP_GTK_TOO_OLD"]) {
        options.probe.check = async () => { throw new GuiDependencyError(code); };
        await assert.rejects(manager.ensure(), failure(code));
    }
    assert.equal(calls.filter(x => x === "install" || x === "ci").length, 1);
});

test("GUI dependencias: concurrencia comparte instalación y cancelar un cliente no cancela los demás", async t => {
    const { manager, options, calls } = await fixture(t);
    const original = options.npm.install;
    let started;
    const installing = new Promise(resolve => { started = resolve; });
    options.npm.install = async request => { started(); await delay(35); return original(request); };
    const controller = new AbortController();
    const first = manager.ensure({ signal: controller.signal });
    const cancelled = assert.rejects(first, failure("CLRS_GUI_DEP_CANCELLED"));
    const second = new NodeGtkDependencyManager(options).ensure();
    await installing; controller.abort();
    await Promise.all([cancelled, second]);
    assert.equal(calls.filter(x => x === "install").length, 1);
});

test("GUI Windows: GTK empaquetado reparable se recupera antes de emitir diagnóstico nativo", async t => {
    const { manager, options, calls } = await fixture(t);
    options.inspector.inspect = async () => ({ ...runtime, platform: "win32" });
    await manager.ensure();
    let count = 0;
    options.probe.check = async () => {
        if (count++ === 0) { throw new GuiDependencyError("CLRS_GUI_DEP_GTK_NOT_FOUND"); }
        return [4, 10, 0];
    };
    await manager.ensure();
    assert.equal(calls.filter(call => call === "ci").length, 1);
    assert.equal(count, 3);
});

test("GUI dependencias: Linux/macOS no invocan instaladores nativos cuando falta GTK", async t => {
    const { manager, options, calls } = await fixture(t);
    await manager.ensure();
    const installs = calls.filter(call => call === "ci" || call === "install").length;
    for (const platform of ["linux", "darwin"]) {
        options.inspector.inspect = async () => ({ ...runtime, platform });
        options.probe.check = async () => { throw new GuiDependencyError("CLRS_GUI_DEP_GTK_NOT_FOUND"); };
        await assert.rejects(manager.ensure(), failure("CLRS_GUI_DEP_GTK_NOT_FOUND"));
    }
    assert.equal(calls.filter(call => call === "ci" || call === "install").length, installs);
});

test("GUI dependencias: cancelar todos los clientes espera limpieza y no publica packages", async t => {
    const { manager, options, root } = await fixture(t);
    let started;
    const installing = new Promise(resolve => { started = resolve; });
    options.npm.install = async ({ signal }) => { started(); await delay(1000, undefined, { signal }); };
    const controller = new AbortController();
    const operation = manager.ensure({ signal: controller.signal });
    const cancelled = assert.rejects(operation, failure("CLRS_GUI_DEP_CANCELLED"));
    await installing; controller.abort(); await cancelled;
    await assert.rejects(fs.access(path.join(root, ".runtime/packages")));
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime/staging")), []);
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime/locks")), []);
});

test("GUI dependencias: una nueva solicitud no hereda el aborto de la anterior", async t => {
    const { manager, options } = await fixture(t);
    const started = Promise.withResolvers(), aborted = Promise.withResolvers(), finish = Promise.withResolvers();
    const original = options.npm.install;
    let installs = 0;
    options.npm.install = async request => {
        if (installs++ === 0) {
            request.signal.addEventListener("abort", () => aborted.resolve(), { once: true });
            started.resolve();
            await finish.promise;
        }
        return original(request);
    };
    const controller = new AbortController();
    const first = assert.rejects(manager.ensure({ signal: controller.signal }), failure("CLRS_GUI_DEP_CANCELLED"));
    await started.promise;
    controller.abort();
    await aborted.promise;
    const second = manager.ensure();
    finish.resolve();
    await first;
    assert.equal((await second).version, "4.1.1");
    assert.equal(installs, 2);
});

test("GUI dependencias: offline deja un diagnóstico estable sin valores secretos", async t => {
    const { manager, options, root } = await fixture(t);
    options.npm.install = async () => { throw new GuiDependencyError("CLRS_GUI_DEP_REGISTRY_UNAVAILABLE"); };
    await assert.rejects(manager.ensure(), failure("CLRS_GUI_DEP_REGISTRY_UNAVAILABLE"));
    assert.equal(manager.state, "FAILED");
    assert.deepEqual(await fs.readdir(path.join(root, ".runtime/staging")), []);
});

test("GUI dependencias: lock corrupto se reconstruye con install, no ci", async t => {
    const { manager, calls, root } = await fixture(t);
    await manager.ensure();
    await fs.writeFile(path.join(root, ".runtime/packages/package-lock.json"), "incompleto");
    await manager.ensure();
    assert.equal(calls.filter(x => x === "install").length, 2);
    assert.equal(calls.includes("ci"), false);
});

test("GUI layout: no sigue enlaces del directorio privado ni elimina destinos externos", async t => {
    const { root } = await fixture(t);
    const external = path.join(root, "outside");
    const extension = path.join(root, "extension");
    await fs.mkdir(external); await fs.mkdir(extension);
    await fs.symlink(external, path.join(extension, ".runtime"), process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(new PrivateRuntimeLayout(extension).prepare(), failure("CLRS_GUI_DEP_RUNTIME_NOT_WRITABLE"));
    assert.deepEqual(await fs.readdir(external), []);
    const layout = new PrivateRuntimeLayout(root);
    await layout.prepare();
    await assert.rejects(layout.removeStage(external));
    await assert.rejects(layout.removeStage(layout.root));
    await assert.rejects(layout.removeStage(layout.packages));
});

test("GUI layout: publicación fallida restaura packages anterior", async t => {
    const { root } = await fixture(t);
    const layout = new PrivateRuntimeLayout(root); await layout.prepare();
    await fs.mkdir(layout.packages); await fs.writeFile(path.join(layout.packages, "marker"), "anterior");
    const stage = await layout.createStage();
    await fs.writeFile(path.join(stage, "marker"), "nuevo");
    await assert.rejects(layout.publish(stage, async () => { throw new Error("probe final"); }));
    assert.equal(await fs.readFile(path.join(layout.packages, "marker"), "utf8"), "anterior");
});

test("GUI layout: espera a que Windows suelte la carpeta recién instalada", { skip: process.platform !== "win32" }, async t => {
    const { root } = await fixture(t);
    const layout = new PrivateRuntimeLayout(root); await layout.prepare();
    const publish = async (text, held) => {
        const stage = await layout.createStage();
        await fs.writeFile(path.join(stage, "marker"), text);
        // Un antivirus abre los archivos nuevos, y mientras tanto su carpeta no se puede renombrar.
        const handle = await fs.open(path.join(held ?? stage, "marker"));
        const closed = delay(250).then(() => handle.close());
        const published = await layout.publish(stage, packages => fs.readFile(path.join(packages, "marker"), "utf8"));
        await closed;
        return published;
    };
    assert.equal(await publish("primera"), "primera");
    assert.equal(await publish("segunda", layout.packages), "segunda", "tampoco la que se reemplaza");
    assert.deepEqual(await fs.readdir(layout.staging), []);
});

test("GUI layout: cancelar durante la comprobación definitiva restaura la instalación anterior", async t => {
    const { root } = await fixture(t);
    const layout = new PrivateRuntimeLayout(root); await layout.prepare();
    await fs.mkdir(layout.packages);
    await fs.writeFile(path.join(layout.packages, "marker"), "instalación anterior");
    const stage = await layout.createStage();
    await fs.writeFile(path.join(stage, "marker"), "nueva instalación");
    const controller = new AbortController();
    await assert.rejects(layout.publish(stage, async () => { controller.abort(); }, { signal: controller.signal }),
        failure("CLRS_GUI_DEP_CANCELLED"));
    await layout.removeStage(stage);
    assert.equal(await fs.readFile(path.join(layout.packages, "marker"), "utf8"), "instalación anterior");
    assert.deepEqual(await fs.readdir(layout.staging), []);
});

test("GUI lock: exclusión entre procesos, propietario vivo no caduca y propietario muerto se recupera", async t => {
    const { root } = await fixture(t);
    const layout = new PrivateRuntimeLayout(root); await layout.prepare();
    const release = await acquirePrivateRuntimeLock(layout);
    await assert.rejects(acquirePrivateRuntimeLock(layout, { timeoutMs: 25, pollMs: 5, staleMs: 0 }), failure("CLRS_GUI_DEP_LOCK_TIMEOUT"));
    await release();
    await fs.writeFile(layout.lock, JSON.stringify({ pid: 9999999, startedAt: 1 }));
    const reclaimed = await acquirePrivateRuntimeLock(layout, { staleMs: 0, isAlive: () => false, pollMs: 5 });
    await reclaimed();
    assert.deepEqual(await fs.readdir(layout.locks), []);
});

test("GUI inspector: utiliza el Node seleccionado y rechaza Electron/major no soportado", async () => {
    const adapter = new GuiProcessAdapter();
    assert.equal((await new NodeRuntimeInspector(adapter, process.execPath).inspect()).executable, process.execPath);
    for (const info of [{ ...runtime, version: "20.1.0" }, { ...runtime, electron: true }]) {
        const inspector = new NodeRuntimeInspector({ async run() { return { code: 0, stdout: JSON.stringify(info) }; } }, "node", { own: { execPath: "otro", versions: {} } });
        await assert.rejects(inspector.inspect(), failure("CLRS_GUI_DEP_NODE_UNSUPPORTED"));
    }
});

test("GUI inspector: sólo inicia otro Node si el elegido no es el que ya ejecuta este código", async () => {
    const started = [];
    const adapter = new GuiProcessAdapter({ spawn(command, ...rest) { started.push(command); return spawn(command, ...rest); } });
    const expected = { ...runtime, electron: false };
    assert.deepEqual(await new NodeRuntimeInspector(adapter, process.execPath).inspect(), expected);
    assert.deepEqual(started, []);
    // El Extension Host es Electron, aunque se presente como Node.
    const own = { ...expected, execPath: process.execPath, versions: { ...process.versions, electron: "39" } };
    assert.deepEqual(await new NodeRuntimeInspector(adapter, process.execPath, { own }).inspect(), expected);
    assert.deepEqual(started, [process.execPath]);
});

test("toolchain de Node y npm: sólo rutas absolutas en Windows, Linux y macOS", async () => {
    for (const [platform, absolute, api] of [
        ["win32", "C:/node herramientas", path.win32],
        ["linux", "/opt/node herramientas", path.posix],
        ["darwin", "/opt/homebrew/bin", path.posix]
    ]) {
        const executable = api.join(absolute, platform === "win32" ? "node.exe" : "node");
        const npm = api.join(absolute, "node_modules", "npm", "bin", "npm-cli.js");
        const hits = [];
        const fileSystem = {
            async realpath(candidate) {
                hits.push(candidate);
                if (candidate !== executable && candidate !== npm) { throw new Error("ausente"); }
                return candidate;
            },
            async stat() { return { isFile: () => true }; },
            async access() {}
        };
        const environment = { PATH: ["", ".", "proyecto/bin", absolute].join(api.delimiter) };
        assert.equal(await resolveNodeExecutable("node", { environment, platform, fileSystem }), executable);
        assert.equal(await resolveNpmCli(executable, environment, { platform, fileSystem }), npm);
        assert.deepEqual(hits, [executable, npm]);
        await assert.rejects(resolveNodeExecutable("./node", { environment, platform, fileSystem }));
        await assert.rejects(resolveNodeExecutable("node --version", { environment, platform, fileSystem }));
        if (platform === "win32") {
            await assert.rejects(resolveNodeExecutable("C:/node herramientas/node.cmd", { environment, platform, fileSystem }));
        }
        assert.deepEqual(hits, [executable, npm]);
    }
});

test("GUI lock: dos procesos Node independientes no entran simultáneamente", async t => {
    const { root } = await fixture(t);
    const layoutUrl = new URL("../src/infrastructure/gui/PrivateRuntimeLayout.js", import.meta.url).href;
    const lockUrl = new URL("../src/infrastructure/gui/PrivateRuntimeLock.js", import.meta.url).href;
    const source = `
        import {PrivateRuntimeLayout} from ${JSON.stringify(layoutUrl)};
        import {acquirePrivateRuntimeLock} from ${JSON.stringify(lockUrl)};
        import {writeFile} from 'node:fs/promises';
        import {setTimeout as delay} from 'node:timers/promises';
        const layout = new PrivateRuntimeLayout(process.argv[1]); await layout.prepare();
        const release = await acquirePrivateRuntimeLock(layout, {pollMs:5,timeoutMs:3000});
        const acquired=Date.now();
        if(process.argv[2]==='first') { await writeFile(process.argv[1]+'/entered',''); await delay(180); }
        const released=Date.now(); await release();
        console.log(JSON.stringify({acquired,released}));
    `;
    const processes = new GuiProcessAdapter();
    const first = processes.run(process.execPath, ["--input-type=module", "-e", source, root, "first"]);
    let entered = false;
    for (let attempt = 0; attempt < 200; attempt++) {
        try { await fs.access(path.join(root, "entered")); entered = true; break; } catch { await delay(5); }
    }
    assert.equal(entered, true);
    const second = processes.run(process.execPath, ["--input-type=module", "-e", source, root, "second"]);
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.code, 0, a.stderr); assert.equal(b.code, 0, b.stderr);
    assert.ok(JSON.parse(b.stdout).acquired >= JSON.parse(a.stdout).released);
});

test("GUI resolver: exports ESM y rutas con espacios/no ASCII; no usa la dependencia del padre", async t => {
    const { root } = await fixture(t);
    const packages = path.join(root, "José Pérez # GUI");
    const dependency = path.join(packages, "node_modules", "node-gtk");
    await fs.mkdir(dependency, { recursive: true });
    await fs.writeFile(path.join(dependency, "package.json"), JSON.stringify({ name: "node-gtk", version: "4.1.1", type: "module",
        exports: { ".": { import: "./public.mjs", require: "./other.cjs" }, "./package.json": "./package.json" } }));
    await fs.writeFile(path.join(dependency, "public.mjs"), "throw new Error('El resolver no debe cargar el módulo');");
    const resolver = new NodeGtkResolver(new GuiProcessAdapter());
    const resolved = await resolver.resolve(packages, runtime);
    assert.match(resolved.entryUrl, /public\.mjs$/u);
    assert.match(resolved.entryUrl, /%20|%23/u);
    const child = path.join(packages, "child"); await fs.mkdir(child);
    await assert.rejects(resolver.resolve(child, runtime), failure("CLRS_GUI_DEP_RESOLUTION_FAILED"));
});

test("GUI probe: clasificación de GTK ausente, antiguo y addon defectuoso en proceso separado", async t => {
    const { root } = await fixture(t);
    const file = path.join(root, "binding.mjs");
    const probe = new NodeGtkProbe(new GuiProcessAdapter());
    for (const [source, code] of [
        ['export default {require(){throw new Error("Typelib file for namespace Gtk not found")}}', "CLRS_GUI_DEP_GTK_NOT_FOUND"],
        ['throw new Error("invalid ABI")', "CLRS_GUI_DEP_NATIVE_LOAD_FAILED"],
        ['export default {require:()=>({getMajorVersion:()=>4,getMinorVersion:()=>8,getMicroVersion:()=>0})}', "CLRS_GUI_DEP_GTK_TOO_OLD"]
    ]) {
        await fs.writeFile(file, source);
        await assert.rejects(probe.check({ entryUrl: pathToFileURL(file).href }, runtime), failure(code));
    }
});

test("GUI npm: npm-cli con shell false, ci/install sin scripts y precompilado sin fallback", async t => {
    const { root } = await fixture(t);
    for (const locked of [false, true]) {
        const calls = [];
        const packages = path.join(await fs.realpath(root), "fixture private packages " + locked);
        const { gtkManifest, helperManifest } = await createInstallerTree(packages);
        const adapter = { environment: {}, async run(command, args, options) {
            calls.push({ command, args, options });
            return { code: 0, stdout: JSON.stringify({ gtkManifest, helperManifest }), stderr: "" };
        } };
        await new NpmProcessAdapter(adapter, { findCli: async () => "npm-cli.js" }).install({ packages, cache: "private-cache", runtime, locked });
        assert.equal(calls[0].command, process.execPath);
        assert.equal(calls[0].args[1], locked ? "ci" : "install");
        assert.ok(calls[0].args.includes("--ignore-scripts"));
        if (!locked) {
            assert.ok(calls[0].args.includes("--package-lock-only"));
            assert.equal(calls[1].args[1], "ci");
        }
        assert.ok(calls.at(-1).args.includes("--fallback-to-build=false"));
        assert.ok(calls.at(-1).args.includes("--build-from-source=false"));
        assert.equal(calls.some(call => call.args.includes("-g")), false);
        // npm 10 en Windows se añade a sí mismo como dependencia file: con --prefix.
        for (const call of calls.slice(0, locked ? 1 : 2)) {
            assert.equal(call.options.cwd, packages);
            assert.equal(call.args.some(arg => /^--prefix(?:=|$)/u.test(arg)), false);
        }
    }
});

test("GUI npm: un lock inválido o un binario fuera del paquete impiden lanzar el instalador", async t => {
    const { root } = await fixture(t);
    const packages = path.join(await fs.realpath(root), "paquetes");
    const { gtkManifest, helperManifest } = await createInstallerTree(packages);
    const lockPath = path.join(packages, "package-lock.json");
    const goodLock = await fs.readFile(lockPath, "utf8");
    const invalid = JSON.parse(goodLock);
    invalid.packages["node_modules/@mapbox/node-pre-gyp"].resolved = "file:///otro-paquete.tgz";
    assert.equal(validPrivateGuiLock(invalid), false);
    await fs.writeFile(lockPath, JSON.stringify(invalid));
    let calls = 0;
    const addonInstaller = new NpmProcessAdapter({
        async run() {
            calls += 1;
            return { code: 0, stdout: JSON.stringify({ gtkManifest, helperManifest }) };
        }
    }, { findCli: async () => "npm-cli.js" });
    const request = { packages, cache: "cache-prueba", runtime, locked: true };
    await assert.rejects(addonInstaller.install(request));
    assert.equal(calls, 0, "Ni npm ci puede consumir un lock privado no validado.");

    await fs.writeFile(lockPath, goodLock);
    const manifest = JSON.parse(await fs.readFile(helperManifest, "utf8"));
    manifest.bin = { "node-pre-gyp": "../../../fuera.js" };
    await fs.writeFile(helperManifest, JSON.stringify(manifest));
    await assert.rejects(addonInstaller.install(request), failure("CLRS_GUI_DEP_INSTALL_FAILED"));
    assert.equal(calls, 2, "El tercer proceso (helper) nunca se lanzó.");
});

async function createInstallerTree(packages) {
    const gtkRoot = path.join(packages, "node_modules", "node-gtk");
    const helperRoot = path.join(packages, "node_modules", "@mapbox", "node-pre-gyp");
    await fs.mkdir(gtkRoot, { recursive: true });
    await fs.mkdir(path.join(helperRoot, "bin"), { recursive: true });
    const gtkManifest = path.join(gtkRoot, "package.json");
    const helperManifest = path.join(helperRoot, "package.json");
    const fixtureLock = structuredClone(lock);
    fixtureLock.packages["node_modules/node-gtk"].dependencies = { "@mapbox/node-pre-gyp": "^1.0.0" };
    fixtureLock.packages["node_modules/@mapbox/node-pre-gyp"] = { version: "1.0.11", integrity,
        resolved: "https://registry.npmjs.org/@mapbox/node-pre-gyp/-/node-pre-gyp-1.0.11.tgz" };
    await fs.writeFile(path.join(packages, "package.json"), JSON.stringify(PRIVATE_GUI_MANIFEST));
    await fs.writeFile(path.join(packages, "package-lock.json"), JSON.stringify(fixtureLock));
    await fs.writeFile(gtkManifest, JSON.stringify({ name: "node-gtk", version: "4.1.1" }));
    await fs.writeFile(helperManifest, JSON.stringify({ name: "@mapbox/node-pre-gyp", version: "1.0.11",
        bin: { "node-pre-gyp": "bin/node-pre-gyp" } }));
    await fs.writeFile(path.join(helperRoot, "bin", "node-pre-gyp"), "// prueba");
    return { gtkManifest, helperManifest };
}

test("GUI procesos: entorno sin NODE_PATH, cancelación y timeout terminan el hijo", async () => {
    assert.deepEqual(guiProcessEnvironment({ Node_Path: "x", NODE_OPTIONS: "x", PATH: "ok", HTTPS_PROXY: "proxy" }), { PATH: "ok", HTTPS_PROXY: "proxy" });
    const processes = new GuiProcessAdapter();
    const controller = new AbortController();
    const child = processes.run(process.execPath, ["-e", "setInterval(()=>{},1000)"], { signal: controller.signal });
    const rejection = assert.rejects(child, failure("CLRS_GUI_DEP_CANCELLED"));
    controller.abort(); await rejection;
    await assert.rejects(processes.run(process.execPath, ["-e", "setInterval(()=>{},1000)"], { timeoutMs: 30 }), failure("ETIMEDOUT"));
});

test("GUI npm: ausencia de npm y registry inaccesible conservan códigos sin exponer credenciales", async t => {
    let ran = false;
    const noNpm = new NpmProcessAdapter({ async run() { ran = true; } }, {
        findCli: async () => { throw new GuiDependencyError("CLRS_GUI_DEP_NPM_NOT_FOUND"); }
    });
    await assert.rejects(noNpm.install({ runtime }), failure("CLRS_GUI_DEP_NPM_NOT_FOUND"));
    assert.equal(ran, false);
    const offline = new NpmProcessAdapter({ async run() {
        return { code: 1, stderr: "ENOTFOUND https://user:private-token@example.invalid", stdout: "" };
    } }, { findCli: async () => "npm-cli.js" });
    const { root } = await fixture(t);
    await assert.rejects(offline.install({ runtime, packages: root, cache: path.join(root, "cache") }), error => {
        assert.equal(error.code, "CLRS_GUI_DEP_REGISTRY_UNAVAILABLE");
        assert.doesNotMatch(JSON.stringify(error) + error.message + error.cause.message, /private-token/u);
        return true;
    });
});

test("GUI pipeline: sólo run válido provisiona, nunca análisis/exportación; mismo emisor y runner", async () => {
    const calls = [];
    const preparation = new GuiRuntimePreparation({ dependencyManager: { async ensure() {
        calls.push("ensure"); return { entryUrl: "file:///private/entry.mjs", nodeExecutable: process.execPath, version: "4.1.1" };
    } }, getFactorySource: () => "()=>({invoke(){},waitForIdle(){},dispose(){}})" });
    const service = new CompilationService({ runtimePreparation: preparation,
        projectExporter: { async export(artifact) { assert.equal(artifact.exportProfile, "gui");
            assert.equal(artifact.guiBindingSpecifier, "node-gtk"); return artifact; } },
        fileEmitter: { async writeArtifact() { calls.push("emit"); } },
        programRunner: { async run(request) { calls.push("run"); return request; } } });
    await service.runSource("escribir 1", "p.clrs");
    assert.deepEqual(calls, ["emit", "run"]);
    calls.length = 0;
    await service.tryRunSource('incluir "clrs.lib.gui"\nBoton("b")', "p.clrs");
    await service.tryCompileSource('incluir "clrs.lib.gui"\nBoton("b", "x")', "p.clrs");
    assert.deepEqual(calls, []);
    const result = await service.runSource('incluir "clrs.lib.gui"\nBoton("b", "x")', "p.clrs");
    assert.deepEqual(calls, ["ensure", "emit", "run"]);
    assert.equal(result.execution.command, process.execPath);
    assert.match(result.artifact.outputPath, /\.mjs$/u);
    assert.deepEqual(result.artifact.requiredCapabilities, ["gui"]);
});

test("GUI pipeline: rechaza una fuente de runtime explícitamente ausente", async () => {
    let ensured = false, emitted = false;
    const service = new CompilationService({ runtimePreparation: new GuiRuntimePreparation({
        dependencyManager: { async ensure() { ensured = true; return { entryUrl: "file:///binding.mjs" }; } },
        getFactorySource: () => null
    }), fileEmitter: { async writeArtifact() { emitted = true; } } });
    const result = await service.tryRunSource('incluir "clrs.lib.gui"\nObtenerTema()', "p.clrs");
    assert.equal(ensured, true); assert.equal(emitted, false);
    assert.equal(result.errors[0].code, "CLRS_GUI_RUNTIME_NOT_READY");
});

test("GUI runner: ejecuta ESM con el Node validado y limpia temporal dentro de un workspace CommonJS", async t => {
    const { root } = await fixture(t);
    await fs.writeFile(path.join(root, "package.json"), '{"type":"commonjs"}');
    const programPath = path.join(root, "program.mjs");
    await fs.writeFile(programPath, 'import os from "node:os"; console.log(os.platform());');
    const runner = new NodeProgramRunner({ logger: { log() {}, error() {} }, stdio: ["ignore", "pipe", "pipe"], standardOutput: { write() {} } });
    const result = await runner.run({ programPath, cleanupPath: programPath, gui: true, command: process.execPath });
    assert.equal(result.ok, true);
    await assert.rejects(fs.access(programPath));
});

test("GUI runner: AbortSignal detiene el programa activo y elimina el temporal", async t => {
    const { root } = await fixture(t);
    const programPath = path.join(root, "waiting.mjs");
    await fs.writeFile(programPath, 'console.log("ready"); setInterval(()=>{},1000);');
    const controller = new AbortController();
    const runner = new NodeProgramRunner({ logger: { log() {}, error() {} }, stdio: ["ignore", "pipe", "pipe"],
        standardOutput: { write() { controller.abort(); } } });
    await assert.rejects(runner.run({ programPath, cleanupPath: programPath, gui: true,
        command: process.execPath, signal: controller.signal }), failure("CLRS_RUNTIME_EXIT_ERROR"));
    await assert.rejects(fs.access(programPath));
});

// El instalador es doble; resolución, probe, publicación y procesos hijos son reales.
// El archivo fixture no pretende ser un compilado GLib: el ensayo nativo separado
// cubre su formato real, sin convertir GTK en requisito de la suite unitaria.
async function schemaFixture(t, platform = "win32") {
    const base = await fixture(t);
    const states = [], checked = [];
    let brokenInstall = false, failFinal = false;
    base.options.inspector.inspect = async () => ({ ...runtime, platform });
    base.options.onState = state => states.push(state);
    const originalInstall = base.options.npm.install;
    base.options.npm.install = async request => {
        await originalInstall(request);
        const folder = path.join(request.packages, "share/glib-2.0/schemas");
        await fs.mkdir(folder, { recursive: true });
        await fs.writeFile(path.join(folder, "org.gtk.gtk4.Settings.FileChooser.gschema.xml"), "fixture XML");
        if (!brokenInstall) { await fs.writeFile(path.join(folder, "gschemas.compiled"), "fixture FileChooser"); }
        await fs.writeFile(path.join(request.packages, "entry.mjs"), `
            import {readFileSync, appendFileSync} from 'node:fs';
            appendFileSync(new URL('./child-pids', import.meta.url), process.pid+'\\n');
            export default { require(name) {
                if(name==='Gtk') return {getMajorVersion:()=>4,getMinorVersion:()=>10,getMicroVersion:()=>0};
                if(name!=='Gio') throw Error('Namespace inesperado');
                return {SettingsSchemaSource:{getDefault(){
                    try { if(readFileSync(new URL('./share/glib-2.0/schemas/gschemas.compiled',import.meta.url),'utf8')!=='fixture FileChooser') return null; }
                    catch {return null;}
                    return {lookup:(id,recursive)=>id==='org.gtk.gtk4.Settings.FileChooser'&&recursive?{}:null};
                }}};
            }};`);
    };
    const probe = new NodeGtkProbe(new GuiProcessAdapter());
    base.options.probe = { async check(resolved, info, options) {
        checked.push(resolved.entryUrl);
        if (failFinal && resolved.entryUrl.includes("/packages/entry.mjs")) {
            await fs.rm(new URL("./share/glib-2.0/schemas/gschemas.compiled", resolved.entryUrl), { force: true });
        }
        return probe.check(resolved, info, options);
    } };
    const manager = new NodeGtkDependencyManager(base.options);
    await manager.ensure();
    const compiled = path.join(base.root, ".runtime/packages/share/glib-2.0/schemas/gschemas.compiled");
    return { ...base, manager, compiled, states, checked,
        breakInstall() { brokenInstall = true; }, failFinal() { failFinal = true; } };
}

test("GUI GSettings: copia sin compiled es inválida y se repara una vez con probe hijo real", async t => {
    const f = await schemaFixture(t);
    await fs.rm(f.compiled); // Sólo el archivo de la copia aislada creada por esta prueba.
    f.states.length = 0; f.checked.length = 0;
    await f.manager.ensure();
    assert.equal(f.calls.filter(x => x === "ci").length, 1);
    assert.equal(f.checked.length, 3, "fallo inicial, staging y ubicación publicada");
    assert.deepEqual(f.states, ["CHECKING", "PLATFORM_READY", "BROKEN", "INSTALLING",
        "DEPENDENCIES_READY", "CHECKING", "NODE_GTK_READY", "GTK_READY", "NODE_GTK_READY", "GTK_READY", "READY"]);
    assert.equal(await fs.readFile(f.compiled, "utf8"), "fixture FileChooser");
    const pids = (await fs.readFile(path.join(f.root, ".runtime/packages/child-pids"), "utf8")).trim().split(/\s+/).map(Number);
    assert.equal(new Set(pids).size, 2); assert.ok(pids.every(pid => pid !== process.pid));
    for (const name of ["staging", "locks"]) { assert.deepEqual(await fs.readdir(path.join(f.root, ".runtime", name)), []); }
});

test("GUI GSettings: reparación sin schema falla una vez, no publica ni deja locks", async t => {
    const f = await schemaFixture(t);
    await fs.writeFile(path.join(f.root, ".runtime/packages/marker"), "anterior");
    await fs.rm(f.compiled); f.breakInstall(); f.states.length = 0;
    await assert.rejects(f.manager.ensure(), error => {
        assert.equal(error.code, "CLRS_GUI_DEP_GTK_RESOURCES_UNAVAILABLE");
        assert.match(error.message, /recursos de configuración/); assert.doesNotMatch(error.message, /Instala GTK|FileChooser/);
        return true;
    });
    assert.equal(f.calls.filter(x => x === "ci").length, 1);
    assert.equal(f.states.includes("READY"), false);
    assert.equal(await fs.readFile(path.join(f.root, ".runtime/packages/marker"), "utf8"), "anterior");
    for (const name of ["staging", "locks"]) { assert.deepEqual(await fs.readdir(path.join(f.root, ".runtime", name)), []); }
});

test("GUI GSettings: falla revalidación definitiva y restaura instalación anterior", async t => {
    const f = await schemaFixture(t);
    // Invalida sólo el manifest para solicitar reparación; el runtime anterior es válido.
    await fs.writeFile(path.join(f.root, ".runtime/packages/package.json"), "{}");
    f.failFinal(); f.states.length = 0;
    await assert.rejects(f.manager.ensure(), failure("CLRS_GUI_DEP_GTK_RESOURCES_UNAVAILABLE"));
    assert.equal(f.states.includes("READY"), false);
    assert.equal(await fs.readFile(f.compiled, "utf8"), "fixture FileChooser");
    for (const name of ["staging", "locks"]) { assert.deepEqual(await fs.readdir(path.join(f.root, ".runtime", name)), []); }
});

for (const platform of ["linux", "darwin"]) {
    test(`GUI GSettings: GTK externo incompleto en ${platform} no provoca reinstalación npm`, async t => {
        const f = await schemaFixture(t, platform);
        await fs.rm(f.compiled);
        await assert.rejects(f.manager.ensure(), failure("CLRS_GUI_DEP_GTK_RESOURCES_UNAVAILABLE"));
        assert.equal(f.calls.includes("ci"), false);
        assert.equal(f.calls.filter(x => x === "install").length, 1);
        assert.notEqual(f.manager.state, "READY");
    });
}
