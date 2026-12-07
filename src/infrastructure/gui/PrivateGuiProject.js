import { readFile } from "node:fs/promises";
import path from "node:path";
import { NODE_GTK_RUNTIME_DEPENDENCY as dependency } from "../../standard-library/gui/GuiContract.js";
import { isRecord, validLegacyNpmLockTree, validNpmLockGraph } from "../npm/NpmLockGraph.js";
import { inspectManagedPath } from "../process/ManagedPaths.js";
import { GuiDependencyError } from "./GuiDependencyError.js";

export const PRIVATE_GUI_MANIFEST = Object.freeze({ name: "clrs-private-gui-runtime", private: true,
    version: "1.0.0", type: "module", dependencies: Object.freeze({ [dependency.name]: dependency.version }) });

export function validPrivateGuiLock(lock) {
    const root = lock?.packages?.[""];
    const expected = PRIVATE_GUI_MANIFEST;
    return isRecord(lock) && [2, 3].includes(lock.lockfileVersion)
        && lock.name === expected.name && lock.version === expected.version
        && isRecord(root) && root.name === expected.name && root.version === expected.version
        && JSON.stringify(root.dependencies) === JSON.stringify(expected.dependencies)
        && ["devDependencies", "optionalDependencies", "peerDependencies"].every(field =>
            root[field] === undefined || (isRecord(root[field]) && Object.keys(root[field]).length === 0))
        && lock.packages[`node_modules/${dependency.name}`]?.version === dependency.version
        && validNpmLockGraph(lock.packages, { roots: expected.dependencies })
        && (lock.lockfileVersion === 2 ? validLegacyNpmLockTree(lock.dependencies, lock.packages) : lock.dependencies === undefined);
}

export async function readPrivateGuiLock(packages) {
    const manifestPath = path.join(packages, "package.json");
    const lockPath = path.join(packages, "package-lock.json");
    await inspectManagedPath(packages, manifestPath, { kind: "file" });
    await inspectManagedPath(packages, lockPath, { kind: "file" });
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const lock = JSON.parse(await readFile(lockPath, "utf8"));
    const keys = Object.keys(PRIVATE_GUI_MANIFEST);
    if (!isRecord(manifest) || Object.keys(manifest).length !== keys.length
        || keys.some(key => JSON.stringify(manifest[key]) !== JSON.stringify(PRIVATE_GUI_MANIFEST[key]))) {
        // La causa permite diagnosticar con CLRS_DEBUG qué alteró npm.
        throw new GuiDependencyError("CLRS_GUI_DEP_RESOLUTION_FAILED",
            new Error("El package.json privado no coincide con el fijado: " + JSON.stringify(manifest)));
    }
    if (!validPrivateGuiLock(lock)) {
        throw new GuiDependencyError("CLRS_GUI_DEP_RESOLUTION_FAILED",
            new Error("El package-lock.json privado no cumple la política de dependencias."));
    }
    return lock;
}
