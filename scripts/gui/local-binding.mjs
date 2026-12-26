// Modo sin red de los ensayos nativos: `--node-gtk <carpeta>` toma el binario de un node-gtk ya instalado.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp } from "node:fs/promises";
import path from "node:path";

/** Separa la opción de los demás argumentos. */
export function readLocalBinding(args = process.argv.slice(2)) {
    // Ignorar una opción mal escrita haría el ensayo completo, con la descarga de node-gtk.
    const unknown = args.find(argument => argument.startsWith("-") && argument !== "--node-gtk");
    assert.equal(unknown, undefined, `Opción desconocida: ${unknown}. Con un node-gtk ya instalado, usa --node-gtk <carpeta>.`);
    const index = args.indexOf("--node-gtk");
    if (index === -1) { return { positional: args, folder: null }; }
    assert.ok(args[index + 1], "Indica la carpeta que contiene node-gtk ya instalado.");
    process.env.npm_config_offline = "true"; // Lo heredan todos los procesos de npm.
    return { positional: args.toSpliced(index, 2), folder: path.resolve(args[index + 1]) };
}

/** URL del módulo node-gtk que resuelve esa carpeta. */
export function localEntryUrl(folder) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", "console.log(import.meta.resolve('node-gtk'))"],
        { cwd: folder, encoding: "utf8", windowsHide: true, timeout: 10_000 });
    assert.equal(result.status, 0, "No se pudo resolver node-gtk.");
    return result.stdout.trim();
}

/** Instala desde la caché de npm. El script de node-gtk descargaría su binario: no se ejecuta. */
export const OFFLINE_INSTALL = Object.freeze(["ci", "--no-audit", "--no-fund", "--offline", "--ignore-scripts"]);

export async function copyLocalBinding(folder, project) {
    if (!folder) { return; }
    const binding = root => path.join(root, "node_modules", "node-gtk", "lib", "binding");
    await cp(binding(folder), binding(project), { recursive: true });
}

export const LOCAL_BINDING_LIMIT = "npm ci con red: el binario de node-gtk se copió de una instalación local";
