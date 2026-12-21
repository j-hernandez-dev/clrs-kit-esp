import {
    readFileSync,
    realpathSync,
    statSync
} from "node:fs";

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
        readFile = readFileSync
    } = {}) {
        this.realpath = realpath;
        this.logicalPath = logicalPath;
        this.stat = stat;
        this.readFile = readFile;
    }

    canonicalize(path) {
        try {
            const native = this.realpath(path);
            const real = isNetworkPath(native) && !isNetworkPath(path)
                ? this.logicalPath(path)
                : native;

            return this.stat(real).isFile()
                ? toSourcePath(real)
                : null;
        } catch (error) {
            if (isMissing(error)) {
                return null;
            }

            throw error;
        }
    }

    read(sourceId) {
        return this.readFile(sourceId, "utf8");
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
