import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { CompilationArtifact } from "../src/compiler/CompilationArtifact.js";
import { CliJavaScriptProjectExporter } from "../src/compiler/export/CliJavaScriptProjectExporter.js";
import { validCliJavaScriptProjectLock } from "../src/compiler/export/CliJavaScriptProjectValidator.js";
import { JavaScriptExportError } from "../src/compiler/export/JavaScriptExportError.js";
import { JavaScriptProjectTransaction } from "../src/compiler/export/JavaScriptProjectTransaction.js";
import { createCliJavaScriptProjectDescriptor,
    validCliJavaScriptProjectManifest } from "../src/compiler/export/JavaScriptProjectDescriptor.js";

const strongIntegrity = `sha512-${Buffer.alloc(64, 2).toString("base64")}`;

test("exportación CLI: publica atómicamente JS, manifest y lock como una sola unidad", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "Punto Venta.clrs");
    const observed = [];
    const exporter = new CliJavaScriptProjectExporter({ lockGenerator: {
        async generate({ cwd, signal }) {
            assert.equal(signal?.aborted, false);
            observed.push((await fs.readdir(cwd)).sort());
            const manifest = JSON.parse(await fs.readFile(path.join(cwd, "package.json"), "utf8"));
            await fs.writeFile(path.join(cwd, "package-lock.json"), JSON.stringify(lockDouble(manifest)));
        }
    } });
    const input = artifact(sourcePath, "console.log('venta');\n");
    const result = await exporter.export(input, { signal: new AbortController().signal });
    const descriptor = createCliJavaScriptProjectDescriptor(sourcePath);

    assert.deepEqual(observed, [["package.json", "punto-venta.js"]]);
    assert.equal(result.kind, "node-project");
    assert.equal(result.exportProfile, "cli");
    assert.equal(result.projectDirectory, descriptor.projectDirectory);
    assert.equal(result.outputPath, descriptor.entryPath);
    assert.equal(result.backupPath, undefined);
    assert.deepEqual((await fs.readdir(result.projectDirectory)).sort(),
        ["package-lock.json", "package.json", "punto-venta.js"]);
    assert.equal(await fs.readFile(result.outputPath, "utf8"), input.generatedCode);
    const manifest = JSON.parse(await fs.readFile(path.join(result.projectDirectory, "package.json"), "utf8"));
    const lock = JSON.parse(await fs.readFile(path.join(result.projectDirectory, "package-lock.json"), "utf8"));
    assert.equal(validCliJavaScriptProjectManifest(manifest, descriptor), true);
    assert.equal(validCliJavaScriptProjectLock(lock, manifest), true);
    assert.equal(Object.isFrozen(result), true);
    assert.equal(Object.isFrozen(result.files), true);
    for (const absent of ["node_modules", "dist", "bootstrap.cjs", "prepare-packable.cjs",
        "punto-venta.packable.js"]) {
        await assert.rejects(fs.access(path.join(result.projectDirectory, absent)), error => error.code === "ENOENT");
    }
});

test("exportación CLI: reemplaza el proyecto completo y conserva intacto el anterior", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "Inventario.clrs");
    const exporter = new CliJavaScriptProjectExporter({ lockGenerator: deterministicLock });
    const first = await exporter.export(artifact(sourcePath, "console.log('anterior');\n"));
    await fs.writeFile(path.join(first.projectDirectory, "nota-personal.txt"), "conservar", "utf8");

    const second = await exporter.export(artifact(sourcePath, "console.log('actual');\n"));
    assert.match(path.basename(second.backupPath), /^\.inventario\.backup-/u);
    assert.equal(await fs.readFile(second.outputPath, "utf8"), "console.log('actual');\n");
    assert.equal(await fs.readFile(path.join(second.backupPath, "inventario.js"), "utf8"),
        "console.log('anterior');\n");
    assert.equal(await fs.readFile(path.join(second.backupPath, "nota-personal.txt"), "utf8"), "conservar");
    assert.deepEqual((await fs.readdir(second.projectDirectory)).sort(),
        ["inventario.js", "package-lock.json", "package.json"]);
});

