import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { GuiDependencyError, checkGuiCancellation } from "./GuiDependencyError.js";
import { inspectManagedPath, isInsideDirectory } from "../process/ManagedPaths.js";

export { isInsideDirectory as inside };

const RENAME_WAIT_MS = 10_000;

/**
 * En Windows no se puede renombrar una carpeta mientras algo tenga abierto uno de sus archivos,
 * y un antivirus revisa los recién instalados: basta con esperar a que los suelte.
 */
async function renameDirectory(from, to, signal) {
    const deadline = Date.now() + RENAME_WAIT_MS;
    for (;;) {
        try { await fs.rename(from, to); return; }
        catch (error) {
            if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || Date.now() > deadline) { throw error; }
        }
        await delay(100);
        checkGuiCancellation(signal);
    }
}

export class PrivateRuntimeLayout {
    #ownedStages = new Map();

    constructor(extensionRoot) { this.extensionRoot = extensionRoot; }

    async prepare() {
        try {
            this.extensionRoot = await fs.realpath(this.extensionRoot);
            this.root = path.join(this.extensionRoot, ".runtime");
            this.packages = path.join(this.root, "packages");
            this.cache = path.join(this.root, "npm-cache");
            this.staging = path.join(this.root, "staging");
            this.locks = path.join(this.root, "locks");
            this.lock = path.join(this.locks, "node-gtk-4.1.1.lock");
            for (const directory of [this.root, this.cache, this.staging, this.locks]) {
                await this.assertSafe(directory, { kind: "directory" });
                await fs.mkdir(directory, { recursive: true });
                await this.assertSafe(directory, { kind: "directory", allowMissing: false });
            }
            const probe = path.join(this.root, "write-" + randomUUID());
            const handle = await fs.open(probe, "wx");
            try { await handle.close(); }
            finally { await fs.unlink(probe); }
        } catch (error) { throw new GuiDependencyError("CLRS_GUI_DEP_RUNTIME_NOT_WRITABLE", error); }
    }

    async assertSafe(target, options = {}) {
        if (path.relative(this.root, target) !== "" && !isInsideDirectory(this.root, target)) {
            throw new Error("Ruta fuera del runtime privado.");
        }
        return inspectManagedPath(this.extensionRoot, target, { allowMissing: true, ...options });
    }

    async createStage() {
        await this.assertSafe(this.staging, { kind: "directory", allowMissing: false });
        const stage = await fs.mkdtemp(path.join(this.staging, "packages-"));
        this.#ownedStages.set(stage, await this.assertSafe(stage, { kind: "directory", allowMissing: false }));
        return stage;
    }

    async removeStage(target) {
        if (!this.#ownedStages.has(target) || path.dirname(target) !== this.staging) {
            throw new Error("Sólo se pueden retirar artefactos transaccionales privados.");
        }
        const info = await this.assertSafe(target, { kind: "directory" });
        if (info) {
            const owned = this.#ownedStages.get(target);
            if (info.dev !== owned.dev || info.ino !== owned.ino) {
                throw new Error("La carpeta ya no pertenece a la instalación privada.");
            }
            await fs.rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        }
        this.#ownedStages.delete(target);
    }

    async publish(stage, validate, { signal } = {}) {
        if (!this.#ownedStages.has(stage)) { throw new Error("Staging privado desconocido."); }
        const owned = this.#ownedStages.get(stage);
        const currentStage = await this.assertSafe(stage, { kind: "directory", allowMissing: false });
        if (currentStage.dev !== owned.dev || currentStage.ino !== owned.ino) {
            throw new Error("La carpeta temporal ya no pertenece a esta instalación.");
        }
        const backup = path.join(this.staging, "previous-" + randomUUID());
        let backedUp = false, published = false;
        try {
            const installed = await this.assertSafe(this.packages, { kind: "directory" });
            checkGuiCancellation(signal);
            if (installed) {
                if (await this.assertSafe(backup)) { throw new Error("Ya existe la ruta de respaldo del runtime."); }
                await renameDirectory(this.packages, backup, signal);
                backedUp = true;
                this.#ownedStages.set(backup, installed);
            }
            checkGuiCancellation(signal);
            await renameDirectory(stage, this.packages, signal); published = true;
            const result = await validate(this.packages);
            checkGuiCancellation(signal);
            if (backedUp) {
                // En Windows un proceso anterior puede conservar DLLs abiertas.
                await this.removeStage(backup).catch(() => {});
            }
            return result;
        } catch (error) {
            if (published) {
                await this.assertSafe(this.packages, { kind: "directory", allowMissing: false });
                if (await this.assertSafe(stage)) { throw new Error("El staging cambió antes de retirar la instalación.", { cause: error }); }
                await renameDirectory(this.packages, stage);
            }
            if (backedUp) {
                await this.assertSafe(backup, { kind: "directory", allowMissing: false });
                if (await this.assertSafe(this.packages)) { throw new Error("El destino cambió antes de restaurar el runtime.", { cause: error }); }
                await renameDirectory(backup, this.packages);
                this.#ownedStages.delete(backup);
            }
            throw error;
        }
    }
}
