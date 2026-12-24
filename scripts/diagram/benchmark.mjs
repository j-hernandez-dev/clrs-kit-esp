// Medición optativa: ninguna prueba de CI depende de un reloj o de un navegador instalado.
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { cpus, totalmem } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { createWebviewContentSecurityPolicy } from "../../extension/commands/webview/WebViewContent.js";
import { diagramPerformanceCorpus } from "../../test/fixtures/diagram-performance-corpus.v1.js";
import { until, withChromium } from "../architecture/chromium.mjs";
import { elkWorkerSource } from "../architecture/elk-worker-source.mjs";
import { digest, projectCase, summarize } from "./reference.mjs";

const { values } = parseArgs({ options: {
    browser: { type: "string" }, rounds: { type: "string", default: "5" },
    case: { type: "string", multiple: true }, json: { type: "boolean" },
    engine: { type: "string", default: "mermaid" }, dist: { type: "string", default: "frontend/dist" }
} });
const rounds = Number(values.rounds);
assert.ok(Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 100, "Se requieren de 1 a 100 rondas.");
const cases = diagramPerformanceCorpus.filter(c => values.case === undefined || values.case.includes(c.id));
assert.equal(cases.length, new Set(values.case ?? diagramPerformanceCorpus).size, "Caso desconocido.");
const { engine } = values;
const enginePackage = { mermaid: "mermaid", native: "elkjs" }[engine];
assert.ok(enginePackage, "Motor desconocido: usa mermaid o native.");
const local = name => fileURLToPath(new URL(name, import.meta.url));
const frontend = local("../../frontend/");
const { version } = JSON.parse(await readFile(path.join(frontend, "node_modules", enginePackage, "package.json"), "utf8"));
const report = {
    schemaVersion: 1, engine, corpus: "diagram-performance-corpus.v1", corpusSha256: digest(JSON.stringify(diagramPerformanceCorpus)),
    environment: { node: process.version, platform: process.platform, arch: process.arch,
        cpu: cpus()[0]?.model?.trim(), logicalCpus: cpus().length, ramGiB: Math.round(totalmem() / 2 ** 30),
        [enginePackage]: version },
    warmups: 1, rounds, statistics: ["p50", "p95"], cases: []
};

async function prepare(scratch) {
    await build({
        entryPoints: [local(`probe-${engine}.mjs`)], outfile: path.join(scratch, "probe.js"),
        nodePaths: [path.join(frontend, "node_modules")], plugins: [elkWorkerSource],
        bundle: true, platform: "browser", format: "iife", minify: true, logLevel: "error"
    });
    const policy = createWebviewContentSecurityPolicy({ cspSource: "file:" }, { mode: "diagram" });
    const page = path.join(scratch, "index.html");
    await writeFile(page, `<!doctype html><html data-webview-mode="diagram"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<link rel="stylesheet" href="probe.css"></head>
<body style="--ui-code-font:monospace;--ui-code-font-size:14px;--ui-code-font-weight:400">
<div class="diagram-canvas-container" style="width:1000px;height:700px"><div class="diagram-canvas"></div></div>
<div class="diagram-minimap"></div><script src="probe.js"></script></body></html>`);
    return page;
}

async function assets() {
    const directory = path.resolve(local("../../"), values.dist, "assets");
    const files = (await readdir(directory)).filter(name => /\.(?:js|css)$/u.test(name)).sort();
    const totals = { files: files.length, bytes: 0, gzipBytes: 0 };
    for (const name of files) {
        const bytes = await readFile(path.join(directory, name));
        const size = { bytes: bytes.length, gzipBytes: gzipSync(bytes).length };
        totals.bytes += size.bytes;
        totals.gzipBytes += size.gzipBytes;
        if (/^DiagramRoot-.*\.js$/u.test(name)) { totals.diagramEntry = size; }
    }
    assert.ok(totals.diagramEntry, "Compila primero el frontend de producción.");
    // No atribuir a un motor el peso de una compilación que incluye el otro.
    assert.equal(files.some(name => name.startsWith("NativeSvgRenderer-")), engine === "native",
        "La compilación de --dist no corresponde al motor medido.");
    return totals;
}

async function browserClient(command) {
    async function evaluate(expression) {
        const result = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, 60_000);
        if (result.exceptionDetails) {
            throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        }
        return result.result.value;
    }
    async function heap() {
        await command("HeapProfiler.collectGarbage", {}, 10_000);
        return (await command("Runtime.getHeapUsage")).usedSize;
    }
    await until(() => evaluate("!!globalThis.diagramProbe"), "No arrancó la sonda del diagrama.");
    const { product } = await command("Browser.getVersion");
    report.browser = await evaluate("({startupMs:diagramProbe.startupMs, size:diagramProbe.size, font:diagramProbe.font})");
    Object.assign(report.browser, { product, theme: "vscode", direction: "TB", connectionStyle: "curved" });
    assert.deepEqual(report.browser.size, [1000, 700]);
    return async (item, projected) => {
        const args = { packet: JSON.parse(projected.packet), linear: item.linear === true, direction: item.direction,
            connectionStyle: item.connectionStyle, expectedUnits: projected.input.definitionUnits };
        // La recolección y el transporte CDP se hacen fuera de los cronómetros de la página.
        const before = await heap();
        const sample = await evaluate("diagramProbe.run(" + JSON.stringify(args) + ")");
        const mounted = await heap();
        await evaluate("diagramProbe.dispose()");
        const disposed = await heap();
        if (sample.status === "ok") {
            sample.times.liveHeapDeltaBytes = mounted - before;
            sample.times.disposedHeapDeltaBytes = disposed - before;
        }
        return sample;
    };
}

async function measure(browser) {
    for (const item of cases) {
        const samples = [];
        let reference;
        for (let round = 0; round <= rounds; round++) {
            const projected = projectCase(item);
            const { times, ...result } = browser ? await browser(item, projected) : { status: "host-only", times: {} };
            const signature = { ...projected.input, ...result };
            if (!round) {
                reference = signature;
                if (item === cases[0]) {
                    report.firstRun = { id: item.id, ...Object.fromEntries(Object.entries({
                        ...projected.times, ...times
                    }).map(([key, value]) => [key, Number(value.toFixed(3))])) };
                }
            } else {
                assert.deepEqual(signature, reference, "Resultado inestable: " + item.id);
                samples.push({ ...projected.times, ...times });
            }
        }
        const metrics = summarize(samples);
        report.cases.push({ ...reference, metrics });
        if (!values.json) {
            console.log(item.id, "·", reference.nodes, "figuras ·", reference.status,
                "· modelo:", metrics.projectionMs[0], "ms · render:", metrics.renderMs?.[0] ?? "—", "ms");
        }
    }
}

if (values.browser) {
    report.assets = await assets();
    await withChromium(values.browser, prepare, async command => measure(await browserClient(command)),
        ["--window-size=1280,900", "--force-device-scale-factor=1"]);
} else {
    await measure(null);
}
if (values.json) { console.log(JSON.stringify(report)); }
