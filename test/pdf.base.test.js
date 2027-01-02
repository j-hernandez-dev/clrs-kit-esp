import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { PDF_FILE, saveExportFile } from "../extension/adapters/ExportFile.js";
import { PdfExport } from "../extension/controllers/PdfExport.js";
import { loadOnce } from "../frontend/src/pdf/LoadOnce.js";
import { PdfComposer } from "../frontend/src/pdf/PdfComposer.js";
import { readDataUri, toBase64 } from "../frontend/src/pdf/PdfEncoding.js";
import { BODY } from "../frontend/src/pdf/PdfStyle.js";
import { FONTS, ICON, parsePdf, readTexts } from "./fixtures/pdf/PdfReader.js";

const PDF = Buffer.from("%PDF-1.7\ncontenido\n%%EOF\n").toString("base64");

/** Un documento que no es el informe, con lo que cualquiera hereda de la base. */
function composeSample(rows = () => []) {
    const composer = new PdfComposer({
        product: { name: "CLRS Kit Español", version: "9.9.9" }, icon: ICON, fonts: FONTS, created: new Date(2026, 0, 2, 3, 4, 5),
        documentType: "Documento de prueba", context: ["Proyecto", "Detalle"]
    });

    return composer.save([
        ...composer.cover({
            eyebrow: "PRUEBA", title: "Título", summary: "Resumen.", facts: [["Dato", "Valor"], ...composer.productFacts()]
        }),
        ...composer.heading("Primero", "nota"),
        ...composer.facts([["Nombre", "Uno"], false, ["Otro", "Dos"]]),
        ...composer.heading("Segundo"),
        ...composer.list("Lista", ["a", "b"]),
        ...composer.list("Vacía", []),
        ...rows(composer)
    ], { title: "Prueba", subject: "Archivo de prueba" });
}

test("la base escribe un documento completo sin saber de informes", async () => {
    const { pages, fonts } = parsePdf(await composeSample(composer =>
        Array.from({ length: 90 }, (_, index) => composer.text(`Línea ${index}`, BODY)).flat()));
    const texts = pages.map(page => readTexts(page, fonts).map(({ text }) => text));

    assert.ok(pages.length > 1);
    texts.forEach((page, index) => {
        for (const expected of [
            "CLRS Kit Español", "Documento de prueba", "Proyecto", "Detalle", "Generado con CLRS Kit Español 9.9.9",
            `Página ${index + 1} de ${pages.length}`
        ]) {
            assert.ok(page.includes(expected), `${index + 1}: ${expected}`);
        }
    });
    for (const expected of ["PRUEBA", "Título", "Resumen.", "Dato", "Valor", "Fecha", "1. Primero", "nota", "Uno", "Dos", "2. Segundo", "Lista"]) {
        assert.ok(texts[0].includes(expected), expected);
    }
    assert.ok(!texts.flat().includes("Vacía"), "Una lista vacía no deja su título.");
});

test("la base no depende de ningún documento concreto", () => {
    const directory = new URL("../frontend/src/pdf/", import.meta.url);

    for (const file of readdirSync(directory).filter(name => name.endsWith(".js"))) {
        const imports = [...readFileSync(new URL(file, directory), "utf8").matchAll(/(?:from|import\()\s*"([^"]+)"/gu)];
        assert.deepEqual(imports.map(([, path]) => path).filter(path => !/^(?:\.\/|katex\/)/u.test(path)), [], file);
    }
});

test("los archivos viajan en base64 y una carga fallida se puede repetir", async () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 256);
    assert.deepEqual(readDataUri(`data:x;base64,${toBase64(bytes)}`), bytes);

    let calls = 0;
    const load = loadOnce(async () => {
        calls += 1;
        if (calls === 1) { throw new Error("red"); }
        return calls;
    });
    await assert.rejects(load());
    assert.deepEqual([await load(), await load()], [2, 2]);
});

