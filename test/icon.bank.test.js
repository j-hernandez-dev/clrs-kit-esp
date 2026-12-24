import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createIconFiles, parseIcon } from "../scripts/build-icons.mjs";
import { DIAGRAM_INSERTION_FIGURES } from "../frontend/src/editor/DiagramInsertionEditorModel.js";
import { ICONS } from "../src/api/shared/icons.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = file => readFileSync(`${root}/${file}`, "utf8").replaceAll("\r\n", "\n");
const svg = (content, attributes = "") =>
    "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" " +
    `stroke-linecap="round" stroke-linejoin="round"${attributes}>${content}</svg>`;

test("los archivos generados corresponden a los iconos del banco", async () => {
    const files = await createIconFiles();

    for (const [file, content] of files) {
        assert.equal(read(file), content, `${file}: ejecuta npm run build:icons.`);
    }
    for (const theme of ["light", "dark"]) {
        assert.deepEqual(
            readdirSync(`${root}/resources/icons/${theme}`).sort(),
            Object.keys(ICONS).map(name => `${name}.svg`).sort()
        );
    }
});

test("el banco rechaza lo que no se puede usar en toda la extensión", () => {
    assert.deepEqual(parseIcon("add", svg("<path d=\"M8 2v12\"/>")), [["path", { d: "M8 2v12" }]]);
    for (const [name, source, reason] of [
        ["Agregar", svg("<path d=\"M8 2v12\"/>"), /nombre/u],
        ["add", svg("<path d=\"M8 2v12\"/>").replace("0 0 16 16", "0 0 24 24"), /viewBox/u],
        ["add", svg("<path d=\"M8 2v12\"/>", " onload=\"x()\""), /onload/u],
        ["add", svg("<path d=\"M8 2v12\" fill=\"#fff\"/>"), /fill/u],
        ["add", svg("<path d=\"M8 2v12\" style=\"x\"/>"), /style/u],
        ["add", svg("<image href=\"x\"/>"), /<image>/u],
        ["add", svg("<script>x()</script>"), /no admitido/u],
        ["add", svg(""), /figuras/u]
    ]) {
        assert.throws(() => parseIcon(name, source), reason);
    }
});

test("los controles comunes y el informe toman sus colores del tema de VS Code", () => {
    for (const file of ["controls.css", "report/report.css"]) {
        // Un color literal sólo puede ser el respaldo de una variable.
        let css = read(`frontend/src/${file}`).replace(/\/\*[\s\S]*?\*\//gu, "");
        for (let previous; previous !== css;) {
            previous = css;
            css = css.replace(/var\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/gu, "");
        }
        assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(/iu, file);
    }
});

test("los Webviews sólo dibujan iconos del banco", () => {
    const directory = `${root}/frontend/src`;
    const used = new Set();

    for (const entry of readdirSync(directory, { withFileTypes: true, recursive: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".jsx")) { continue; }
        const source = readFileSync(`${entry.parentPath}/${entry.name}`, "utf8");
        for (const [element] of source.matchAll(/<Icon\b[^>]*>/gu)) {
            for (const [, name] of element.matchAll(/"([a-z-]+)"/gu)) { used.add(name); }
        }
    }

    assert.ok(used.size > 0);
    for (const name of used) { assert.ok(Object.hasOwn(ICONS, name), `Falta «${name}» en el banco.`); }
});

test("cada figura del menú de inserción tiene su propio icono del banco", () => {
    const icons = DIAGRAM_INSERTION_FIGURES.map(({ icon }) => icon);

    assert.deepEqual(icons.filter(name => !Object.hasOwn(ICONS, name)), []);
    assert.equal(new Set(icons).size, DIAGRAM_INSERTION_FIGURES.length, "Dos figuras no comparten icono.");
});
