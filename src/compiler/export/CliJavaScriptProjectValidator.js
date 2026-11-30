import { PORTABLE_PACKAGING_CONTRACT as portable } from "./PortablePackagingContract.js";
import { validCliJavaScriptProjectManifest } from "./JavaScriptProjectDescriptor.js";

import { isRecord, isDevelopmentPackageEntry, validVersionForRange, validNpmLockGraph } from "../../infrastructure/npm/NpmLockGraph.js";

const FORBIDDEN_GUI_TEXT = /node-gtk|bootstrap\.cjs|prepare-packable\.cjs|\.packable\.js|gtk-binding/iu;

/** Valida el snapshot CLI completo sin depender del sistema de archivos. */
export function validCliJavaScriptProjectSnapshot({ descriptor, generatedCode,
    entryText, manifestText, lockText } = {}) {
    if (!descriptor || typeof generatedCode !== "string" || entryText !== generatedCode
        || typeof manifestText !== "string" || typeof lockText !== "string") { return false; }
    const canonicalManifest = JSON.stringify(descriptor.manifest, null, 2) + "\n";
    if (manifestText !== canonicalManifest) { return false; }
    try {
        const manifest = JSON.parse(manifestText);
        const lock = JSON.parse(lockText);
        return validCliJavaScriptProjectManifest(manifest, descriptor)
            && validCliJavaScriptProjectLock(lock, manifest);
    } catch { return false; }
}

/** Lock npm v3 reproducible del perfil CLI, cerrado sobre el grafo de pkg. */
export function validCliJavaScriptProjectLock(lock, manifest) {
    if (process.env.CLRS_DEBUG_EXPORT_LOCK === "1") {
        const packages = isRecord(lock?.packages) ? lock.packages : {};
        const root = packages[""];
        const pkg = packages[`node_modules/${portable.dependency.name}`];
        const summarize = entry => entry ? {
            name: entry.name ?? null, version: entry.version ?? null,
            dev: entry.dev === true, devOptional: entry.devOptional === true, optional: entry.optional === true,
            httpsResolved: typeof entry.resolved === "string" && entry.resolved.startsWith("https://"),
            hasIntegrity: typeof entry.integrity === "string",
            dependencies: Object.keys(entry.dependencies ?? {}),
            optionalDependencies: Object.keys(entry.optionalDependencies ?? {}),
            peerDependencies: Object.keys(entry.peerDependencies ?? {})
        } : null;
        console.error("[CLRS_DEBUG_EXPORT_LOCK_CLI_INPUT]", JSON.stringify({
            lockType: lock === null ? "null" : typeof lock,
            lockKeys: lock && typeof lock === "object" ? Object.keys(lock) : [],
            lockfileVersion: lock?.lockfileVersion, requires: lock?.requires,
            topLevelNameMatches: lock?.name === manifest?.name, topLevelVersionMatches: lock?.version === manifest?.version,
            hasLegacyDependencies: lock?.dependencies !== undefined, packagesIsRecord: isRecord(lock?.packages),
            packageCount: Object.keys(packages).filter(key => key !== "").length,
            rootValid: isRecord(manifest) && validRoot(root, manifest), root: summarize(root), pkg: summarize(pkg),
            graphValid: isRecord(manifest) && isRecord(root) && validNpmLockGraph(packages,
                { roots: root.devDependencies, developmentOnly: true,
                    rejectPackage: name => FORBIDDEN_GUI_TEXT.test(name) })
        }));
    }
    if (!isRecord(lock) || !isRecord(manifest) || lock.lockfileVersion !== 3 || lock.requires !== true
        || lock.name !== manifest.name || lock.version !== manifest.version || lock.dependencies !== undefined
        || !isRecord(lock.packages)) { return false; }
    const root = lock.packages[""];
    if (!validRoot(root, manifest)) { return false; }
    const buildDependency = manifest.devDependencies?.[portable.dependency.name];
    const pkgKey = `node_modules/${portable.dependency.name}`;
    const pkg = lock.packages[pkgKey];
    const buildDependencyValid = buildDependency === portable.dependency.version;
    const buildVersionValid = validVersionForRange(pkg?.version, buildDependency);
    const developmentFlagValid = isDevelopmentPackageEntry(pkg);
    const guiFree = !FORBIDDEN_GUI_TEXT.test(JSON.stringify(lock));
    const graphValid = validNpmLockGraph(lock.packages, { roots: root.devDependencies, developmentOnly: true,
        rejectPackage: name => FORBIDDEN_GUI_TEXT.test(name) });
    const valid = buildDependencyValid && buildVersionValid && developmentFlagValid && guiFree && graphValid;
    return valid;
}

function validRoot(root, manifest) {
    return isRecord(root) && root.name === manifest.name && root.version === manifest.version
        && emptyMap(root.dependencies) && emptyMap(root.optionalDependencies) && emptyMap(root.peerDependencies)
        && equalJson(root.devDependencies, manifest.devDependencies)
        && equalJson(root.engines, manifest.engines)
        && validLockBin(root.bin, manifest.name, manifest.bin);
}

function validLockBin(bin, name, entry) {
    if (!isRecord(bin) || Object.keys(bin).length !== 1) { return false; }
    const normalized = String(entry).replace(/^\.\//u, "");
    return bin[name] === entry || bin[name] === normalized;
}

function emptyMap(value) {
    return value === undefined || (isRecord(value) && Object.keys(value).length === 0);
}

function equalJson(left, right) {
    return isRecord(left) && isRecord(right) && JSON.stringify(left) === JSON.stringify(right);
}
