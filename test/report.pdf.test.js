import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

import { decodeReportPdf } from "../extension/security/ReportPdf.js";
import { formulaRows } from "../frontend/src/report/pdf/FormulaRows.js";
import { readPng } from "../frontend/src/report/pdf/PngImage.js";
import { paginate, textRows } from "../frontend/src/report/pdf/PdfLayout.js";
import { createReportPdf } from "../frontend/src/report/pdf/ReportPdf.js";
import { StandardFont } from "../frontend/src/report/pdf/StandardFont.js";
import { parseSvgPath } from "../frontend/src/report/pdf/SvgPath.js";
import { breakLines, TextFont, TextShaper, widthOf } from "../frontend/src/report/pdf/TextShaper.js";
import { TrueTypeFont } from "../frontend/src/report/pdf/TrueTypeFont.js";
import { complexityReportBuilder } from "../src/api/host/analysis.js";
import { highlightFunctionSource } from "../src/api/host/language.js";
import {
    createVisualizationMessage, MAX_REPORT_PDF_UNITS, WebviewDirection, WebviewMode, WebviewProtocolError
} from "../src/api/shared/webview.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url));
const FONTS = new Map(["Main-Regular", "Math-Italic", "AMS-Regular", "Size1-Regular"].map(name => [
    name, new TrueTypeFont(new Uint8Array(read(`frontend/node_modules/katex/dist/fonts/KaTeX_${name}.ttf`)), `KaTeX_${name}`)
]));
const ICON = readPng(new Uint8Array(read("frontend/src/report/pdf/extension-icon.png")));
const PAGE = { width: 595.28, margin: 48 };

const LONG = "ORDENA_CON_UN_NOMBRE_TAN_LARGO_QUE_NO_CABE_EN_UNA_SOLA_LINEA_DEL_DOCUMENTO";
const SOURCE = `/* Encabezado */
incluir "clrs.lib.std"

MERGE_SORT(A, p, r)
    si p < r
        q = Piso((p + r) / 2)
        MERGE_SORT(A, p, q)
        MERGE_SORT(A, q + 1, r)
        MEZCLAR(A, p, q, r) // costo lineal
    /* nota
       final */

// Otra función
MEZCLAR(A, p, q, r)
    para k = p hasta r
        A[k] = A[k] + 1

${LONG}(arregloConNombreLargo, cantidadDeElementos, otroParametroConNombreLargo)
    para j = 2 hasta cantidadDeElementos
        MEZCLAR(arregloConNombreLargo, 1, 1, cantidadDeElementos)
    escribir "Terminó con un mensaje bastante largo para que la línea de código no quepa → 漢", cantidadDeElementos
`;
const REPORT = complexityReportBuilder.build(new CompilationService().analyzeSource(SOURCE), { fileName: "orden.clrs", version: 1 });

function exportFunction(name, options = {}) {
    const item = REPORT.functions.find(candidate => candidate.name === name);

    return createReportPdf({
        report: REPORT, item, source: highlightFunctionSource(SOURCE, item.location),
        product: { name: "CLRS Kit Español", version: "9.9.9" }, icon: ICON, fonts: FONTS,
        measureFormula: () => null, created: new Date(2026, 0, 2, 3, 4, 5), ...options
    });
}

