import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { until, withChromium } from "./chromium.mjs";
import { build } from "esbuild";

import { createWebviewContentSecurityPolicy } from "../../extension/commands/webview/WebViewContent.js";
import { assertStandaloneDiagramSvg } from "../../extension/security/StandaloneDiagramSvg.js";
import { NODE_SHAPES } from "../../frontend/src/scene/DiagramScene.js";
import { PROGRAMS } from "../../test/fixtures/webview/probe-programs.js";
import { parseSource } from "../../test/support/ProgramReader.js";

// El navegador no tiene CLRS SDK: recibe los árboles ya leídos, como una vista.
const trees = Object.fromEntries(Object.entries(PROGRAMS).map(([name, source]) => [name, parseSource(source).ast]));

await withChromium(process.argv[2], async scratch => {
    await build({
        entryPoints: [fileURLToPath(new URL("../../test/fixtures/webview/render-probe.js", import.meta.url))],
        outfile: path.join(scratch, "render-probe.js"),
        bundle: true, platform: "browser", format: "iife", minify: true, logLevel: "error",
        define: { PROBE_TREES: JSON.stringify(trees) }
    });
    const policy = createWebviewContentSecurityPolicy({ cspSource: "file:" }, { mode: "diagram" });
    const page = path.join(scratch, "index.html");
    await writeFile(path.join(scratch, "page.css"), "#diagram { width: 1000px; height: 700px; }");
    await writeFile(page, `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
        '<link rel="stylesheet" href="render-probe.css"><link rel="stylesheet" href="page.css"></head><body><div id="diagram" class="diagram-canvas"></div><script src="render-probe.js"></script></body></html>');
    return page;
}, async command => {
    const encoded = await until(() => command("Runtime.evaluate", {
        expression: "document.getElementById('clrs-render-result')?.dataset.output", returnByValue: true
    }).then(message => message.result?.value), "Chromium no completó el renderizado.");
    const evidence = JSON.parse(decodeURIComponent(encoded));
    assert.equal(evidence.error, undefined);
    const { initial, enlarged } = evidence.typography;
    const shapes = new Set(Object.values(NODE_SHAPES)).size;
    assert.equal(initial.shapes, shapes);
    assert.equal(enlarged.shapes, shapes);
    assert.ok(initial.wide > initial.narrow, "El avance depende de los glifos y no de la longitud.");
    assert.ok(enlarged.wide > initial.wide, "Cambiar la fuente actualiza las dimensiones.");
    assert.ok(initial.rows > 1 && enlarged.rows > initial.rows, "El texto largo se redistribuye.");
    assert.ok(evidence.paths > 0, "Se conservaron marcadores y flechas.");
    assert.equal(evidence.scopes, 5);
    assert.equal(evidence.edges, evidence.paths, "La distribución y la vista contienen las mismas conexiones.");
    assert.ok(evidence.labels.some(label => label.includes(evidence.literal)), JSON.stringify(evidence.labels));
    assert.ok(evidence.labels.includes("Nodoclave: Entero32siguiente: PunteroVer()"), "La estructura, con sus tres compartimentos.");
    const native = evidence.native;
    assert.equal(native.runs, 6);
    assert.ok(native.hits > 300, "Se comprobaron las zonas de clic de los tres estilos: " + native.hits);
    assert.equal(native.paths, evidence.paths);
    assert.match(native.repainted, /#45A7F9/u, "La exportación usa el tema elegido al repintar.");
    assert.doesNotMatch(native.svg, /#45A7F9/u);
    for (const svg of [native.svg, native.focusedSvg, native.repainted]) {
        assertStandaloneDiagramSvg(svg);
        const lines = svg.match(/<text [^>]*>/gu);
        assert.ok(lines.length > 0 && lines.every(line => / textLength="[\d.]+"/u.test(line) && / lengthAdjust="spacingAndGlyphs"/u.test(line)));
        assert.match(svg, /marker-end="url\(#diagram-/u);
        assert.doesNotMatch(svg, /<foreignObject\b|<style\b|<img\b|svg-pan-zoom|clrs-diagram-|tabindex=/iu);
    }
    assert.match(native.svg, /A &amp; B &lt;img src=x&gt;.*#60;.*\$\$x\$\$/u);
    assert.match(native.focusedSvg, /Mostrar\(CALCULAR\(1\)\)/u);
    assert.doesNotMatch(native.focusedSvg, /Flujo global|A &amp; B &lt;img/u);
    console.log("Chromium: distribución de cada ámbito, cancelación y cierre, anclajes en todos los contornos, ciclos anidados, ámbitos completo y aislado, y dibujo SVG en 6 configuraciones con exportaciones autónomas válidas.");
});
