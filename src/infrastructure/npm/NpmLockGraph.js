const PACKAGE = "(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*";
const PACKAGE_NAME = new RegExp(`^${PACKAGE}$`, "u");
const PACKAGE_KEY = new RegExp(`^node_modules/${PACKAGE}(?:/node_modules/${PACKAGE})*$`, "u");
const NPM_ALIAS = new RegExp(`^npm:${PACKAGE}@(.+)$`, "u");
const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const INTEGRITY_LENGTH = Object.freeze({ sha256: 32, sha384: 48, sha512: 64 });
const MAP_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"];

/** npm puede expresar una dependencia simultáneamente dev y opcional con esta marca exclusiva. */
export function isDevelopmentPackageEntry(entry) {
    return entry?.dev === true || entry?.devOptional === true;
}

/** Grafo npm cerrado y transportable: sólo registros npm con HTTPS e integridad. */
export function validNpmLockGraph(packages, { roots, developmentOnly = false, rejectPackage = () => false }) {
    if (!isRecord(packages) || !validDependencyMap(roots, rejectPackage)) { return false; }
    for (const [key, entry] of Object.entries(packages)) {
        if (key === "") { continue; }
        if (!PACKAGE_KEY.test(key) || key.includes("..") || rejectPackage(key)
            || !isRecord(entry) || entry.link === true
            || (developmentOnly && !isDevelopmentPackageEntry(entry))
            || (entry.name !== undefined && (typeof entry.name !== "string" || !PACKAGE_NAME.test(entry.name)))
            || typeof entry.version !== "string" || !VERSION.test(entry.version) || !validResolvedUrl(entry.resolved)
            || !validIntegrity(entry.integrity)
            || !MAP_FIELDS.every(field => entry[field] === undefined || validDependencyMap(entry[field], rejectPackage))) {
            return false;
        }
    }

    const reachable = new Set();
    const queue = [];
    const add = (owner, name, required) => {
        const key = resolveDependency(owner, name, packages);
        if (key == null) { return !required; }
        if (!reachable.has(key)) { reachable.add(key); queue.push(key); }
        return true;
    };
    for (const name of Object.keys(roots)) {
        if (!add("", name, true)) { return false; }
    }
    for (const key of queue) {
        const entry = packages[key];
        for (const field of MAP_FIELDS) {
            for (const name of Object.keys(entry[field] ?? {})) {
                const required = field === "dependencies" && !Object.hasOwn(entry.optionalDependencies ?? {}, name);
                if (!add(key, name, required)) { return false; }
            }
        }
    }
    return Object.keys(packages).every(key => key === "" || reachable.has(key));
}

/** npm v2 también lleva una representación antigua; no debe contradecir la política de transporte. */
export function validLegacyNpmLockTree(tree, packages) {
    if (tree === undefined) { return true; }
    const queue = [[tree, ""]];
    const seen = new Set();
    for (const [entries, parent] of queue) {
        if (!isRecord(entries) || seen.has(entries)) { return false; }
        seen.add(entries);
        for (const [name, entry] of Object.entries(entries)) {
            const key = parent ? `${parent}/node_modules/${name}` : `node_modules/${name}`;
            const declared = typeof entry?.version === "string" ? NPM_ALIAS.exec(entry.version)?.[1] ?? entry.version : null;
            const modern = packages?.[key];
            if (!PACKAGE_NAME.test(name) || !isRecord(entry) || entry.link === true
                || declared !== modern?.version || entry.resolved !== modern?.resolved || entry.integrity !== modern?.integrity
                || (entry.requires !== undefined && !validDependencyMap(entry.requires))) { return false; }
            if (entry.dependencies !== undefined) { queue.push([entry.dependencies, key]); }
        }
    }
    return true;
}

export function validVersionForRange(version, range) {
    const parsed = /^([0-9]+)\.([0-9]+)\.([0-9]+)$/u.exec(version ?? "");
    const minimum = /^\^([0-9]+)\.([0-9]+)\.([0-9]+)$/u.exec(range ?? "");
    if (!parsed || !minimum) { return false; }
    const actual = parsed.slice(1).map(Number), floor = minimum.slice(1).map(Number);
    if (actual[0] !== floor[0]) { return false; }
    return actual[1] > floor[1] || (actual[1] === floor[1] && actual[2] >= floor[2]);
}

export function isRecord(value) {
    return value != null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

function resolveDependency(requester, name, packages) {
    let current = requester;
    while (current) {
        const candidate = `${current}/node_modules/${name}`;
        if (Object.hasOwn(packages, candidate)) { return candidate; }
        const parentIndex = current.lastIndexOf("/node_modules/");
        current = parentIndex < 0 ? "" : current.slice(0, parentIndex);
    }
    const rootCandidate = `node_modules/${name}`;
    return Object.hasOwn(packages, rootCandidate) ? rootCandidate : null;
}

function validDependencyMap(value, rejectPackage = () => false) {
    return isRecord(value) && Object.entries(value).every(([name, specifier]) => {
        if (!PACKAGE_NAME.test(name) || rejectPackage(name) || typeof specifier !== "string" || !specifier.trim()) { return false; }
        // npm puede usar alias hacia paquetes npm. No se admiten transportes
        // git/file/workspace ni barras fuera del nombre de un alias.
        const alias = NPM_ALIAS.exec(specifier);
        if (alias && rejectPackage(specifier.slice(4, specifier.lastIndexOf("@")))) { return false; }
        return /^[A-Za-z0-9.*|+~^<>= \t-]+$/u.test(alias?.[1] ?? specifier);
    });
}

function validResolvedUrl(value) {
    if (typeof value !== "string" || !/^https:\/\//iu.test(value) || /[?#\\\s]/u.test(value)) { return false; }
    try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname.length > 0 && !url.username && !url.password;
    } catch { return false; }
}

function validIntegrity(value) {
    if (typeof value !== "string") { return false; }
    const match = /^(sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})$/u.exec(value ?? "");
    if (!match) { return false; }
    const bytes = Buffer.from(match[2], "base64");
    return bytes.length === INTEGRITY_LENGTH[match[1]]
        && bytes.toString("base64").replace(/=+$/u, "") === match[2].replace(/=+$/u, "");
}
