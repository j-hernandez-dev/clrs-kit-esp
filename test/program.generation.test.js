import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { VSCodeCodeHost } from "../extension/adapters/VSCodeCodeHost.js";
import { GenerationController } from "../extension/controllers/GenerationController.js";
import { generate, Product } from "../extension/sdk/SdkGeneration.js";
import { createWorkspaceCapabilities } from "../extension/security/WorkspaceCapabilities.js";
import { SDK } from "./support/InstalledSdk.js";
import { createSdkDouble, INSTALLED_SDK } from "./support/SdkDouble.js";
import { trustedTestCapabilities } from "./support/trusted-workspace.js";

const EXECUTABLE = process.platform === "win32" ? "suma.exe" : "suma";

/** Una carpeta con lo que una terminal trataría de forma especial. */
async function inFolder(files, use) {
    const folder = await mkdtemp(path.join(os.tmpdir(), "clrs año $nuevo & (1) "));

    try {
        for (const [name, content] of Object.entries(files)) { await writeFile(path.join(folder, name), content); }
        await use(folder);
    } finally { await rm(folder, { recursive: true, force: true }); }
}

test("el archivo compilado y el ejecutable quedan junto al programa, y funcionan", async () => {
    await inFolder({ "suma.clrs": "escribir 2 + 3\n" }, async folder => {
        const filePath = path.join(folder, "suma.clrs");
        const compiled = await generate(SDK, { product: Product.COMPILED, filePath });
        const executable = await generate(SDK, { product: Product.EXECUTABLE, filePath });

        assert.deepEqual([compiled.filePath, executable.filePath], ["suma.clrsb", EXECUTABLE].map(name => path.join(folder, name)));
        assert.match(compiled.size, /^\d+ bytes$/u);
        assert.match(executable.size, /^[\d.]+ MB$/u);
        assert.deepEqual([compiled.notes, executable.notes], [[], []]);
        assert.deepEqual((await readdir(folder)).toSorted(), ["suma.clrs", "suma.clrsb", EXECUTABLE].toSorted());
        assert.equal(execFileSync(executable.filePath, { encoding: "utf8" }).trim(), "5");
        assert.match(execFileSync(SDK.command, [compiled.filePath], { encoding: "utf8" }), /^5$/mu);
        // Se puede repetir: sustituye al anterior. No con el ejecutable, que Windows puede retener un momento después de cerrarse.
        assert.equal((await generate(SDK, { product: Product.COMPILED, filePath })).filePath, compiled.filePath);
    });
});

test("si el programa tiene un error, dice cuál y no crea nada", async () => {
    const files = { "mal.clrs": "escribir \"hola\n", "suma.prueba.clrs": "incluir \"clrs.lib.tst\"\nProbarA()\n    Afirmar(VERDAD)\n" };

    await inFolder(files, async folder => {
        const fail = async (name, product) => {
            try {
                await generate(SDK, { product, filePath: path.join(folder, name) });
            } catch (error) { return error.message; }
            return null;
        };

        assert.equal(await fail("mal.clrs", Product.EXECUTABLE),
            "Error léxico en mal.clrs. Falta cerrar la cadena con comillas dobles en la misma línea. Línea 1, columna 10.");
        assert.match(await fail("suma.prueba.clrs", Product.COMPILED), /es un archivo de pruebas/u);
        assert.deepEqual((await readdir(folder)).toSorted(), Object.keys(files).toSorted());
    });
});

test("lo que dice del icono se cuenta, y un fallo sin explicación, también", async () => {
    const answer = (error, output, complaint = "") => generate(INSTALLED_SDK, {
        product: Product.EXECUTABLE, filePath: "/p/juego.clrs", run: (command, order, { cwd }, done) => {
            assert.deepEqual([command, order, cwd], [INSTALLED_SDK.command, ["exportar", "/p/juego.clrs"], "/p"]);
            done(error, output, complaint);
        }
    });
    const { size, notes } = await answer(null, "✓ Se creó juego (17 MB).\n  Funciona en Linux.\n  El icono de sus ventanas es logo.png, y lo lleva dentro.\n");

    assert.deepEqual([size, notes], ["17 MB", ["El icono de sus ventanas es logo.png, y lo lleva dentro."]]);
    await assert.rejects(answer(new Error("ENOENT"), ""), { message: "CLRS SDK no pudo crear el archivo." });
});