test("exportación CLI: npm fallido, lock inválido y cancelación no publican parciales", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "Transacción.clrs");
    const baseline = await new CliJavaScriptProjectExporter({ lockGenerator: deterministicLock })
        .export(artifact(sourcePath, "console.log('válido');\n"));
    const expected = await fs.readFile(baseline.outputPath, "utf8");
    const scenarios = [
        ["CLRS_JS_EXPORT_LOCK_FAILED", () => ({ async generate() {
            throw new JavaScriptExportError("LOCK_FAILED");
        } })],
        ["CLRS_JS_EXPORT_LOCK_INVALID", () => ({ async generate({ cwd }) {
            await fs.writeFile(path.join(cwd, "package-lock.json"), "{}");
        } })],
        ["CLRS_JS_EXPORT_CANCELLED", controller => ({ async generate({ cwd }) {
            await deterministicLock.generate({ cwd });
            controller.abort();
        } })]
    ];

    for (const [code, createLockGenerator] of scenarios) {
        const controller = new AbortController();
        const exporter = new CliJavaScriptProjectExporter({ lockGenerator: createLockGenerator(controller) });
        await assert.rejects(exporter.export(artifact(sourcePath, "console.log('inválido');\n"), {
            signal: controller.signal
        }), error => error.code === code);
        assert.equal(await fs.readFile(baseline.outputPath, "utf8"), expected);
        const appEntries = await fs.readdir(path.join(root, "app"));
        assert.deepEqual(appEntries, ["transaccion"]);
    }
});

test("exportación CLI: rechaza temporales y cualquier contaminación GUI antes del staging", async () => {
    const exporter = new CliJavaScriptProjectExporter({ lockGenerator: {
        async generate() { assert.fail("Un perfil inválido no genera lock."); }
    } });
    for (const input of [
        artifact("programa.clrs", "", { requiredCapabilities: ["gui"] }),
        artifact("programa.clrs", "", { guiBindingSpecifier: "node-gtk" }),
        artifact("programa.clrs", "", { runtimeNodeCommand: "private-node" }),
        new CompilationArtifact({ ast: null, sourcePath: "programa.clrs", temporary: false,
            exportProject: true, exportProfile: "gui", userCode: "", generatedCode: "",
            requiredCapabilities: ["gui"], guiBindingSpecifier: "node-gtk" })
    ]) {
        await assert.rejects(exporter.export(input), error => error.code === "CLRS_JS_EXPORT_PRIVATE_PATH_LEAK");
    }
});

test("exportación CLI: una cancelación entre respaldo y commit restaura el proyecto íntegro", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "programa.clrs");
    const first = await new CliJavaScriptProjectExporter({ lockGenerator: deterministicLock })
        .export(artifact(sourcePath, "anterior\n"));
    const target = await fs.realpath(first.projectDirectory);
    const previousNotes = path.join(target, "notas.txt");
    await fs.writeFile(previousNotes, "datos anteriores");
    const cancel = new AbortController();
    let offeredStage = false;
    const fileSystem = { ...fs, async rename(from, to) {
        await fs.rename(from, to);
        if (from === target) { cancel.abort(); }
        if (path.basename(from).includes(".stage-")) { offeredStage = true; }
    } };
    const exporter = new CliJavaScriptProjectExporter({ fs: fileSystem, lockGenerator: deterministicLock });
    await assert.rejects(exporter.export(artifact(sourcePath, "nuevo\n"), { signal: cancel.signal }),
        { code: "CLRS_JS_EXPORT_CANCELLED" });
    assert.equal(offeredStage, false);
    assert.equal(await fs.readFile(first.outputPath, "utf8"), "anterior\n");
    assert.equal(await fs.readFile(previousNotes, "utf8"), "datos anteriores");
    assert.deepEqual(await fs.readdir(path.dirname(target)), ["programa"]);
});

