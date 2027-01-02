import { execFile } from "node:child_process";
import path from "node:path";

import { ApplicationError } from "../../src/api/shared/application.js";

/** Lo que `clrs` puede crear a partir de un programa, con la orden que lo hace. */
export const Product = Object.freeze({ COMPILED: "compilar", EXECUTABLE: "exportar" });

const CREATED = /^✓ Se creó (?<file>.+) \((?<size>[^()]+)\)\.$/mu;
// Lo demás que dice al terminar no cambia lo que hay que hacer.
const ABOUT_ICON = /icono/u;

/**
 * Crea un archivo junto al programa, con el mismo nombre. Si ya había uno, lo sustituye.
 *
 * No pasa por una terminal: así da igual qué caracteres tenga la ruta y cuál sea la terminal.
 *
 * @param {import("./SdkLocator.js").Sdk} sdk
 * @param {{ product: string, filePath: string, run?: typeof execFile }} options
 * @returns {Promise<{ filePath: string, size: string, notes: string[] }>}
 */
export function generate(sdk, { product, filePath, run = execFile }) {
    return new Promise((resolve, reject) => {
        run(sdk.command, [product, filePath], { cwd: path.dirname(filePath), windowsHide: true }, (error, output, complaint) => {
            const created = CREATED.exec(output)?.groups;

            if (error == null && created != null) {
                const notes = output.split("\n").map(line => line.trim()).filter(line => ABOUT_ICON.test(line));

                resolve({ filePath: path.resolve(path.dirname(filePath), created.file), size: created.size, notes });
            } else { reject(new ApplicationError(explain(complaint) || "CLRS SDK no pudo crear el archivo.", { code: "CLRS_GENERATION_FAILED", cause: error })); }
        });
    });
}

/** Sus errores ocupan varias líneas. En un aviso van seguidas, y cada una termina en punto. */
function explain(complaint) {
    return complaint.replace(/^✕ /u, "").split("\n").map(line => line.trim()).filter(line => line !== "")
        .map(line => /[.:;!?»]$/u.test(line) ? line : `${line}.`).join(" ");
}
