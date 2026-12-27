import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { acquireExclusiveFileLock } from "../src/infrastructure/process/ExclusiveFileLock.js";

/** El cerrojo que separa dos exportaciones, o dos preparaciones de la biblioteca gráfica. */

// Holgado: con todas las pruebas en paralelo, el disco va decenas de veces más lento.
const LOCK_WAIT_MS = 60_000;

async function workspace(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "clrs-cerrojo-"));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    return root;
}

test("en Windows normaliza EPERM de creación exclusiva si el archivo competidor existe", async t => {
    const root = await workspace(t);
    const lock = path.join(root, "programa.export.lock");
    const layout = { lock, async assertSafe() {} };
    const releaseFirst = await acquireExclusiveFileLock(layout, { platform: "win32", pollMs: 5 });
    let attempts = 0, confirmed = 0;
    const openFile = async (candidate, flags) => {
        if (candidate === lock && flags === "wx" && attempts++ === 0) {
            throw Object.assign(new Error("Windows exclusive create collision"), { code: "EPERM" });
        }
        return fs.open(candidate, flags);
    };
    const lstatFile = async candidate => {
        const info = await fs.lstat(candidate);
        if (candidate === lock) {
            assert.ok(info.isFile() && !info.isSymbolicLink());
            confirmed++;
            await releaseFirst();
        }
        return info;
    };
    try {
        const releaseSecond = await acquireExclusiveFileLock(layout, {
            platform: "win32", openFile, lstatFile, pollMs: 5, timeoutMs: LOCK_WAIT_MS
        });
        try { assert.equal(confirmed, 1); }
        finally { await releaseSecond(); }
    } finally { await releaseFirst(); }
});

test("en Windows espera aunque la contención supere 20 intentos de creación", async t => {
    const root = await workspace(t);
    const lock = path.join(root, "programa.export.lock");
    let attempts = 0, checks = 0, validations = 0;
    const layout = { lock, async assertSafe(candidate) {
        if (candidate === lock) { validations++; }
    } };
    const transientAttempts = 25;
    const openFile = async (candidate, flags) => {
        assert.equal(candidate, lock, "Sin un competidor confirmado no se toca el lock de recuperación.");
        assert.equal(flags, "wx");
        if (attempts++ < transientAttempts) {
            throw Object.assign(new Error("Transient Windows exclusive create collision"), { code: "EPERM" });
        }
        return fs.open(candidate, flags);
    };
    const lstatFile = async candidate => {
        if (candidate === lock) {
            const code = checks++ % 2 === 0 ? "EPERM" : "ENOENT";
            throw Object.assign(new Error("Transient Windows lock inspection"), { code });
        }
        return fs.lstat(candidate);
    };
    const release = await acquireExclusiveFileLock(layout, {
        platform: "win32", openFile, lstatFile, pollMs: 5, timeoutMs: LOCK_WAIT_MS
    });

    try {
        assert.equal(attempts, transientAttempts + 1);
        assert.equal(checks, transientAttempts);
        assert.equal(validations, attempts);
    } finally { await release(); }
    assert.deepEqual(await fs.readdir(root), []);
});

test("en Windows al vencer el plazo de espera conserva la causa EPERM", async t => {
    const root = await workspace(t);
    const lock = path.join(root, "programa.export.lock");
    const denied = Object.assign(new Error("Simulated access denial"), { code: "EPERM" });
    await assert.rejects(acquireExclusiveFileLock({ lock, async assertSafe() {} }, {
        platform: "win32", timeoutMs: 0, openFile: async () => { throw denied; }
    }), error => error.code === "CLRS_FILE_LOCK_TIMEOUT" && error.cause === denied);
    assert.deepEqual(await fs.readdir(root), []);
});

test("en Windows espera si EPERM impide leer al titular durante la recuperación", async t => {
    const root = await workspace(t);
    const lock = path.join(root, "programa.export.lock");
    const layout = { lock, async assertSafe() {} };
    const releaseFirst = await acquireExclusiveFileLock(layout, { platform: "win32" });
    let reads = 0;
    try {
        const releaseSecond = await acquireExclusiveFileLock(layout, {
            platform: "win32", pollMs: 5, timeoutMs: LOCK_WAIT_MS,
            async readLockFile(candidate) {
                assert.equal(candidate, lock);
                reads++;
                await releaseFirst();
                throw Object.assign(new Error("Simulated read during lock release"), { code: "EPERM" });
            }
        });
        try { assert.equal(reads, 1); }
        finally { await releaseSecond(); }
    } finally { await releaseFirst(); }
    assert.deepEqual(await fs.readdir(root), []);
});

test("en Windows revalida una ruta con EPERM y cancela sin tocar el lock", async t => {
    const root = await workspace(t);
    const lock = path.join(root, "programa.export.lock");
    const abort = new AbortController();
    const denied = Object.assign(new Error("Simulated access denial"), { code: "EPERM" });
    const cancelled = new Error("Exportación cancelada");
    let validations = 0, opens = 0;
    const layout = { lock, async assertSafe(candidate) {
        if (candidate === lock && ++validations === 1) { throw denied; }
    } };
    await assert.rejects(acquireExclusiveFileLock(layout, {
        platform: "win32", signal: abort.signal, pollMs: 5, timeoutMs: LOCK_WAIT_MS,
        async openFile(candidate) {
            assert.equal(candidate, lock);
            opens++;
            throw denied;
        },
        async lstatFile() {
            abort.abort(cancelled);
            throw denied;
        }
    }), error => error === cancelled);
    assert.equal(validations, 2);
    assert.equal(opens, 1);
    assert.deepEqual(await fs.readdir(root), []);
});