test("exportación: el destino siempre deriva de la identidad de la fuente y recibe sólo archivos propios", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "programa.clrs");
    const input = artifact(sourcePath, "programa");
    const descriptor = createCliJavaScriptProjectDescriptor(sourcePath);
    const files = [descriptor.entryFile, "package.json", "package-lock.json"];
    const publication = new JavaScriptProjectTransaction({
        acquireLock() { assert.fail("No tomar cerrojo para un destino inválido."); }
    });
    for (const [modifiedDescriptor, modifiedFiles] of [
        [{ ...descriptor, name: "../otro" }, files],
        [{ ...descriptor, projectDirectory: path.join(root, "otro") }, files],
        [{ ...descriptor, entryPath: path.join(root, "programa.js") }, files],
        [descriptor, [...files, ".."]],
        [descriptor, [...files, "archivo.json:otro"]]
    ]) {
        await assert.rejects(publication.publish({ artifact: input, descriptor: modifiedDescriptor, files: modifiedFiles,
            writeStage() { assert.fail("No escribir destinos inválidos."); }, validateStage() {} }),
        { code: "CLRS_JS_EXPORT_INVALID_TARGET" });
    }
    assert.deepEqual(await fs.readdir(root), []);
});

test("exportación: no reemplaza un staging que perdió la identidad de su directorio", async t => {
    const root = await workspace(t);
    const sourcePath = path.join(root, "programa.clrs");
    const first = await new CliJavaScriptProjectExporter({ lockGenerator: deterministicLock })
        .export(artifact(sourcePath, "anterior"));
    let movedStage, replacement;
    const exporter = new CliJavaScriptProjectExporter({ lockGenerator: { async generate(request) {
        await deterministicLock.generate(request);
        const stage = request.cwd;
        movedStage = stage + ".original";
        await fs.rename(stage, movedStage);
        await fs.mkdir(stage);
        replacement = path.join(stage, "conservar.txt");
        await fs.writeFile(replacement, "no pertenece al publicador");
    } } });
    await assert.rejects(exporter.export(artifact(sourcePath, "nuevo")), { code: "CLRS_JS_EXPORT_INVALID_TARGET" });
    assert.equal(await fs.readFile(first.outputPath, "utf8"), "anterior");
    assert.equal(await fs.readFile(replacement, "utf8"), "no pertenece al publicador");
    assert.equal(await fs.readFile(path.join(movedStage, "programa.js"), "utf8"), "nuevo");
    assert.ok((await fs.readdir(path.dirname(first.projectDirectory))).every(name => !name.endsWith(".export.lock")));
});

function artifact(sourcePath, generatedCode, extra = {}) {
    return new CompilationArtifact({ ast: null, sourcePath, temporary: false, exportProject: true,
        exportProfile: "cli", userCode: generatedCode, generatedCode, requiredCapabilities: [], ...extra });
}

function lockDouble(manifest) {
    return { name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true, packages: {
        "": { name: manifest.name, version: manifest.version,
            devDependencies: { ...manifest.devDependencies }, engines: { ...manifest.engines },
            bin: { [manifest.name]: manifest.bin.replace(/^\.\//u, "") } },
        "node_modules/@yao-pkg/pkg": { version: "6.22.0",
            resolved: "https://registry.npmjs.org/@yao-pkg/pkg/-/pkg-6.22.0.tgz",
            integrity: strongIntegrity, dev: true }
    } };
}

const deterministicLock = { async generate({ cwd }) {
    const manifest = JSON.parse(await fs.readFile(path.join(cwd, "package.json"), "utf8"));
    await fs.writeFile(path.join(cwd, "package-lock.json"), JSON.stringify(lockDouble(manifest)));
} };

async function workspace(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "clrs cli transaction José # "));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    return root;
}