/** El controlador, con un programa abierto y todo lo que se le dice a la persona. */
function createController({ document = { filePath: "/p/suma.clrs", save: async () => true }, button, fail, capabilities = trustedTestCapabilities, ...sdk } = {}) {
    const seen = { titles: [], asked: [], told: [], failures: [], revealed: [] };
    const controller = new GenerationController({
        ...createSdkDouble(sdk), capabilities,
        host: {
            getActiveDocument: () => document,
            showProgress: (title, run) => { seen.titles.push(title); return run(); },
            revealFile: async filePath => { seen.revealed.push(filePath); }
        },
        presenter: {
            info: async (message, ...buttons) => { seen.told.push([message, ...buttons]); return button; },
            present: result => { seen.failures.push(...result.errors.map(({ message }) => message)); return result; }
        },
        generate: async (installed, request) => {
            seen.asked.push([installed, request]);
            if (fail) { throw fail; }
            return { filePath: "/p/suma.exe", size: "1.8 MB", notes: ["Su icono es logo.png, y lo lleva dentro."] };
        }
    });

    return { controller, seen };
}

test("al terminar dice qué creó y ofrece verlo en su carpeta", async () => {
    const { controller, seen } = createController({ button: "Mostrar en la carpeta" });
    const result = await controller.generate(Product.EXECUTABLE);

    await new Promise(setImmediate);
    assert.deepEqual(result.value, { filePath: "/p/suma.exe" });
    assert.deepEqual(seen.asked, [[INSTALLED_SDK, { product: "exportar", filePath: "/p/suma.clrs" }]]);
    assert.deepEqual(seen.titles, ["Creando el ejecutable de suma.clrs…"]);
    assert.deepEqual(seen.told, [["Se creó «suma.exe» (1.8 MB), en la carpeta del programa. Su icono es logo.png, y lo lleva dentro.", "Mostrar en la carpeta"]]);
    assert.deepEqual(seen.revealed, ["/p/suma.exe"]);

    const ignored = createController();

    await ignored.controller.generate(Product.COMPILED);
    await new Promise(setImmediate);
    assert.deepEqual([ignored.seen.titles, ignored.seen.revealed], [["Compilando suma.clrs…"], []]);
});

test("no genera sin programa, sin guardarlo, sin SDK o sin confianza", async () => {
    const explained = [];
    const cases = [
        createController({ document: null }),
        createController({ document: { filePath: "", save: async () => false } }),
        createController({ find: () => { throw new Error("Falta."); }, explain: error => explained.push(error.message) }),
        createController({ capabilities: createWorkspaceCapabilities({ isTrusted: false }) })
    ];
    const results = await Promise.all(cases.map(({ controller }) => controller.generate(Product.COMPILED)));

    assert.deepEqual(results.map(({ ok }) => ok), [false, true, false, false]);
    assert.equal(results[1].value.cancelled, true);
    assert.deepEqual(cases.map(({ seen }) => [seen.asked.length, seen.told.length]), cases.map(() => [0, 0]));
    assert.deepEqual(explained, ["Falta."]);
    assert.match(cases[3].seen.failures[0], /modo restringido/u);

    const broken = createController({ fail: new Error("No se pudo crear.") });

    assert.equal((await broken.controller.generate(Product.COMPILED)).ok, false);
    assert.deepEqual(broken.seen.told, []);
});

test("el archivo se enseña en el explorador del sistema, o en el de VS Code si está en otro equipo", async () => {
    const commands = [];
    const reveal = remoteName => new VSCodeCodeHost({
        env: { remoteName }, Uri: { file: fsPath => ({ fsPath }) }, commands: { executeCommand: async (...order) => { commands.push(order); } }
    }, null).revealFile("/p/suma");

    await reveal(undefined);
    await reveal("wsl");
    assert.deepEqual(commands, [["revealFileInOS", { fsPath: "/p/suma" }], ["revealInExplorer", { fsPath: "/p/suma" }]]);
});
