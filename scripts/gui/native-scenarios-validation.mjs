// Ejecuta con GTK real los escenarios del corpus y compara su salida con la que da el doble.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { compileScenario, corpus, expectedOutput, runMinimumMatrix, scenarioProcess, scenarioSource } from "../../test/fixtures/gui/ScenarioRunner.js";

const binding = process.argv[2];
const { default: gi } = await import(binding);
const Gtk = gi.require("Gtk", "4.0");
const root = await mkdtemp(path.join(os.tmpdir(), "clrs-gui-scenarios ñ-"));
const checks = [], skipped = [];
try {
    for (const scenario of corpus.scenarios) {
        if (!scenario.gui) { continue; }
        // Sólo el doble puede contestar un diálogo del sistema.
        if (scenario.answeredByDouble) { skipped.push(scenario.id); continue; }
        const { args, env } = await scenarioProcess(scenario, { binding, entry: path.join(root, "programa.mjs"),
            generatedCode: compileScenario(await scenarioSource(scenario), binding).generatedCode });
        const result = spawnSync(process.execPath, args, { cwd: os.tmpdir(), env, encoding: "utf8", timeout: 60_000, windowsHide: true });
        assert.equal(result.error, undefined);
        assert.equal(result.status, 0, `${scenario.id}: ${result.stderr.slice(-4000)}`);
        assert.equal(result.stdout.replace(/\r\n/gu, "\n"), expectedOutput(scenario), scenario.id);
        assert.doesNotMatch(result.stderr, /UnhandledPromise|Gtk.*CRITICAL/u, scenario.id);
        checks.push(`scenario-${scenario.id}`);
    }
    const matrix = await runMinimumMatrix({ binding, directory: root, parallel: 4 });
    assert.deepEqual(matrix.failures, []);
    checks.push(`minimum-matrix-${matrix.cases.length}-cases`);
} finally { await rm(root, { recursive: true, force: true }); }
console.log(JSON.stringify({ ok: true, platform: process.platform, arch: process.arch, node: process.versions.node,
    gtk: [Gtk.getMajorVersion(), Gtk.getMinorVersion(), Gtk.getMicroVersion()].join("."), checks, skipped }));
