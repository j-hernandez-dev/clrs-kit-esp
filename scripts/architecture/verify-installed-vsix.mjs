import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath } from "@vscode/test-electron";
import { createVSCodeTestProfile } from "./vscode-test-profile.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const id = `${manifest.publisher}.${manifest.name}`;
const archive = path.resolve(process.argv[2] ?? path.join(root, "dist", `${manifest.name}-${manifest.version}.vsix`));
assert.match(archive, /\.vsix$/iu);
const archiveHash = createHash("sha256").update(await readFile(archive)).digest("hex");
const profile = createVSCodeTestProfile({ "extensions.autoUpdate": false, "update.mode": "none" });

try {
    const executable = await resolveInstallation();
    const profileArgs = ["--user-data-dir", profile.userData, "--extensions-dir", profile.extensions];
    const cli = await vsCodeCli(executable);
    const manage = (...args) => run(cli.executable, [...cli.prefix, ...profileArgs, ...args], {
        env: cli.env, windowsHide: true, timeout: 90_000
    });
    assert.equal((await manage("--list-extensions")).stdout.trim(), "", "El perfil de prueba debe comenzar vacío.");
    await manage("--install-extension", archive);
    assert.deepEqual((await manage("--list-extensions", "--show-versions")).stdout.trim().split(/\r?\n/u),
        [`${id}@${manifest.version}`]);

    const installed = path.join(profile.extensions, `${id}-${manifest.version}`);
    const installedManifest = JSON.parse(await readFile(path.join(installed, "package.json"), "utf8"));
    for (const field of ["name", "publisher", "version", "main", "engines", "activationEvents", "capabilities", "contributes"]) {
        assert.deepEqual(installedManifest[field], manifest[field], `Manifest publicado: ${field}`);
    }
    const resources = [
        manifest.main, manifest.icon, "extension-dist/clrs-cli.js", "frontend/dist/index.html",
        ...manifest.contributes.grammars.map(entry => entry.path),
        ...manifest.contributes.snippets.map(entry => entry.path),
        ...manifest.contributes.languages.map(entry => entry.configuration).filter(Boolean),
        ...manifest.contributes.chatInstructions.map(entry => entry.path)
    ];
    for (const file of resources) { await access(path.join(installed, file)); }
    const frontend = path.join(installed, "frontend", "dist");
    const html = await readFile(path.join(frontend, "index.html"), "utf8");
    const assets = [...html.matchAll(/(?:src|href)="(?:\.\/|\/)?(assets\/[^"]+)"/gu)].map(entry => entry[1]);
    assert.ok(assets.some(file => file.endsWith(".js")), "Falta el JavaScript que carga el Webview.");
    for (const file of assets) { await access(path.join(frontend, file)); }
    // Todo lo que se instala, no sólo lo que se sabe que falta o sobra.
    const contents = async folder => (await readdir(path.join(installed, folder))).sort();
    assert.deepEqual((await contents(".")).filter(name => name !== ".vsixmanifest"), [
        "LICENSE.txt", "changelog.md", "copilot", "extension", "extension-dist", "frontend", "package.json", "readme.md", "resources"
    ]);
    assert.deepEqual(await contents("extension"), ["getting-started", "images", "language-config", "snippets", "syntaxes"]);
    assert.deepEqual(await contents("extension-dist"), ["clrs-cli.js", "extension.js"]);
    assert.deepEqual(await contents("frontend"), ["dist"]);
    assert.deepEqual(await contents("resources/icons"), ["dark", "light"]);

    const program = path.join(profile.root, "programa.clrs");
    await writeFile(program, 'Principal()\n    escribir "CLRS_VSIX_SMOKE_OK"\n');
    const runCli = file => run(process.execPath, [path.join(installed, "extension-dist", "clrs-cli.js"), file], {
        cwd: profile.root, windowsHide: true, timeout: 30_000, env: { ...process.env, NO_COLOR: "1" }
    });
    assert.match((await runCli(program)).stdout, /^CLRS_VSIX_SMOKE_OK\r?$/mu);

    const tests = path.join(profile.root, "programa.prueba.clrs");
    await writeFile(tests, [
        'incluir "clrs.lib.tst"', 'incluir "./programa.clrs"', "", "ProbarPrincipal()", "    Principal()",
        '    AfirmarIgual(["CLRS_VSIX_SMOKE_OK"], ObtenerSalida())', ""
    ].join("\n"));
    assert.match((await runCli(tests)).stdout, /✓ Principal\r?\n[^]*✓ 1 pasó/u);

    const probe = path.join(root, "test", "extension-installed");
    const marker = path.join(profile.root, "checked.json");
    const host = await run(executable, [
        program, "--skip-welcome", "--skip-release-notes", "--skip-add-to-recently-opened",
        "--disable-updates", "--disable-workspace-trust", "--no-sandbox", "--disable-gpu-sandbox",
        ...profileArgs, "--extensionDevelopmentPath=" + probe,
        "--extensionTestsPath=" + path.join(probe, "probe.cjs")
    ], {
        timeout: 90_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
        env: {
            ...process.env, ELECTRON_RUN_AS_NODE: undefined,
            CLRS_VSIX_PROBE_ID: id,
            CLRS_VSIX_PROBE_VERSION: manifest.version,
            CLRS_VSIX_PROBE_INSTALLED: installed,
            CLRS_VSIX_PROBE_PROGRAM: program,
            CLRS_VSIX_PROBE_MARKER: marker
        }
    });
    const result = JSON.parse(await readFile(marker, "utf8"));
    assert.deepEqual(result, { version: manifest.version, language: "clrs-es", commands: true, diagram: true });
    const activationMs = Number(host.stdout.match(/CLRS Kit activated successfully \(([\d.]+) ms\)/u)?.[1]);
    console.log(JSON.stringify({
        extension: id, version: manifest.version, archive: path.basename(archive), sha256: archiveHash,
        platform: process.platform, arch: process.arch, activationMs: Number.isFinite(activationMs) ? activationMs : null,
        installed: true, cli: true, editor: result
    }));
} finally {
    profile.dispose();
}

async function resolveInstallation() {
    const localWindows = process.platform === "win32" && process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe") : null;
    const executable = process.env.VSCODE_EXECUTABLE_PATH || (localWindows && existsSync(localWindows) ? localWindows : null);
    if (executable) { await access(executable); }
    return executable || downloadAndUnzipVSCode("stable");
}

async function vsCodeCli(executable) {
    const launcher = resolveCliPathFromVSCodeExecutablePath(executable);
    if (process.platform !== "win32") { return { executable: launcher, prefix: [], env: process.env }; }

    // Usar el mismo entrypoint que el launcher oficial de Windows, sin cmd
    // ni concatenar rutas de usuario en una cadena de shell.
    const script = await readFile(launcher, "utf8");
    const entry = script.match(/"%~dp0\.\.\\((?:[a-f\d]+\\)?resources\\app\\out\\cli\.js)"/iu)?.[1];
    assert.ok(entry, "No se pudo resolver el entrypoint CLI de VS Code en Windows.");
    const cli = path.join(path.dirname(executable), entry);
    await access(cli);
    return { executable, prefix: [cli], env: { ...process.env, VSCODE_DEV: undefined, ELECTRON_RUN_AS_NODE: "1" } };
}
