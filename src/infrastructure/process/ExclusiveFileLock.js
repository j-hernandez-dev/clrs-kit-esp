import { lstat, open, readFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

function alive(pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code !== "ESRCH"; }
}

/** Adquisición exclusiva entre procesos; un PID vivo jamás caduca por tiempo. */
export async function acquireExclusiveFileLock(layout, { signal, timeoutMs = 120_000,
    staleMs = 30_000, pollMs = 100, isAlive = alive, openFile = open, lstatFile = lstat,
    platform = process.platform,
    assertActive = () => signal?.throwIfAborted(),
    timeoutError = () => Object.assign(new Error("Se agotó la espera del cerrojo de archivos."),
        { code: "CLRS_FILE_LOCK_TIMEOUT" })
} = {}) {
    const started = Date.now();
    const owner = JSON.stringify({ pid: process.pid, startedAt: Date.now(), token: randomUUID() });
    const reapPath = layout.lock + ".reaping";
    while (true) {
        assertActive();
        await layout.assertSafe(layout.lock, { kind: "file" });
        await layout.assertSafe(reapPath, { kind: "file" });
        let handle;
        try {
            // El cerrojo de recuperación impide publicar un propietario mientras se retira el anterior.
            let reaping = false;
            try { await readFile(reapPath); reaping = true; } catch (error) { if (error.code !== "ENOENT") { throw error; } }
            if (reaping) { throw Object.assign(new Error("Recuperación en curso."), { code: "EEXIST" }); }
            handle = await openExclusive(layout.lock, { openFile, lstatFile, platform });
            await handle.writeFile(owner); await handle.close(); handle = null;
            try {
                await readFile(reapPath);
                await unlink(layout.lock);
            } catch (error) {
                if (error.code !== "ENOENT") { throw error; }
                return async () => {
                    await layout.assertSafe(layout.lock, { kind: "file" });
                    if (await readFile(layout.lock, "utf8").catch(() => null) === owner) { await unlink(layout.lock); }
                };
            }
        } catch (error) {
            if (handle) { await handle.close(); await unlink(layout.lock).catch(() => {}); }
            if (error.code !== "EEXIST") { throw error; }
            let reaper;
            try {
                reaper = await openExclusive(reapPath, { openFile, lstatFile, platform });
                await reaper.writeFile(owner);
                const text = await readFile(layout.lock, "utf8");
                const previous = JSON.parse(text);
                if (Number.isInteger(previous?.pid) && previous.pid > 0 &&
                    Number.isFinite(previous.startedAt) && Date.now() - previous.startedAt > staleMs && !isAlive(previous.pid)) {
                    await unlink(layout.lock);
                }
            } catch (error) {
                if (!["EEXIST", "ENOENT"].includes(error.code) && !(error instanceof SyntaxError)) { throw error; }
            } finally {
                if (reaper) { await reaper.close(); await unlink(reapPath); }
            }
        }
        if (Date.now() - started >= timeoutMs) { throw timeoutError(); }
        try { await delay(pollMs, undefined, { signal }); }
        catch { assertActive(); }
    }
}

async function openExclusive(filePath, { openFile, lstatFile, platform }) {
    for (let attempt = 0; ; attempt++) {
        try {
            return await openFile(filePath, "wx");
        } catch (error) {
            // Windows puede reportar ERROR_ACCESS_DENIED como EPERM cuando otro
            // proceso ganó la carrera de creación exclusiva del archivo.
            if (platform === "win32" && error.code === "EPERM") {
                let competingFile = false;
                try {
                    const current = await lstatFile(filePath);
                    if (current.isFile() && !current.isSymbolicLink()) {
                        competingFile = true;
                    }
                } catch (inspectionError) {
                    if (inspectionError.code === "EPERM") {
                        // En algunos Windows el mismo bloqueo transitorio afecta lstat.
                        // La lectura sólo confirma contención; la ruta vuelve a validarse
                        // antes de cada intento de adquisición.
                        try { await readFile(filePath); competingFile = true; }
                        catch (readError) {
                            if (readError.code === "EPERM" && attempt < 20) {
                                await delay(10);
                                continue;
                            }
                            if (readError.code !== "ENOENT") { throw readError; }
                        }
                    } else if (inspectionError.code !== "ENOENT") { throw inspectionError; }
                }
                if (competingFile) {
                    throw Object.assign(new Error("El archivo de bloqueo ya existe.", { cause: error }), {
                        code: "EEXIST"
                    });
                }
                // Una limpieza concurrente puede retirar el archivo entre el
                // EPERM y la comprobación. Reintenta sólo ese caso transitorio.
                if (attempt < 20) {
                    await delay(10);
                    continue;
                }
            }
            throw error;
        }
    }
}
