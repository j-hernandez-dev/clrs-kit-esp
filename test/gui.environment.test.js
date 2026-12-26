import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { probeGuiEnvironment, guiEnvironmentMessage, decodeGuiProbeResult, checkGuiRuntimeCompatibility,
    checkGuiEnvironmentIsolated } from "../src/runtime/gui/GuiEnvironmentProbe.js";
import { GUI_ERROR_MESSAGES } from "../src/standard-library/gui/GuiErrors.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";

const analyze = source => { const ast = parseSource(source).ast; return { ast, semanticModel: new SemanticAnalyzer().analyze(ast) }; };
function nativeDouble() {
    const calls = [];
    const Gtk = new Proxy({ getMajorVersion: () => 4, getMinorVersion: () => 10, getMicroVersion: () => 0 }, {
        get(target, name) { assert.ok(Object.hasOwn(target, name), String(name)); return target[name]; }
    });
    const load = async () => { calls.push("load"); return { default: { require(name) {
        calls.push(name);
        if (name === "Gio") { return { SettingsSchemaSource: { getDefault: () => ({ lookup(id, recursive) {
            assert.equal(id, "org.gtk.gtk4.Settings.FileChooser"); assert.equal(recursive, true); return {};
        } }) } }; }
        assert.equal(name, "Gtk"); return Gtk;
    } } }; };
    return { Gtk, load, calls };
}

test("GUI entorno: sin GUI no carga nada; GUI comprueba binding, versión GTK y GSettings", async () => {
    const fake = nativeDouble();
    assert.equal((await probeGuiEnvironment("binding", [], fake.load)).ok, true);
    assert.deepEqual(fake.calls, []);
    assert.equal((await checkGuiEnvironmentIsolated("inexistente", [], GUI_ERROR_MESSAGES)).ok, true);
    assert.equal((await probeGuiEnvironment("binding", ["gui"], fake.load)).ok, true);
    assert.deepEqual(fake.calls, ["load", "Gtk", "Gio"]);
});

test("GUI entorno: el proyecto exportado rechaza Node o plataforma fuera del contrato antes del addon", async () => {
    for (const runtime of [{ versions: { node: "20.0.0" }, platform: "win32", arch: "x64" },
        { versions: { node: "24.1.0" }, platform: "freebsd", arch: "x64" }, { versions: {}, platform: "linux", arch: "x64" },
        { versions: { node: "24.1.0" }, platform: "linux", arch: "ia32" }]) {
        assert.deepEqual(checkGuiRuntimeCompatibility(runtime), {
            ok: false, code: "CLRS_GUI_DEP_NODE_UNSUPPORTED", phase: "node",
            detail: `Node ${runtime.versions.node ?? "desconocido"} / ${runtime.platform} / ${runtime.arch}`
        });
    }
    assert.deepEqual(checkGuiRuntimeCompatibility({ versions: { node: "24.1.0" }, platform: "win32", arch: "x64" }), { ok: true });
});

test("GUI entorno: distingue binding, GTK ausente, GTK antiguo y terminación nativa", async () => {
    const fake = nativeDouble();
    assert.equal((await probeGuiEnvironment("binding", ["gui"], async () => { throw new Error("ABI"); })).code, "CLRS_GUI_DEP_NATIVE_LOAD_FAILED");
    assert.equal((await probeGuiEnvironment("binding", ["gui"], async () => ({ require() { throw new Error("typelib"); } }))).code, "CLRS_GUI_DEP_GTK_NOT_FOUND");
    fake.Gtk.getMinorVersion = () => 8;
    assert.equal((await probeGuiEnvironment("binding", ["gui"], fake.load)).code, "CLRS_GUI_DEP_GTK_TOO_OLD");
    assert.equal(decodeGuiProbeResult({ code: 134, stdout: '{"phase":"gtk"}', stderr: "private" }).code, "CLRS_GUI_DEP_GTK_NOT_FOUND");
});

test("GUI diagnósticos: la falta de GTK se orienta según el sistema", () => {
    const message = platform => guiEnvironmentMessage("CLRS_GUI_DEP_GTK_NOT_FOUND", GUI_ERROR_MESSAGES, platform);
    assert.match(message("win32"), /empaquetadas/); assert.doesNotMatch(message("win32"), /Instala GTK/);
    assert.match(message("linux"), /gestor de paquetes de tu distribución/);
    assert.match(message("darwin"), /macOS/);
});

test("GUI GSettings: fuente nula, ID ausente, excepción y terminación son errores de recursos", async () => {
    for (const source of [null, { lookup: () => null }, { lookup() { throw new Error("privado"); } }]) {
        const fake = nativeDouble();
        const result = await probeGuiEnvironment("binding", ["gui"], async () => ({ require(name) {
            return name === "Gtk" ? fake.Gtk : { SettingsSchemaSource: { getDefault: () => source } };
        } }));
        assert.equal(result.code, "CLRS_GUI_DEP_GTK_RESOURCES_UNAVAILABLE");
        assert.equal(result.phase, "schemas");
    }
    assert.equal(decodeGuiProbeResult({ code: 134, stdout: '{"phase":"schemas"}', stderr: "native" }).code,
        "CLRS_GUI_DEP_GTK_RESOURCES_UNAVAILABLE");
    const message = platform => guiEnvironmentMessage("CLRS_GUI_DEP_GTK_RESOURCES_UNAVAILABLE", GUI_ERROR_MESSAGES, platform);
    assert.match(message("win32"), /distribución privada/);
    for (const platform of ["linux", "darwin"]) {
        assert.doesNotMatch(message(platform), /distribución privada|CLRS intentará|MSVC/);
    }
});

