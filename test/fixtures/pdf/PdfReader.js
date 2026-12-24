import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

import { readPng } from "../../../frontend/src/pdf/PngImage.js";
import { StandardFont } from "../../../frontend/src/pdf/StandardFont.js";
import { TrueTypeFont } from "../../../frontend/src/pdf/TrueTypeFont.js";

const read = path => readFileSync(new URL(`../../../frontend/${path}`, import.meta.url));

/** Los recursos que la vista carga del build, leídos del disco. */
export const FONTS = new Map(["Main-Regular", "Math-Italic", "AMS-Regular", "Size1-Regular"].map(name => [
    name, new TrueTypeFont(new Uint8Array(read(`node_modules/katex/dist/fonts/KaTeX_${name}.ttf`)), `KaTeX_${name}`)
]));
export const ICON = readPng(new Uint8Array(read("src/pdf/extension-icon.png")));

/** Lee el PDF por su tabla de referencias, como haría un visor. */
export function parsePdf(bytes) {
    const text = Buffer.from(bytes).toString("latin1");
    const table = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/u)[1]);
    const [, count] = text.slice(table).match(/^xref\n0 (\d+)\n/u);
    const offsets = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gmu)].map(match => Number(match[1]));
    assert.equal(offsets.length, Number(count) - 1);

    const objects = offsets.map((offset, index) => {
        const head = `${index + 1} 0 obj\n`;
        assert.equal(text.slice(offset, offset + head.length), head);
        const start = offset + head.length;
        const length = text.slice(start).match(/^<<[^\n]*\/Length (\d+) >>\nstream\n/u);
        if (!length) { return { dictionary: text.slice(start, text.indexOf("\nendobj", start)) }; }
        const data = start + length[0].length;
        const end = data + Number(length[1]);
        assert.equal(text.slice(end, end + 18), "\nendstream\nendobj\n");
        return { dictionary: length[0], stream: inflateSync(Buffer.from(bytes).subarray(data, end)) };
    });
    const object = reference => objects[Number.parseInt(reference, 10) - 1];
    const pages = objects.filter(item => /\/Type \/Page /u.test(item.dictionary)).map(page =>
        object(page.dictionary.match(/\/Contents (\d+)/u)[1]).stream.toString("latin1"));
    const resources = objects.find(item => /\/XObject/u.test(item.dictionary) && item.stream == null).dictionary;
    const fonts = new Map([...resources.matchAll(/\/(F\d+) (\d+) 0 R/gu)].map(([, name, reference]) =>
        [name, object(reference).dictionary.match(/\/BaseFont \/([\w-]+)/u)[1]]));

    return { text, objects, pages, fonts };
}

/** Textos de una página, con su posición y su ancho. */
export function readTexts(page, fonts) {
    return [...page.matchAll(/BT \/(F\d+) ([\d.]+) Tf [\d. ]+ rg (0 1 -1 0|1 0 0 1) ([\d.]+) ([\d.]+) Tm <(\w+)> Tj ET/gu)]
        .map(([, name, size, matrix, x, y, codes]) => {
            const embedded = FONTS.get(fonts.get(name).replace("KaTeX_", ""));
            const font = embedded ?? new StandardFont(fonts.get(name));
            const glyphs = codes.match(embedded ? /.{4}/gu : /.{2}/gu).map(code => Number.parseInt(code, 16));
            return {
                text: embedded ? "¤".repeat(glyphs.length) : Buffer.from(glyphs).toString("latin1"),
                vertical: matrix.startsWith("0"), x: Number(x), y: Number(y),
                width: glyphs.reduce((total, glyph) => total + font.advance(glyph), 0) * Number(size) / 1000
            };
        });
}
