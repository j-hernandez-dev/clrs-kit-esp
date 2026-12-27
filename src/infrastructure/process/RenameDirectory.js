import * as fs from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const RETRY_MS = 100;
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Si Windows no dejó renombrar una carpeta porque algo la está usando. */
export function isBusyDirectoryError(error, platform = process.platform) {
    return platform === "win32" && BUSY_CODES.has(error?.code);
}

/**
 * En Windows no se puede renombrar una carpeta mientras algo tenga abierto uno de sus archivos,
 * y un antivirus revisa los recién escritos: suele bastar con esperar a que los suelte.
 *
 * @param {string} from
 * @param {string} to
 * @param {{ waitMs: number, assertActive?: () => void, fileSystem?: Pick<typeof fs, "rename"> }} options
 *   `assertActive` falla si ya no hay que seguir.
 */
export async function renameDirectory(from, to, { waitMs, assertActive = () => {}, fileSystem = fs }) {
    const deadline = Date.now() + waitMs;

    for (;;) {
        try { return await fileSystem.rename(from, to); }
        catch (error) { if (!isBusyDirectoryError(error) || Date.now() > deadline) { throw error; } }
        await delay(RETRY_MS);
        assertActive();
    }
}
