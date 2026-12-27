import { NodeSourceResolver } from "../../src/api/host/execution.js";
import { normalizeSourcePath, sourcePathKey } from "../../src/api/host/language.js";

/**
 * Resolutor de fuentes del editor: un archivo incluido que está abierto se
 * lee de su buffer, aunque tenga cambios sin guardar; los demás, del disco.
 *
 * Qué archivo es cada ruta lo decide el disco, pero su identidad es la ruta con
 * la que lo muestra el editor. Si el proyecto se abrió por un enlace simbólico,
 * una unidad de `subst` o un nombre corto de Windows, la ruta real sería otro
 * documento para VS Code: sin sus cambios, sus breakpoints ni su cobertura.
 */
export class VSCodeSourceResolver {
    #folders = [];
    #foldersKey = null;
    /** La ruta que se dio a cada archivo de fuera de las carpetas abiertas. */
    #outside = new Map();

    constructor({ vscodeApi, diskResolver = new NodeSourceResolver() }) {
        this.vscode = vscodeApi;
        this.diskResolver = diskResolver;
    }

    /** Las mismas rutas con lo que está guardado, que es lo que ejecuta la CLI. */
    get saved() {
        return {
            canonicalize: path => this.canonicalize(path),
            read: sourceId => this.diskResolver.read(sourceId)
        };
    }

    canonicalize(path) {
        const real = this.diskResolver.canonicalize(path) ?? this.#canonicalizeAbove(path);

        return real == null || real === path ? real : this.#openedPath(path, real);
    }

    read(sourceId) {
        const document = this.findOpenDocument(sourceId);

        return document == null
            ? this.diskResolver.read(sourceId)
            : document.getText();
    }

    async readIfChanged(sourceId, stamp) {
        const document = this.findOpenDocument(sourceId);

        return document == null
            ? this.diskResolver.readIfChanged(sourceId, stamp)
            : { text: document.getText(), stamp: null };
    }

    listDirectory(directory) {
        return this.diskResolver.listDirectory(directory);
    }

    findOpenDocument(sourceId) {
        const key = sourcePathKey(sourceId);

        return (this.vscode.workspace.textDocuments ?? []).find(document =>
            document.isClosed !== true &&
            document.uri?.scheme === "file" &&
            sourcePathKey(document.uri.fsPath) === key
        ) ?? null;
    }

    #openedPath(path, real) {
        if (this.findOpenDocument(path) != null) {
            return withDiskCase(path, real);
        }

        const folder = this.#workspaceFolders().find(item => real.startsWith(item.real));

        if (folder != null) {
            return folder.opened + real.slice(folder.real.length);
        }

        // Dos rutas del mismo archivo deben dar la misma identidad: vale la primera.
        if (!this.#outside.has(real)) {
            this.#outside.set(real, withDiskCase(path, real));
        }

        return this.#outside.get(real);
    }

    /**
     * `../otro.clrs` desde una carpeta enlazada: el sistema sube desde la carpeta
     * real, así que el archivo puede estar junto a ella y no junto al enlace.
     */
    #canonicalizeAbove(path) {
        const links = [
            ...this.#workspaceFolders(),
            ...[...this.#outside].map(([real, opened]) => linkedFolders(opened, real))
        ].filter(({ opened, real }) => opened !== real);

        for (let { opened, real } of links) {
            while ((opened = parentFolder(opened)) != null && (real = parentFolder(real)) != null) {
                const found = path.startsWith(opened)
                    ? this.diskResolver.canonicalize(real + path.slice(opened.length))
                    : null;

                if (found != null) {
                    return found;
                }
            }
        }

        return null;
    }

    /** Las carpetas abiertas y su ruta real, de la más profunda a la más general. */
    #workspaceFolders() {
        const paths = (this.vscode.workspace.workspaceFolders ?? [])
            .filter(({ uri }) => uri?.scheme === "file")
            .map(({ uri }) => normalizeSourcePath(uri.fsPath))
            .filter(path => path != null);
        const key = paths.join("|");

        if (key !== this.#foldersKey) {
            this.#foldersKey = key;
            this.#folders = paths
                .map(path => path.endsWith("/") ? path : `${path}/`)
                .map(opened => ({ opened, real: this.diskResolver.canonicalizeDirectory?.(opened) ?? opened }))
                .sort((left, right) => right.real.length - left.real.length);
        }

        return this.#folders;
    }
}

/** Una ruta con las mayúsculas del disco, que Windows no distingue. */
function withDiskCase(path, real) {
    if (!/^[A-Z]:\//u.test(path)) {
        return path;
    }

    const segments = path.split("/");
    const stored = real.split("/");

    for (let index = 1; segments.at(-index)?.toLowerCase() === stored.at(-index)?.toLowerCase() && index < segments.length; index += 1) {
        segments[segments.length - index] = stored.at(-index);
    }

    return segments.join("/");
}

/** Las carpetas en que se separan dos rutas del mismo archivo: el enlace y su destino. */
function linkedFolders(opened, real) {
    let folder = parentFolder(opened);
    let target = parentFolder(real);

    while (folder != null && target != null && folderName(folder) === folderName(target)) {
        folder = parentFolder(folder);
        target = parentFolder(target);
    }

    return { opened: folder ?? opened, real: target ?? real };
}

/** La carpeta que contiene una ruta, con «/» final, o null en la raíz. */
function parentFolder(path) {
    const end = path.replace(/\/$/u, "").lastIndexOf("/");

    return end < 0 || path.length <= 1 ? null : path.slice(0, end + 1);
}

function folderName(path) {
    return /([^/]*)\/$/u.exec(path)?.[1] ?? "";
}