/** Lee el PDF por su tabla de referencias, como haría un visor. */
function parsePdf(bytes) {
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
function readTexts(page, fonts) {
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

test("el código de una función se separa de lo que la rodea y conserva sus clases", () => {
    const { location } = REPORT.functions.find(item => item.name === "MERGE_SORT");
    const result = highlightFunctionSource(SOURCE, location);
    const text = result.lines.map(line => line.map(span => span.text).join(""));

    assert.equal(result.startLine, 4);
    assert.deepEqual(text, SOURCE.split("\n").slice(3, 9));
    assert.deepEqual(result.lines[1], [
        { text: "    ", kind: "plain" }, { text: "si", kind: "keyword" }, { text: " p < r", kind: "plain" }
    ]);
    assert.deepEqual(result.lines[5].at(-1), { text: "// costo lineal", kind: "comment" });
    assert.equal(result.lines[2].find(span => span.text === "Piso").kind, "function");
    // Los saltos de línea de Windows no llegan al texto.
    assert.deepEqual(highlightFunctionSource(SOURCE.replaceAll("\n", "\r\n"), location), result);
    assert.equal(highlightFunctionSource(SOURCE, null), null);
    assert.equal(highlightFunctionSource(null, location), null);
});

test("el PDF es un documento completo con encabezado, icono, datos y numeración", async () => {
    const bytes = await exportFunction("MERGE_SORT");
    const { text, objects, pages, fonts } = parsePdf(bytes);
    const texts = pages.map(page => readTexts(page, fonts));
    const all = texts.map(page => page.map(item => item.text).join("\n"));

    assert.ok(pages.length > 1);
    pages.forEach((page, index) => {
        assert.match(page, /\/I1 Do Q/u, "El icono va en el encabezado de cada página.");
        for (const expected of [
            "CLRS Kit Español", "Informe de complejidad algorítmica", "orden.clrs", "MERGE_SORT(A, p, r)",
            "Generado con CLRS Kit Español 9.9.9", `Página ${index + 1} de ${pages.length}`
        ]) { assert.ok(all[index].includes(expected), `${index + 1}: ${expected}`); }
    });
    const document = all.join("\n");
    for (const expected of [
        "1. Notación asintótica", "Crecimiento asintótico", "2. Código de la función", "3. Mejor caso", "4. Peor caso",
        "Verificación del resultado", "Resolución de la recurrencia", "Desarrollo de la simplificación",
        "Propagación entre funciones", "5. Supuestos y evidencia", "6. Grafo de llamadas", "4 a 9", "Tamaño de entrada"
    ]) { assert.ok(document.includes(expected), expected); }
    assert.ok(texts[0].some(item => item.vertical && item.text === "Tiempo de ejecución"));

    const icon = objects.find(item => /\/Subtype \/Image/u.test(item.dictionary));
    assert.match(icon.dictionary, /\/Width 160 \/Height 160 .*\/Predictor 15 \/Colors 3 \/Columns 160/u);
    assert.equal(icon.stream.length, 160 * (160 * 3 + 1));
    assert.match(text, /\/Title <FEFF0049006E0066006F0072006D0065/u);
    assert.match(text, /\/CreationDate \(D:20260102030405[+-]\d\d'\d\d\)/u);
    // La Θ no está en las fuentes estándar: sale de la de KaTeX y se puede buscar.
    assert.ok([...fonts.values()].includes("KaTeX_Main-Regular"));
    assert.ok(objects.some(item => /beginbfchar[\s\S]*<0398>/u.test(item.stream?.toString("latin1") ?? "")));

    assert.deepEqual(decodeReportPdf(Buffer.from(bytes).toString("base64")), Buffer.from(bytes));
    assert.deepEqual(await exportFunction("MERGE_SORT"), bytes, "El mismo informe produce el mismo archivo.");
});

test("ningún texto se sale de los márgenes, ni con nombres muy largos", async () => {
    for (const name of ["MERGE_SORT", LONG]) {
        const { pages, fonts } = parsePdf(await exportFunction(name));

        for (const item of pages.flatMap(page => readTexts(page, fonts))) {
            if (item.vertical) { continue; }
            assert.ok(item.x >= PAGE.margin - 0.01, item.text);
            assert.ok(item.x + item.width <= PAGE.width - PAGE.margin + 0.01, item.text);
            assert.ok(item.y > 20 && item.y < 820, item.text);
        }
    }
});

test("un informe sin conclusión, código ni relaciones también se exporta", async () => {
    const scenario = {
        name: "best", status: "unknown", confidence: "unknown", bounds: null, recurrence: null, conclusion: null,
        asymptotic: { status: "unknown", notation: "O(?)", latex: "\\text{?}", conditions: [] },
        explanations: [], interprocedural: null,
        reasons: [{ code: "CICLO", message: "No se conoce el número de vueltas.", location: { startLine: 4 } }]
    };
    const item = {
        name: "F", signature: "F()", file: "otro.clrs", status: "unknown", best: scenario,
        worst: { ...scenario, name: "worst" }, assumptions: [], evidence: [], callGraph: null
    };
    const { pages, fonts } = parsePdf(await exportFunction("MERGE_SORT", { item, source: null }));
    const text = pages.flatMap(page => readTexts(page, fonts)).map(entry => entry.text).join("\n");

    for (const expected of [
        "otro.clrs", "orden.clrs", "No determinado", "El código de la función no está disponible.",
        "Sin datos: la complejidad no está determinada", "Información pendiente", " (línea 4)"
    ]) { assert.ok(text.includes(expected), expected); }
});

test("las líneas se parten en espacios y, si un nombre no cabe, tras sus separadores", () => {
    const shaper = new TextShaper({ symbols: [...FONTS.values()] });
    const style = { font: TextFont.CODE, size: 10, color: [0, 0, 0] };
    const lines = (text, columns, hang) => breakLines(shaper.shape(text, style), columns * 6 + 0.01, hang)
        .map(line => String.fromCodePoint(...line.map(cell => cell.codePoint)));

    assert.deepEqual(lines("uno dos tres", 7), ["uno dos", "tres"]);
    assert.deepEqual(lines("  uno dos", 7), ["  uno", "dos"]);
    assert.deepEqual(lines("NOMBRE_LARGO(a)", 8), ["NOMBRE_", "LARGO(a)"]);
    assert.deepEqual(lines("abcdefghij", 4), ["abcd", "efgh", "ij"]);
    assert.deepEqual(lines("abcd efgh", 4, 12), ["abcd", "ef", "gh"]);
    assert.deepEqual(lines("", 4), [""]);
    // En el código un símbolo ocupa una columna; un índice se dibuja reducido.
    assert.equal(widthOf(shaper.shape("a→b", style)).toFixed(3), "18.000");
    const [, index] = shaper.shape("n₂", { ...style, font: TextFont.REGULAR });
    assert.ok(index.size < 10 && index.rise < 0);
    // Lo que ninguna fuente tiene se pide como imagen, o queda como «?».
    assert.equal(shaper.shape("漢", style)[0].codePoint, "?".codePointAt(0));
    const drawing = { image: {}, advance: 1, ascent: 1, descent: 0 };
    assert.equal(new TextShaper({ symbols: [], rasterize: () => drawing }).shape("漢", style)[0].drawing, drawing);
});

test("un párrafo no deja su primera ni su última línea sola en otra página", () => {
    const shaper = new TextShaper({ symbols: [] });
    const style = { font: TextFont.CODE, size: 10, color: [0, 0, 0] };
    // Filas de 10 puntos en páginas de 50: el párrafo empieza en la cuarta o en la quinta.
    const place = (before, words) => {
        const pages = [];
        const line = (_font, codes) => pages.at(-1).push(String.fromCharCode(...codes));
        const document = { addPage() { pages.push([]); return { glyphs: line }; } };
        const row = text => textRows(shaper, text, style, 60, { leading: 1 });
        paginate(document, [...Array(before).fill("x").flatMap(row), ...row(words)], { left: 0, top: 0, bottom: 50 });
        return pages.map(page => page.length);
    };

    assert.deepEqual(place(4, "primera segunda"), [4, 2]);
    assert.deepEqual(place(2, "primera segunda tercera cuarta"), [4, 2], "Las dos últimas van juntas.");
    assert.deepEqual(place(3, "primera segunda"), [5]);
});

test("una fórmula ancha se reparte en líneas y el texto queda legible para un lector", () => {
    const glyph = (character, x, y = 0, size = 1) => ({ character, font: "Main-Regular", size, x, y });
    const part = {
        width: 10, ascent: 1, descent: 0.5, paths: [],
        // «a+» seguido de una fracción que contiene «b+c» sobre su raya.
        glyphs: [glyph("a", 0), glyph("+", 1), glyph("b", 4, -0.7), glyph("+", 5, -0.7), glyph("c", 6, -0.7)],
        rules: [{ x: 4, y: -0.3, width: 6, height: 0.04 }]
    };
    const drawn = [];
    const page = {
        describe(text, draw) { drawn.push(["texto", text]); draw(); },
        glyphs: (_font, [codePoint], { x }) => drawn.push([String.fromCodePoint(codePoint), x]),
        rectangle: ({ x }) => drawn.push(["raya", x]),
        path() {}
    };
    const options = { text: "a + (b+c)/d", size: 10, color: [0, 0, 0], fonts: FONTS };

    assert.equal(formulaRows([part], { ...options, width: 100 }).length, 1);
    const rows = formulaRows([part], { ...options, width: 65 });
    rows.forEach(row => row.draw(page, 0, 0));
    assert.deepEqual(drawn, [
        ["texto", "a + (b+c)/d"], ["a", 0], ["+", 10],
        ["texto", "\u200B"], ["b", 0], ["+", 10], ["c", 20], ["raya", 0]
    ]);
    assert.equal(formulaRows([part], { ...options, width: 20 }), null, "Demasiado reducida: se escribe como texto.");
    assert.equal(formulaRows(null, options), null);
});

test("los trazos SVG de KaTeX se pasan a comandos absolutos de PDF", () => {
    assert.deepEqual(parseSvgPath("M10,20l5-5H30v10h-5zm1 1 2 2"), [
        ["M", 10, 20], ["L", 15, 15], ["L", 30, 15], ["L", 30, 25], ["L", 25, 25], ["Z"], ["M", 11, 21], ["L", 13, 23]
    ]);
    assert.deepEqual(parseSvgPath("M0 0c1 1 2 2 3 3s4 4 5 5q3 0 3 3"), [
        ["M", 0, 0], ["C", 1, 1, 2, 2, 3, 3], ["C", 4, 4, 7, 7, 8, 8], ["C", 10, 8, 11, 9, 11, 11]
    ]);
    assert.throws(() => parseSvgPath("M0 0A1 1 0 0 0 1 1"), /no admitido/u);
});

test("los mensajes de exportación llevan sólo los datos acordados y tienen su propio límite", () => {
    const send = (direction, message) => createVisualizationMessage(WebviewMode.REPORT, direction, message);
    const { REQUEST, RESPONSE } = WebviewDirection;
    const ticket = { requestId: "pdf-1", documentVersion: 1 };
    const request = {
        type: "export-pdf", ...ticket, functionId: "TF", product: { name: "CLRS", version: "1.0.0" },
        source: { startLine: 1, lines: [[{ text: "F()", kind: "function" }], []] }
    };

    assert.ok(send(REQUEST, { type: "request-export-pdf", functionId: "TF", documentVersion: 1 }));
    assert.ok(send(REQUEST, { type: "pdf-error", ...ticket }));
    assert.ok(send(REQUEST, { type: "pdf", ...ticket, pdf: "A".repeat(512 * 1024) }));
    assert.ok(send(RESPONSE, request));
    assert.ok(send(RESPONSE, { ...request, source: null }));
    for (const [direction, message] of [
        [REQUEST, { type: "request-export-pdf", documentVersion: 1 }],
        [REQUEST, { type: "pdf", ...ticket, pdf: "A".repeat(MAX_REPORT_PDF_UNITS + 1) }],
        [REQUEST, { type: "pdf", ...ticket, pdf: "", path: "C:/otro.pdf" }],
        [RESPONSE, { ...request, source: { startLine: 1, lines: [["F()"]] } }],
        [RESPONSE, { ...request, product: { name: "CLRS" } }]
    ]) { assert.throws(() => send(direction, message), WebviewProtocolError); }
});
