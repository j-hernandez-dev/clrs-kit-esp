import {
    readFileSync,
    realpathSync,
    statSync
} from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { removeByteOrderMark } from "./ByteOrderMark.js";

/**
 * Resolutor de fuentes sobre el disco local, para el CLI y el Extension Host.
 *
 * La identidad de un archivo es su ruta real: sigue los enlaces simbólicos y,
 * en Windows, toma las mayúsculas del disco. Así «./Util.clrs» y
 * «./util.clrs» son el mismo archivo. Las rutas usan la forma normalizada del
 * enlazador: «/» como separador y la unidad en mayúscula.
 *
 * En una unidad de red asignada, Windows da la ruta real como «//servidor»,
 * que no pertenece a ninguna unidad: ahí se conserva la letra asignada.
 */
export class NodeSourceResolver {

    constructor({
        realpath = realpathSync.native,
        logicalPath = realpathSync,
        stat = statSync,
        readFile = readFileSync,
        readDirectory = readdir
    } = {}) {
        this.realpath = realpath;
        this.logicalPath = logicalPath;
        this.stat = stat;
        this.readFile = readFile;
        this.readDirectory = readDirectory;
    }

    canonicalize(path) {
        const real = this.#locate(path);

        return real?.isFile ? real.path : null;
    }

    /** La ruta real de una carpeta, con «/» final, o null si no existe. */
    canonicalizeDirectory(path) {
        const real = this.#locate(path);

        return real?.isFile === false ? real.path.replace(/\/?$/u, "/") : null;
    }

    #locate(path) {
        try {
            const native = this.realpath(path);
            const real = isNetworkPath(native) && !isNetworkPath(path)
                ? this.logicalPath(path)
                : native;

            return { path: toSourcePath(real), isFile: this.stat(real).isFile() };
        } catch (error) {
            if (isMissing(error)) {
                return null;
            }

            throw error;
        }
    }

    read(sourceId) {
        return removeByteOrderMark(this.readFile(sourceId, "utf8"));
    }

    async readIfChanged(sourceId, stamp = null) {
        const { mtimeMs, ctimeMs, size } = await stat(sourceId);
        const current = `${mtimeMs}:${ctimeMs}:${size}`;

        return current === stamp ? null : { text: removeByteOrderMark(await readFile(sourceId, "utf8")), stamp: current };
    }

    async listDirectory(directory) {
        const files = [];
        const directories = [];
        let entries = [];

        try {
            entries = await this.readDirectory(directory, { withFileTypes: true });
        } catch {
            // Sin permiso o ya borrada: no aporta archivos.
        }

        for (const entry of entries) {
            if (entry.isFile()) {
                files.push(directory + entry.name);
            } else if (entry.isDirectory()) {
                directories.push(`${directory}${entry.name}/`);
            }
        }

        return { files, directories };
    }
}

/** Misma forma que `normalizeSourcePath` para una ruta ya absoluta y real. */
function toSourcePath(path) {
    const slashed = path.replaceAll("\\", "/");

    return /^[a-z]:\//u.test(slashed)
        ? slashed[0].toUpperCase() + slashed.slice(1)
        : slashed;
}

function isNetworkPath(path) {
    return /^[\\/]{2}/u.test(path);
}

function isMissing(error) {
    return [
        "ENOENT",
        "ENOTDIR",
        "EISDIR",
        "ENAMETOOLONG",
        "EINVAL"
    ].includes(error?.code);
}
