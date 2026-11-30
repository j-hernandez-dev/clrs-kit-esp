import { lstat, open, readFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

function alive(pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code !== "ESRCH"; }
}

/** Adquisición exclusiva entre procesos; un PID vivo jamás caduca por tiempo. */
export async function acquireExclusiveFileLock(layout, { signal, timeoutMs = 120_000,
    staleMs = 30_000, pollMs = 100, isAlive = alive, openFile = open, lstatFile = lstat, readLockFile = readFile,
    platform = process.platform,
    assertActive = () => signal?.throwIfAborted(),
    timeoutError = cause => Object.assign(new Error("Se agotó la espera del cerrojo de archivos.", { cause }),
        { code: "CLRS_FILE_LOCK_TIMEOUT" })
} = {}) {
    const started = Date.now();
    const owner = JSON.stringify({ pid: process.pid, startedAt: Date.now(), token: randomUUID() });
    const reapPath = layout.lock + ".reaping";
    const openOptions = { openFile, lstatFile, platform };
    const waitForLock = async cause => {
        assertActive();
        const remaining = timeoutMs - (Date.now() - started);
        if (remaining <= 0) { throw timeoutError(cause); }
        try { await delay(Math.min(pollMs, remaining), undefined, { signal }); }
        catch (error) {
            assertActive();
            throw error;
        }
    };
    while (true) {
        assertActive();
        try {
            await layout.assertSafe(layout.lock, { kind: "file" });
            await layout.assertSafe(reapPath, { kind: "file" });
        } catch (error) {
            if (platform !== "win32" || error.code !== "EPERM") { throw error; }
            // No se accede al archivo si Windows aún impide revalidar la ruta.
            await waitForLock(error);
            continue;
        }
        assertActive();
        let handle;
        let pendingCause;
        try {
            // El cerrojo de recuperación impide publicar un propietario mientras se retira el anterior.
            let reaping = false;
            try { await readFile(reapPath); reaping = true; } catch (error) { if (error.code !== "ENOENT") { throw error; } }
            if (reaping) { throw Object.assign(new Error("Recuperación en curso."), { code: "EEXIST" }); }
            const attempt = await openExclusive(layout.lock, openOptions);
            if (attempt.pending) {
                await waitForLock(attempt.pending);
                continue;
            }
            handle = attempt.handle;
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
                const attempt = await openExclusive(reapPath, openOptions);
                if (attempt.pending) {
                    await waitForLock(attempt.pending);
                    continue;
                }
                reaper = attempt.handle;
                await reaper.writeFile(owner);
                const text = await readLockFile(layout.lock, "utf8").catch(error => {
                    if (platform !== "win32" || error.code !== "EPERM") { throw error; }
                    // El titular puede estar retirando el lock mientras se consulta.
                    // Sin su registro no se recupera el lock ni se borra nada.
                    pendingCause = error;
                    return null;
                });
                const previous = text === null ? null : JSON.parse(text);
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
        await waitForLock(pendingCause);
    }
}

async function openExclusive(filePath, { openFile, lstatFile, platform }) {
    try {
        return { handle: await openFile(filePath, "wx") };
    } catch (error) {
        // Windows puede negar la creación mientras otro proceso retira el lock,
        // aunque lstat todavía no pueda confirmar un archivo en esa ruta.
        if (platform !== "win32" || error.code !== "EPERM") { throw error; }
        let current;
        try { current = await lstatFile(filePath); }
        catch (inspectionError) {
            if (!["ENOENT", "EPERM"].includes(inspectionError.code)) { throw inspectionError; }
            return { pending: error };
        }
        if (current.isFile() && !current.isSymbolicLink()) {
            throw Object.assign(new Error("El archivo de bloqueo ya existe.", { cause: error }), { code: "EEXIST" });
        }
        throw error;
    }
}
