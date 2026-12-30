import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { describeSum, readSums, sumOf } from "../scripts/sdk/Checksums.mjs";
import { describeRelease, fill, largestPicture, PACKAGES, tagOf } from "../scripts/sdk/DownloadPage.mjs";

/** La página de descarga de CLRS SDK y el texto de su publicación, con dos paquetes de mentira. */

const SDK = fileURLToPath(new URL("../sdk/", import.meta.url));
const read = name => readFileSync(path.join(SDK, name), "utf8");
const VERSION = /^version = "(.+)"$/mu.exec(read("Cargo.toml"))[1];

function createPackages(t) {
    const folder = mkdtempSync(path.join(os.tmpdir(), "clrs-descarga-"));

    t.after(() => rmSync(folder, { recursive: true, force: true }));
    for (const [system, nameOf] of Object.entries(PACKAGES)) {
        const file = path.join(folder, nameOf(VERSION));

        writeFileSync(file, system.repeat(300_000));
        writeFileSync(`${file}.sha256`, describeSum(sumOf(file), nameOf(VERSION)));
    }

    return folder;
}

test("la página y la publicación llevan los datos de cada paquete, y nada sin rellenar", t => {
    const folder = createPackages(t);
    const data = describeRelease(VERSION, folder, new Date(2027, 0, 9));
    const page = fill(read("descarga/index.html"), data);
    const notes = fill(read("descarga/publicacion.md"), data);

    for (const text of [page, notes]) {
        assert.doesNotMatch(text, /\{\{|undefined/u);
        for (const nameOf of Object.values(PACKAGES)) {
            assert.ok(text.includes(nameOf(VERSION)) && text.includes(sumOf(path.join(folder, nameOf(VERSION)))));
        }
    }
    assert.ok(page.includes(`/releases/download/${tagOf(VERSION)}/${PACKAGES.windows(VERSION)}"`));
    assert.ok(page.includes("9 de enero de 2027") && page.includes("2,0 MB"));
    // Funciona en cualquier sitio: no pide nada a otra página.
    assert.doesNotMatch(page, /<(?:script|link|img)[^>]+(?:src|href)="https?:/u);
    assert.deepEqual([...page.matchAll(/href="#([^"]+)"/gu)].filter(([, id]) => !page.includes(`id="${id}"`)), []);
});

test("un paquete que no es el que se creó no se publica", t => {
    const folder = createPackages(t);

    writeFileSync(path.join(folder, PACKAGES.linux(VERSION)), "otro");
    assert.throws(() => describeRelease(VERSION, folder, new Date()), /linux.*no es el archivo que se creó/u);
    assert.throws(() => fill("{{nada}}", {}), /«nada»/u);
    assert.equal(fill("{{a}}", { a: "<b> & \"c\"" }), "&lt;b> &amp; &quot;c&quot;");
});

test("las sumas se leen como las escriben sha256sum y este guion", () => {
    const sum = "ab".repeat(32);

    assert.deepEqual([...readSums(`${describeSum(sum, "a b.exe")}${sum} *c.exe\r\nalgo más\n`)], [["a b.exe", sum], ["c.exe", sum]]);
});

test("el icono de la página es el dibujo más grande del de los programas", () => {
    const picture = largestPicture(readFileSync(path.join(SDK, "clrs/icono/clrs.ico")));

    assert.deepEqual([picture.readUInt32BE(16), picture.subarray(1, 4).toString("latin1")], [256, "PNG"]);
});

test("los dos guiones de Linux instalan y quitan lo mismo", () => {
    const listOf = name => /^archivos="(.+)"$/mu.exec(read(`instalador/linux/${name}.sh`))[1];

    assert.equal(listOf("instalar"), listOf("desinstalar"));
});