test("GUI Windows: probe configura sólo su entorno privado y no acepta rutas externas heredadas", { skip: process.platform !== "win32" }, async t => {
    const root = await mkdtemp(path.join(tmpdir(), "clrs-schema-env-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const lib = path.join(root, "lib");
    const bundle = path.join(lib, "binding", `node-v${process.versions.modules}-win32-${process.arch}`);
    const share = path.join(bundle, "share");
    await mkdir(path.join(bundle, "girepository-1.0"), { recursive: true });
    const entry = path.join(lib, "index.mjs");
    await writeFile(entry, `import assert from 'node:assert/strict';
        assert.equal(process.env.XDG_DATA_DIRS, ${JSON.stringify(share)});
        assert.equal(process.env.GSETTINGS_SCHEMA_DIR, ${JSON.stringify(path.join(share, "glib-2.0/schemas"))});
        export default {require(name) {return name==='Gtk'
            ? {getMajorVersion:()=>4,getMinorVersion:()=>10,getMicroVersion:()=>0}
            : {SettingsSchemaSource:{getDefault:()=>({lookup:()=>({})})}}}};`);
    const { pathToFileURL } = await import("node:url");
    const { guiProbeSource } = await import("../src/runtime/gui/GuiEnvironmentProbe.js");
    const before = { schema: process.env.GSETTINGS_SCHEMA_DIR, xdg: process.env.XDG_DATA_DIRS };
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", guiProbeSource(pathToFileURL(entry).href, ["gui"])], {
        env: { ...process.env, GSETTINGS_SCHEMA_DIR: "external-schema", XDG_DATA_DIRS: "external-data" },
        encoding: "utf8", windowsHide: true, timeout: 60_000
    });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(decodeGuiProbeResult(child).ok, true);
    assert.deepEqual({ schema: process.env.GSETTINGS_SCHEMA_DIR, xdg: process.env.XDG_DATA_DIRS }, before);
});

test("GUI preparación: sólo provisiona npm y GTK sin comprobaciones adicionales", async () => {
    const calls = [];
    const preparation = new GuiRuntimePreparation({ dependencyManager: {
        async ensure() { calls.push("ensure"); return { entryUrl: "file:///binding.js" }; },
        async checkCapabilities() { assert.fail("No debe comprobar otras capacidades"); }
    }, getFactorySource: () => "factory" });
    await preparation.prepare(analyze("escribir 1")); assert.deepEqual(calls, []);
    await preparation.prepare(analyze('incluir "clrs.lib.gui"\nBoton("b","x")')); assert.deepEqual(calls, ["ensure"]);
});

test("GUI ejecución: el programa no repite la comprobación de quien lo lanza, y si no puede cargar GTK explica por qué", async t => {
    const root = await mkdtemp(path.join(tmpdir(), "clrs-run-environment-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binding = path.join(root, "gtk.mjs"), log = path.join(root, "log.txt"), program = path.join(root, "programa.mjs");
    const run = async (specifier, source) => {
        await writeFile(log, "");
        await writeFile(binding, `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(log)}, "carga ");\n${source}`);
        const { generatedCode } = new JavaScriptGenerator().generate(analyze('incluir "clrs.lib.gui"\nescribir ObtenerModoTema()').ast,
            { runtimeContext: { gui: { moduleUrl: specifier, factorySource: getGuiRuntimeFactorySource() } } });
        await writeFile(program, generatedCode);
        const result = spawnSync(process.execPath, [program], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 60_000 });
        return { ...result, loads: (await readFile(log, "utf8")).trim().split(" ").length };
    };
    const url = pathToFileURL(binding).href;
    const working = await run(url, `export { default } from ${JSON.stringify(new URL("./fixtures/gui/binding-events-stub.mjs", import.meta.url).href)};`);
    assert.deepEqual([working.status, working.stdout.trim(), working.loads], [0, "sistema", 1], working.stderr);
    const broken = await run(url, 'throw new Error("private native detail");');
    assert.equal(broken.status, 70, broken.stderr);
    assert.match(broken.stderr, /CLRS_GUI_DEP_NATIVE_LOAD_FAILED/u);
    assert.doesNotMatch(broken.stderr, /private native|at file:|node:internal/u);
});

test("GUI exportada: la falta de GTK sale por stderr sin VS Code, y node-gtk es la única dependencia", async t => {
    const root = await mkdtemp(path.join(tmpdir(), "clrs-export-environment-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(path.join(root, "package.json"), JSON.stringify({ private: true, type: "module", scripts: { start: "node programa.js" }, dependencies: { "node-gtk": "4.1.1" } }));
    const dependency = path.join(root, "node_modules/node-gtk"); await mkdir(dependency, { recursive: true });
    await writeFile(path.join(dependency, "package.json"), '{"name":"node-gtk","version":"4.1.1","type":"module","exports":"./index.js"}');
    await writeFile(path.join(dependency, "index.js"), 'export default {require(){throw new Error("private GTK typelib")}}');
    const generated = new JavaScriptGenerator().generate(analyze('incluir "clrs.lib.gui"\nBoton("b","x")').ast, { runtimeContext: { gui: { moduleUrl: "node-gtk", factorySource: getGuiRuntimeFactorySource() } } }).generatedCode;
    await writeFile(path.join(root, "programa.js"), generated);
    const result = spawnSync(process.execPath, ["programa.js"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 60_000 });
    assert.equal(result.status, 70, result.stderr); assert.match(result.stderr, /CLRS_GUI_DEP_GTK_NOT_FOUND/);
    assert.doesNotMatch(result.stderr, /private GTK|at probeGuiEnvironment|UnhandledPromise/);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).dependencies, { "node-gtk": "4.1.1" });
});
