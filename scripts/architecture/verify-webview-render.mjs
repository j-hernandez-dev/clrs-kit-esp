import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { until, withChromium } from "./chromium.mjs";
import { elkWorkerSource } from "./elk-worker-source.mjs";
import { build } from "esbuild";

import { createWebviewContentSecurityPolicy } from "../../extension/commands/webview/WebViewContent.js";
import { assertStandaloneDiagramSvg } from "../../extension/security/StandaloneDiagramSvg.js";

await withChromium(process.argv[2], async scratch => {
    await build({
        entryPoints: [fileURLToPath(new URL("../../test/fixtures/webview/render-probe.js", import.meta.url))],
        outfile: path.join(scratch, "render-probe.js"),
        plugins: [elkWorkerSource],
        bundle: true, platform: "browser", format: "iife", minify: true, logLevel: "error"
    });
    const policy = createWebviewContentSecurityPolicy({ cspSource: "file:" }, { mode: "diagram" });
    const page = path.join(scratch, "index.html");
    await writeFile(page, `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
        '<link rel="stylesheet" href="render-probe.css"></head><body><div id="diagram" class="diagram-canvas" style="width:1000px;height:700px"></div><script src="render-probe.js"></script></body></html>');
    return page;
}, async command => {
    const encoded = await until(() => command("Runtime.evaluate", {
        expression: "document.getElementById('clrs-render-result')?.dataset.output", returnByValue: true
    }).then(message => message.result?.value), "Chromium no completó el renderizado.");
    const evidence = JSON.parse(decodeURIComponent(encoded));
    assert.equal(evidence.error, undefined);
    const { initial, enlarged } = evidence.typography;
    assert.equal(initial.shapes, 7);
    assert.equal(enlarged.shapes, 7);
    assert.ok(initial.wide > initial.narrow, "El avance depende de los glifos y no de la longitud.");
    assert.ok(enlarged.wide > initial.wide, "Cambiar la fuente actualiza las dimensiones.");
    assert.ok(initial.rows > 1 && enlarged.rows > initial.rows, "El texto largo se redistribuye.");
    assert.ok(evidence.paths > 0, "Se conservaron marcadores y flechas.");
    assert.equal(evidence.scopes, 4);
    assert.deepEqual(evidence.workers, [
        { blob: true, layouts: 1, stops: 1 },
        { blob: true, layouts: evidence.scopes + 1, stops: 1 }
    ], "Se canceló la revisión anterior y se liberó el worker del panel al cerrar.");
    assert.equal(evidence.elkEdges, evidence.paths, "ELK y la vista contienen las mismas conexiones.");
    assert.ok(evidence.labels.some(label => label.includes(evidence.literal)), JSON.stringify(evidence.labels));
    assert.equal(evidence.hasStyle, true, "Se conservó la hoja de presentación generada por Mermaid.");
    assert.match(evidence.svg, /<style>[^<]*\.edge-pattern-dotted/u);
    assert.match(evidence.svg, /<text\b/u);
    assert.match(evidence.svg, /A &amp; B &lt;img src=x&gt;.*#60;.*\$\$x\$\$/u);
    assert.doesNotMatch(evidence.svg, /<foreignObject\b|<img\b|svg-pan-zoom_viewport/iu);
    assertStandaloneDiagramSvg(evidence.svg);
    assertStandaloneDiagramSvg(evidence.focusedSvg);
    assert.match(evidence.focusedSvg, /Mostrar\(CALCULAR\(1\)\)/u);
    assert.doesNotMatch(evidence.focusedSvg, /Flujo global|A &amp; B &lt;img/u);
    const native = evidence.native;
    assert.equal(native.runs, 6);
    assert.equal(native.paths, evidence.paths);
    for (const svg of [native.svg, native.focusedSvg]) {
        assertStandaloneDiagramSvg(svg);
        assert.match(svg, /<tspan\b/u);
        assert.match(svg, /marker-end="url\(#diagram-/u);
        assert.doesNotMatch(svg, /<foreignObject\b|<style\b|<img\b|svg-pan-zoom|clrs-diagram-|tabindex=/iu);
    }
    assert.match(native.svg, /A &amp; B &lt;img src=x&gt;.*#60;.*\$\$x\$\$/u);
    assert.match(native.focusedSvg, /Mostrar\(CALCULAR\(1\)\)/u);
    assert.doesNotMatch(native.focusedSvg, /Flujo global|A &amp; B &lt;img/u);
    assert.match(evidence.preview, /<span>Texto<\/span>/u);
    assert.doesNotMatch(evidence.preview, /onload=|<style|<img|<a\b|https:\/\/example\.invalid/u);
    console.log("Chromium: worker ELK, cancelación, reintento y cierre, anclajes en siete contornos, ciclos anidados, ámbitos completo y aislado, Mermaid y SVG nativo (6 configuraciones) con exportaciones autónomas válidas.");
});
