import path from "node:path";
import { checkExportCancellation } from "./JavaScriptExportError.js";

/** Validación byte a byte común; cada perfil decide sus archivos y el contrato del lock. */
export function createPortableProjectStage({ fileSystem, manifest, createContents, lockGenerator, validateLock, signal }) {
    let expected;
    return {
        async writeStage(stage) {
            expected = { ...createContents(), "package.json": JSON.stringify(manifest, null, 2) + "\n" };
            for (const [file, text] of Object.entries(expected)) {
                checkExportCancellation(signal);
                await fileSystem.writeFile(path.join(stage, file), text, { flag: "wx" });
            }
            checkExportCancellation(signal);
            await lockGenerator.generate({ cwd: stage, signal });
        },
        async validateStage(stage) {
            for (const [file, text] of Object.entries(expected)) {
                checkExportCancellation(signal);
                if (await fileSystem.readFile(path.join(stage, file), "utf8") !== text) { return false; }
            }
            const lockText = await fileSystem.readFile(path.join(stage, "package-lock.json"), "utf8");
            let lock;
            try { lock = JSON.parse(lockText); } catch { return false; }
            if (process.env.CLRS_DEBUG_EXPORT_LOCK === "1") {
                const packages = lock?.packages && typeof lock.packages === "object" ? lock.packages : {};
                const summarize = entry => entry ? {
                    name: entry.name ?? null, version: entry.version ?? null,
                    dev: entry.dev === true, devOptional: entry.devOptional === true, optional: entry.optional === true,
                    httpsResolved: typeof entry.resolved === "string" && entry.resolved.startsWith("https://"),
                    hasIntegrity: typeof entry.integrity === "string",
                    dependencies: Object.keys(entry.dependencies ?? {}),
                    optionalDependencies: Object.keys(entry.optionalDependencies ?? {}),
                    peerDependencies: Object.keys(entry.peerDependencies ?? {})
                } : null;
                console.error("[CLRS_DEBUG_EXPORT_STAGE_LOCK]", JSON.stringify({
                    lockfileBytes: Buffer.byteLength(lockText), type: lock === null ? "null" : typeof lock,
                    keys: lock && typeof lock === "object" ? Object.keys(lock) : [],
                    lockfileVersion: lock?.lockfileVersion, requires: lock?.requires,
                    packageCount: Object.keys(packages).filter(key => key !== "").length,
                    root: summarize(packages[""]),
                    buildPackage: summarize(packages["node_modules/@yao-pkg/pkg"]),
                    guiPackage: summarize(packages["node_modules/node-gtk"])
                }));
            }
            return validateLock(lock, manifest);
        }
    };
}
