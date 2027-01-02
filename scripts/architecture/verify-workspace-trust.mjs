import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { downloadAndUnzipVSCode } from "@vscode/test-electron";
import { createVSCodeTestProfile, createVSCodeTestWorkspace, findTestSdk } from "./vscode-test-profile.mjs";

// test-electron añade --disable-workspace-trust incluso cuando launchArgs no
// lo incluye. Esta prueba inicia un perfil desechable sin ese argumento.
const project = fileURLToPath(new URL("../../", import.meta.url));
const bundledExtension = path.join(project, "extension-dist", "extension.js");
assert.ok(existsSync(bundledExtension), "Compila CLRS Kit Español antes de ejecutar esta prueba de Extension Host.");
const executable = await resolveInstallation();
const profile = createVSCodeTestProfile({
    "security.workspace.trust.enabled": true,
    "security.workspace.trust.startupPrompt": "never",
    "security.workspace.trust.banner": "never"
});
const sandbox = profile.root;

try {
    const workspace = createVSCodeTestWorkspace(profile, { restricted: true });
    const marker = path.join(sandbox, "checked.json");

    await runCode(executable, [
        workspace,
        "--skip-welcome", "--skip-release-notes", "--skip-add-to-recently-opened",
        "--disable-updates", "--disable-extensions", "--no-sandbox", "--disable-gpu-sandbox",
        "--user-data-dir=" + profile.userData, "--extensions-dir=" + profile.extensions,
        "--extensionDevelopmentPath=" + project,
        "--extensionTestsPath=" + path.join(project, "test", "extension-trust", "workspace-trust.cjs")
    ], { CLRS_TRUST_TEST_MARKER: marker, CLRS_SDK: findTestSdk(), COPILOT_HOME: path.join(sandbox, "copilot") });

    assert.deepEqual(JSON.parse(await readFile(marker, "utf8")), { trusted: false, completed: true });
    console.log("Extension Host: comprobación con Workspace Trust activo y workspace restringido superada.");
} finally {
    profile.dispose();
}

async function resolveInstallation() {
    const configured = process.env.VSCODE_EXECUTABLE_PATH;
    if (configured) {
        assert.ok(existsSync(configured), "VSCODE_EXECUTABLE_PATH no apunta a una instalación.");
        return configured;
    }
    const windowsLocal = process.platform === "win32" && process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe") : null;
    return windowsLocal && existsSync(windowsLocal) ? windowsLocal : downloadAndUnzipVSCode("stable");
}

function runCode(executable, argumentsList, testEnvironment) {
    return new Promise((resolve, reject) => {
        const child = spawn(executable, argumentsList, {
            env: { ...process.env, ...testEnvironment, ELECTRON_RUN_AS_NODE: undefined },
            stdio: "inherit",
            windowsHide: true,
            timeout: 90_000
        });
        child.once("error", reject);
        child.once("exit", (code, signal) =>
            code === 0 ? resolve() : reject(new Error("Extension Host restringido terminó con: " + (code ?? signal))));
    });
}
