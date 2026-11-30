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
            return validateLock(lock, manifest);
        }
    };
}
