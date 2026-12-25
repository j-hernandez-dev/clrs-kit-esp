import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));

/**
 * Archivo donde un ensayo guarda su informe, siempre dentro del repositorio.
 * Se comprueba al empezar: un ensayo puede durar minutos.
 */
export function evidenceFile(argument) {
    if (argument === undefined) {
        return { async save() {} };
    }

    const file = path.resolve(argument);
    const relative = path.relative(repository, file);

    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error("La evidencia debe guardarse dentro del repositorio.");
    }

    return { save: report => writeFile(file, JSON.stringify(report, null, 2) + "\n") };
}