/** Una exportación con lo que presenta, envía y guarda. */
function createExport({ trusted = () => true, save = async () => true } = {}) {
    const presented = [];
    const notices = [];
    const posted = [];
    const saved = [];
    const denied = Object.assign(new Error("sin confianza"), { code: "SIN_CONFIANZA" });
    const exporter = new PdfExport({
        capabilities: {
            check: () => trusted() ? null : denied,
            require() { if (!trusted()) { throw denied; } }
        },
        presenter: { present: result => presented.push(result), info: message => notices.push(message) },
        failureMessage: "No se pudo.", successMessage: "Listo."
    });
    const panel = { postMessage(message) { posted.push(message); return true; } };
    const state = { isCurrent: true };
    const request = (options = {}) => exporter.request({
        panel, version: { revision: 4 }, content: { nombre: "x" }, isCurrent: () => state.isCurrent,
        save: async (pdf, isCurrent) => { saved.push(pdf.toString("latin1")); return save(isCurrent); }, ...options
    });
    const answer = (changes = {}, from = panel) =>
        exporter.finish({ type: "pdf", requestId: posted.at(-1).requestId, revision: 4, pdf: PDF, ...changes }, from);

    return { exporter, panel, presented, notices, posted, saved, state, request, answer };
}

test("la exportación pide el archivo, lo comprueba y lo guarda una sola vez", async () => {
    const { posted, saved, notices, request, answer } = createExport();

    assert.equal((await request()).value.requested, true);
    const { requestId, ...message } = posted[0];
    assert.match(requestId, /^[\w-]+$/u);
    assert.deepEqual(message, { type: "export-pdf", revision: 4, nombre: "x" });
    assert.equal((await request()).value.requested, false, "Sólo hay una a la vez.");

    assert.equal((await answer()).value.saved, true);
    assert.deepEqual([saved.length, notices], [1, ["Listo."]]);
    // La misma respuesta no sirve dos veces.
    assert.equal((await answer()).value.ignored, true);
    assert.equal(saved.length, 1);
});

test("una respuesta ajena, inválida o tardía no escribe nada", async () => {
    const window = createExport();
    const { exporter, saved, presented, state, request, answer } = window;

    await request();
    for (const [changes, from] of [[{ requestId: "otro" }], [{ revision: 5 }], [{}, {}]]) {
        assert.equal((await answer(changes, from)).value.ignored, true);
    }
    // Con las anteriores la petición sigue viva; un archivo inválido la termina.
    assert.equal((await answer({ pdf: "AAAA" })).ok, false);

    await request();
    assert.equal((await answer({ type: "pdf-error" })).errors[0].message, "No se pudo.");
    await request();
    state.isCurrent = false;
    assert.equal((await answer()).value.ignored, true);
    state.isCurrent = true;
    await request();
    exporter.cancel();
    assert.equal((await answer()).value.ignored, true);
    assert.deepEqual([saved, presented.length], [[], 2]);
});

test("sin confianza no se pide ni se guarda, y un fallo al enviar libera la exportación", async () => {
    let isTrusted = false;
    const { exporter, saved, presented, posted, request, answer } = createExport({ trusted: () => isTrusted });

    assert.equal(exporter.checkPermission().ok, false);
    isTrusted = true;
    assert.equal(exporter.checkPermission(), null);
    await request();
    isTrusted = false;
    assert.equal((await answer()).ok, false);
    assert.deepEqual([saved, presented.length], [[], 2]);

    isTrusted = true;
    assert.equal((await request({ panel: { postMessage: () => false } })).value.requested, false);
    assert.equal((await request({ panel: { postMessage() { throw new Error("cerrado"); } } })).ok, false);
    assert.equal((await request()).value.requested, true);
    assert.equal(posted.length, 2);
});

test("un documento sin guardar propone la carpeta abierta, y sin ella ninguna", async () => {
    const dialogs = [];
    const vscodeApi = {
        Uri: { joinPath: (base, ...parts) => [base.path ?? base, ...parts].join("/") },
        window: { async showSaveDialog(options) { dialogs.push(options); } },
        workspace: { workspaceFolders: [{ uri: { path: "/w" } }] }
    };
    const save = () => saveExportFile({ vscodeApi, capabilities: { require() {} } }, Buffer.from(""), {
        documentUri: { scheme: "untitled" }, fileName: "x.pdf", saveLabel: "Guardar", type: PDF_FILE
    });

    assert.equal(await save(), false);
    vscodeApi.workspace.workspaceFolders = undefined;
    await save();
    assert.deepEqual(dialogs.map(({ defaultUri }) => defaultUri), ["/w/x.pdf", undefined]);
});
