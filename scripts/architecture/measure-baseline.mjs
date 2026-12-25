import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { cpus, release } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";

import { listFiles, PackageManager } from "@vscode/vsce";
import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";

const WARMUP = 20;
const SAMPLES = 80;
const CACHE_BATCH = 256;
const FIXTURES = [
    "test/fixtures/cli/export-control-flow.clrs",
    "test/fixtures/gui/scenarios/callback-and-containment.clrs"
];
const WEBVIEW_BUNDLE = /^(?:index|DiagramRoot|ComplexityReportApp)-.+\.js$/u;

export async function measureBaseline(root) {
    const analysis = [];
    for (const file of FIXTURES) {
        const source = (await readFile(path.join(root, file), "utf8")).replace(/\r\n/gu, "\n");
        analysis.push(measureSource(file, source));
    }
    analysis.push(measureSource("sintético: 20 funciones y ciclos", syntheticSource()));

    const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
    const extension = await bundle(root, manifest.main);
    const cli = await bundle(root, "extension-dist/clrs-cli.js");
    const frontendFiles = await relativeFiles(root, "frontend/dist");
    const frontendSizes = await Promise.all(frontendFiles.map(file => stat(path.join(root, file))));
    const webviewBundles = frontendFiles.filter(file => WEBVIEW_BUNDLE.test(path.basename(file)));
    const vsixFiles = (await listFiles({ cwd: root, packageManager: PackageManager.None }))
        .map(file => file.replaceAll("\\", "/")).sort();
    const existingVsix = `dist/${manifest.name}-${manifest.version}.vsix`;
    return {
        environment: {
            node: process.version,
            platform: process.platform,
            arch: process.arch,
            osRelease: release(),
            cpu: cpus()[0]?.model ?? null
        },
        methodology: { warmup: WARMUP, samples: SAMPLES, cacheHitsPerSample: CACHE_BATCH },
        analysis,
        artifacts: {
            extension,
            cli,
            webview: {
                files: frontendFiles.length,
                bytes: frontendSizes.reduce((total, file) => total + file.size, 0),
                javascriptFiles: frontendFiles.filter(file => file.endsWith(".js")).length,
                entryAndLazyBundles: await Promise.all(webviewBundles.map(file => bundle(root, file)))
            },
            vsceInventory: { files: vsixFiles.length, paths: vsixFiles },
            localVsix: existsSync(path.join(root, existingVsix)) ? await bundle(root, existingVsix, false) : null
        }
    };
}

function measureSource(id, sourceCode) {
    const service = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost: ast => new CostAnalysisVisitor().costAnalysis(ast)
    });
    const document = { uri: id, version: 0, getText: () => sourceCode };
    try {
        const first = measureVersion(service, document);
        for (let index = 0; index < WARMUP; index += 1) {
            measureVersion(service, document);
        }
        const samples = Array.from({ length: SAMPLES }, () => measureVersion(service, document));
        return {
            id,
            sourceSha256: createHash("sha256").update(sourceCode).digest("hex"),
            lines: sourceCode.trimEnd().split("\n").length,
            sourceBytes: Buffer.byteLength(sourceCode),
            first: { analysisMs: round(first.analysisMs), costMs: round(first.costMs) },
            analysisMs: percentiles(samples.map(sample => sample.analysisMs)),
            costMs: percentiles(samples.map(sample => sample.costMs)),
            cacheHitUs: percentiles(samples.map(sample => sample.cacheHitUs))
        };
    } finally {
        service.dispose();
    }
}

function measureVersion(service, document) {
    document.version += 1;
    let start = performance.now();
    const snapshot = service.analyzeDocument(document);
    const analysisMs = performance.now() - start;
    if (!snapshot.ok || snapshot.hasCostAnalysis) {
        throw new Error(`Snapshot inválido o costo no diferido en ${document.uri}.`);
    }

    start = performance.now();
    let hit;
    for (let index = 0; index < CACHE_BATCH; index += 1) {
        hit = service.analyzeDocument(document);
    }
    const cacheHitUs = (performance.now() - start) * 1000 / CACHE_BATCH;
    if (hit !== snapshot) {
        throw new Error(`La muestra de caché no reutilizó el snapshot de ${document.uri}.`);
    }

    start = performance.now();
    const cost = snapshot.getCostAnalysisResult();
    const costMs = performance.now() - start;
    if (!cost.ok) {
        throw new Error(`Falló el análisis de costo de ${document.uri}.`);
    }
    return { analysisMs, cacheHitUs, costMs };
}

function percentiles(values) {
    const ordered = [...values].sort((left, right) => left - right);
    const at = quantile => round(ordered[Math.ceil(quantile * ordered.length) - 1]);
    return { p50: at(0.5), p95: at(0.95) };
}

function round(value) {
    return Math.round(value * 1000) / 1000;
}

function syntheticSource() {
    const functions = Array.from({ length: 20 }, (_, index) => [
        `SUMAR_${index}(n)`,
        "    total = 0",
        "    para i = 1 hasta n",
        "        si i > 2",
        "            total = total + i",
        "    retornar total"
    ].join("\n"));
    return [...functions, "Principal()\n    escribir SUMAR_19(10)"].join("\n\n") + "\n";
}

async function relativeFiles(root, directory) {
    const base = path.join(root, directory);
    const entries = await readdir(base, { withFileTypes: true, recursive: true });
    return entries.filter(entry => entry.isFile()).map(entry =>
        path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")
    ).sort();
}

async function bundle(root, file, gzip = true) {
    const contents = await readFile(path.join(root, file));
    return {
        file,
        bytes: contents.length,
        ...(gzip ? { gzipBytes: gzipSync(contents).length } : {}),
        sha256: createHash("sha256").update(contents).digest("hex")
    };
}
