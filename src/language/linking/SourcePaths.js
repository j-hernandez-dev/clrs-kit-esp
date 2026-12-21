/**
 * Aritmética de rutas de archivos CLRS sin depender de Node.
 *
 * Una ruta normalizada es absoluta, usa «/» como separador y no contiene
 * segmentos «.» ni «..». En Windows empieza con la letra de unidad en
 * mayúscula («C:/carpeta/main.clrs»); en los demás sistemas, con «/».
 * Los resolutores de fuentes devuelven sus identificadores con esta forma.
 */

const DRIVE_ROOT = /^([A-Za-z]):\//u;

/**
 * Normaliza una ruta absoluta. Devuelve null si no es absoluta o si es una
 * ruta de red («//servidor»), que no se admite.
 *
 * @param {string} path
 * @returns {string|null}
 */
export function normalizeSourcePath(path) {
    if (typeof path !== "string" || path === "") {
        return null;
    }

    const slashed = path.replaceAll("\\", "/");
    let root;
    let rest;

    const drive = DRIVE_ROOT.exec(slashed);

    if (drive != null) {
        root = `${drive[1].toUpperCase()}:/`;
        rest = slashed.slice(3);
    } else if (slashed.startsWith("/") && !slashed.startsWith("//")) {
        root = "/";
        rest = slashed.slice(1);
    } else {
        return null;
    }

    return root + collapseSegments(rest.split("/")).join("/");
}

/**
 * Clave para comparar rutas de archivos que pueden venir escritas de forma
 * distinta (por ejemplo, del editor y del disco): normalizada y, en una
 * unidad de Windows, sin distinguir mayúsculas. null si no es absoluta.
 *
 * @param {string} path
 * @returns {string|null}
 */
export function sourcePathKey(path) {
    const normalized = normalizeSourcePath(path);

    if (normalized == null) {
        return null;
    }

    return DRIVE_ROOT.test(normalized)
        ? normalized.toLowerCase()
        : normalized;
}

/** Raíz de la unidad de una ruta normalizada: «C:/» o «/». */
export function sourceRoot(sourceId) {
    const drive = DRIVE_ROOT.exec(sourceId);

    return drive == null ? "/" : drive[0];
}

/** Carpeta que contiene un archivo, con «/» final. */
export function sourceDirectory(sourceId) {
    const root = sourceRoot(sourceId);
    const index = sourceId.lastIndexOf("/");

    return index < root.length
        ? root
        : sourceId.slice(0, index + 1);
}

/** Nombre del archivo, sin carpetas. */
export function sourceBaseName(sourceId) {
    return sourceId.slice(sourceId.lastIndexOf("/") + 1);
}

/**
 * Ruta que nombra un `incluir` escrito en el archivo `fromSourceId`:
 * «./» y «../» parten de su carpeta y «/», de la raíz de su unidad.
 * La ruta debe tener una forma válida (ver `includePathProblem`).
 *
 * @param {string} fromSourceId ruta normalizada del archivo que incluye
 * @param {string} specifier ruta tal como se escribió
 * @returns {string} ruta normalizada del archivo incluido
 */
export function resolveIncludeTarget(fromSourceId, specifier) {
    const base = specifier.startsWith("/")
        ? sourceRoot(fromSourceId)
        : sourceDirectory(fromSourceId);

    return normalizeSourcePath(base + specifier.replace(/^\/+/u, ""));
}

/**
 * Nombre legible de un archivo respecto de una carpeta: «lib/util.clrs»,
 * «../comun/mat.clrs». Si están en unidades distintas, la ruta completa.
 *
 * @param {string} directory carpeta con «/» final
 * @param {string} sourceId ruta normalizada
 */
export function relativeSourcePath(directory, sourceId) {
    if (sourceRoot(directory) !== sourceRoot(sourceId)) {
        return sourceId;
    }

    const from = directory.slice(sourceRoot(directory).length).split("/").filter(Boolean);
    const to = sourceId.slice(sourceRoot(sourceId).length).split("/").filter(Boolean);
    let shared = 0;

    while (
        shared < from.length &&
        shared < to.length - 1 &&
        from[shared] === to[shared]
    ) {
        shared += 1;
    }

    return [
        ...from.slice(shared).map(() => ".."),
        ...to.slice(shared)
    ].join("/");
}

function collapseSegments(segments) {
    const result = [];

    for (const segment of segments) {
        if (segment === "" || segment === ".") {
            continue;
        }

        if (segment === "..") {
            result.pop();
            continue;
        }

        result.push(segment);
    }

    return result;
}
