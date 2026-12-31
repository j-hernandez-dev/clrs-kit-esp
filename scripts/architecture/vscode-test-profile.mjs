import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FIXTURE_ROOT = fileURLToPath(new URL("../../test/fixtures/extension-workspace/", import.meta.url));
const BASE_FIXTURES = ["programa.clrs", "programa.prueba.clrs"];
const NATIVE_FIXTURES = [
    ...BASE_FIXTURES, ".vscode/settings.json", "breakpoints-avanzados.clrs",
    "depuracion-avanzada.clrs", "jerarquia.clrs"
];

/**
 * La carpeta del CLRS SDK con el que se prueba: la que diga `CLRS_SDK` o, si no, la del compilado en `clrs-sdk`, junto a este
 * repositorio o, en GitHub, dentro de él. Vacía si no hay ninguno: se salta lo que lo necesita.
 */
export function findTestSdk() {
    const name = process.platform === "win32" ? "clrs.exe" : "clrs";
    const built = ["../../../", "../../"].flatMap(place => ["release", "debug"]
        .map(profile => fileURLToPath(new URL(`${place}clrs-sdk/target/${profile}`, import.meta.url))));
    const found = [process.env.CLRS_SDK, ...built].find(folder => folder && existsSync(path.join(folder, name))) ?? "";

    if (process.env.CLRS_SDK && found !== process.env.CLRS_SDK) {
        throw new Error(`CLRS_SDK no indica la carpeta de «clrs»: ${process.env.CLRS_SDK}`);
    }

    return found;
}

/** Ambos escenarios de confianza arrancan sin datos heredados de otra sesión. */
export function createVSCodeTestProfile(settings = {}) {
    // La ruta real, sin enlaces ni nombres cortos de Windows (`RUNNER~1`), que
    // VS Code y el enlazador escribirían de otra forma.
    const parent = realpathSync.native(os.tmpdir());
    const prefix = "clrs-vscode-test-";
    const root = mkdtempSync(path.join(parent, prefix));
    const userData = path.join(root, "profile");
    const extensions = path.join(root, "extensions");

    function dispose() {
        if (path.dirname(root) !== parent || !path.basename(root).startsWith(prefix)) {
            throw new Error("Ruta inesperada del perfil desechable de VS Code.");
        }
        rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }

    try {
        mkdirSync(path.join(userData, "User"), { recursive: true });
        mkdirSync(extensions);
        writeFileSync(path.join(userData, "User", "settings.json"), JSON.stringify({
            "chat.disableAIFeatures": true,
            "files.autoSave": "off",
            // El diálogo del sistema no se puede contestar desde una prueba.
            "files.simpleDialog.enable": true,
            "telemetry.telemetryLevel": "off",
            "window.closeWhenEmpty": false,
            "workbench.startupEditor": "none",
            "clrs.sdk.carpeta": findTestSdk(),
            ...settings
        }));
        return Object.freeze({ root, userData, extensions, dispose });
    } catch (error) {
        dispose();
        throw error;
    }
}

/** Los tests pueden guardar y generar archivos, pero únicamente en su copia. */
export function createVSCodeTestWorkspace(profile, { restricted = false } = {}) {
    const source = process.env.CLRS_TEST_FIXTURE_ROOT || FIXTURE_ROOT;
    const workspace = path.join(profile.root, "workspace");
    mkdirSync(workspace);
    for (const file of restricted ? BASE_FIXTURES : NATIVE_FIXTURES) {
        const target = path.join(workspace, file);
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(path.join(source, file), target);
    }
    return workspace;
}
