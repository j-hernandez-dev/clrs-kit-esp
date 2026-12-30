import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { VSCodeDebugHost } from "../extension/adapters/VSCodeDebugHost.js";
import { DebugCommandController } from "../extension/controllers/DebugCommandController.js";
import { CLRSDebugAdapterFactory } from "../extension/debug/CLRSDebugAdapterFactory.js";
import { CLRSDebugConfigurationProvider } from "../extension/debug/CLRSDebugConfigurationProvider.js";
import { createWorkspaceCapabilities } from "../extension/security/WorkspaceCapabilities.js";
import { createSdkDouble, INSTALLED_SDK } from "./support/SdkDouble.js";
import { trustedTestCapabilities } from "./support/trusted-workspace.js";

/** Cómo empieza una sesión de depuración. Lo que ocurre después es cosa de VS Code y de `clrs dap`. */

const ROOT = path.resolve("/p");
const PROGRAM = path.join(ROOT, "main.clrs");
const FOLDER = { uri: { fsPath: ROOT } };

function createProvider({ capabilities = trustedTestCapabilities, document = { filePath: PROGRAM }, find } = {}) {
    const tested = [], errors = [], explained = [];
    const { sdk } = createSdkDouble({ find, explain: error => explained.push(error) });
    const provider = new CLRSDebugConfigurationProvider({
        capabilities, sdk, debugType: "clrs", debugName: "Depurar programa CLRS",
        host: { getActiveDocument: () => document, getProgramFolder: program => path.dirname(program) },
        presenter: { error: message => errors.push(message) },
        debugTests: async (...args) => { tested.push(args); }
    });

    return { provider, tested, errors, explained };
}

test("sin launch.json se depura el archivo activo, desde su carpeta", async () => {
    const { provider, errors } = createProvider();
    const base = { type: "clrs", request: "launch", name: "Depurar programa CLRS" };

    assert.deepEqual(provider.provideDebugConfigurations(), [{ ...base, program: "${file}", stopOnEntry: true }]);
    assert.deepEqual(await provider.resolveDebugConfiguration(undefined, {}), { ...base, program: PROGRAM, cwd: ROOT, stopOnEntry: true });
    // Lo que se escribe en launch.json vale.
    const own = { program: "${file}", name: "Prueba", stopOnEntry: false, cwd: "/otra", noDebug: true };
    assert.deepEqual(await provider.resolveDebugConfiguration(undefined, own), { ...base, ...own, program: PROGRAM });

    assert.equal(await provider.resolveDebugConfiguration(undefined, { program: "/p/a.js" }), undefined);
    assert.match(errors[0], /archivo CLRS válido/u);
});

test("launch.json admite rutas relativas y variables, y las pruebas siguen su propio camino", async () => {
    const { provider, tested, errors } = createProvider();
    const tests = path.join(ROOT, "a.prueba.clrs");

    assert.equal((await provider.resolveDebugConfigurationWithSubstitutedVariables(FOLDER, { program: "sub/otro.clrs" })).program, path.join(ROOT, "sub", "otro.clrs"));
    // Antes de sustituir las variables todavía no se sabe qué archivo es.
    for (const program of ["${workspaceFolder}/a.prueba.clrs", "${input:programa}"]) {
        assert.equal((await provider.resolveDebugConfiguration(FOLDER, { program })).program, program);
    }
    assert.deepEqual([tested, errors], [[], []]);

    // F5 en un archivo de pruebas las depura desde el panel, que ya trae su sesión.
    await provider.resolveDebugConfigurationWithSubstitutedVariables(FOLDER, { program: "a.prueba.clrs" });
    await provider.resolveDebugConfiguration(FOLDER, { program: tests, noDebug: true });
    assert.deepEqual(tested, [true, false].map(isDebugging => [tests, { isDebugging }]));

    // Si nadie lo dice, una prueba se detiene al empezar sólo cuando ningún punto la detendría: lo decide el SDK.
    const own = await provider.resolveDebugConfiguration(FOLDER, { program: tests, __clrsRun: "1" });
    assert.deepEqual([own.program, "stopOnEntry" in own, tested.length], [tests, false, 2]);
});

test("sin confianza o sin CLRS SDK no se empieza, y se dice por qué", async () => {
    const restricted = createProvider({ capabilities: createWorkspaceCapabilities({ isTrusted: false }) });

    assert.deepEqual(restricted.provider.provideDebugConfigurations(), []);
    assert.equal(await restricted.provider.resolveDebugConfiguration(FOLDER, {}), undefined);
    assert.match(restricted.errors[0], /modo restringido no permite depurar/u);

    const error = new Error("Falta.");
    const missing = createProvider({ find: () => { throw error; } });

    assert.equal(await missing.provider.resolveDebugConfiguration(FOLDER, {}), undefined);
    assert.deepEqual([missing.explained, missing.errors], [[error], []]);
});

test("quien depura es clrs dap, abierto desde la carpeta del SDK", async () => {
    class DebugAdapterExecutable { constructor(...values) { this.values = values; } }

    const factory = new CLRSDebugAdapterFactory({ vscodeApi: { DebugAdapterExecutable }, sdk: createSdkDouble().sdk });

    assert.deepEqual((await factory.createDebugAdapterDescriptor()).values, [INSTALLED_SDK.command, ["dap"], { cwd: INSTALLED_SDK.folder }]);
});

test("el comando guarda el documento y pide una sesión, o depura sus pruebas", async () => {
    const saved = [], requested = [], tested = [];
    const document = { filePath: PROGRAM, version: 9, save: async () => { saved.push(document.filePath); return true; } };
    const controller = new DebugCommandController({
        capabilities: trustedTestCapabilities, debugType: "clrs", debugName: "Depurar programa CLRS",
        host: {
            getActiveDocument: () => document, getWorkspaceFolder: () => FOLDER,
            startDebugging: async (...request) => { requested.push(request); return true; }
        },
        debugTests: async filePath => { tested.push(filePath); },
        presenter: { present() {}, info() {} }
    });

    assert.equal((await controller.startDebugging()).ok, true);
    assert.deepEqual(requested, [[FOLDER, { type: "clrs", request: "launch", name: "Depurar programa CLRS", program: PROGRAM, stopOnEntry: true }]]);
    document.filePath = path.join(ROOT, "a.prueba.clrs");
    assert.equal((await controller.startDebugging()).ok, true);
    assert.deepEqual([tested, requested.length, saved.length], [[document.filePath], 1, 2]);
});

test("los archivos que usa un programa parten de la carpeta abierta o, si no hay ninguna, de la suya", () => {
    const folderOf = folder => new VSCodeDebugHost({
        Uri: { file: fsPath => ({ fsPath }) }, workspace: { getWorkspaceFolder: () => folder }
    }, null).getProgramFolder(path.join(ROOT, "sub", "a.clrs"));

    assert.deepEqual([folderOf(FOLDER), folderOf(undefined)], [ROOT, path.join(ROOT, "sub")]);
});

test("el manifiesto admite puntos de interrupción en los archivos CLRS", () => {
    const { breakpoints, debuggers: [{ configurationAttributes }] } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).contributes;

    assert.deepEqual(breakpoints, [{ language: "clrs-es" }]);
    assert.equal(configurationAttributes.launch.properties.stopOnEntry.default, true);
});
