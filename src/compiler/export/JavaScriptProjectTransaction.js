import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import { acquireExclusiveFileLock } from "../../infrastructure/process/ExclusiveFileLock.js";
import { inspectManagedPath, ManagedPathError } from "../../infrastructure/process/ManagedPaths.js";
import { isBusyDirectoryError, renameDirectory } from "../../infrastructure/process/RenameDirectory.js";
import { createJavaScriptProjectIdentity } from "./JavaScriptProjectDescriptor.js";
import { JavaScriptExportError, checkExportCancellation } from "./JavaScriptExportError.js";

const RENAME_WAIT_MS = 5000;

/** Sólo esta capa crea destinos, toma el cerrojo y publica ambos perfiles. */
export class JavaScriptProjectTransaction {
    constructor(options = {}) {
        this.fs = options.fs ?? fs;
        this.acquireLock = options.acquireLock ?? acquireExclusiveFileLock;
        this.onCleanupError = options.onCleanupError ?? (() => {});
    }

    async publish({ artifact, descriptor, files, writeStage, validateStage, signal }) {
        requireTransactionRequest({ artifact, descriptor, files, writeStage, validateStage });
        const assertActive = () => checkExportCancellation(signal);
        const rename = (from, to) => renameDirectory(from, to, { waitMs: RENAME_WAIT_MS, assertActive, fileSystem: this.fs });
        assertActive();
        let parent, target, stage, stageInfo, backup, release;
        let phase = "WRITE_FAILED";

        try {
            // Los ancestros de la ruta indicada se canonizan una vez; las rutas
            // que administra CLRS a partir de ahí no pueden ser enlaces.
            await this.fs.mkdir(descriptor.sourceDirectory, { recursive: true });
            await inspectManagedPath(descriptor.sourceDirectory, descriptor.sourceDirectory,
                { kind: "directory", fileSystem: this.fs });
            const source = await this.fs.realpath(descriptor.sourceDirectory);
            parent = path.join(source, path.basename(descriptor.exportRoot));
            target = path.join(parent, descriptor.name);
            const inspect = (candidate, options = {}) => inspectManagedPath(source, candidate,
                { allowMissing: true, ...options, fileSystem: this.fs });
            await inspect(parent, { kind: "directory" });
            await this.fs.mkdir(parent, { recursive: true });
            await inspect(parent, { kind: "directory", allowMissing: false });
            const assertSafe = (candidate, options) => {
                if (path.dirname(candidate) !== parent) { throw new ManagedPathError("El destino no pertenece a app."); }
                return inspect(candidate, options);
            };
            await assertSafe(target, { kind: "directory" });
            release = await this.acquireLock({
                lock: path.join(parent, `.${descriptor.name}.export.lock`), assertSafe
            }, { signal, assertActive });
            assertActive();

            const prefix = `.${descriptor.name}.stage-`;
            await inspect(parent, { kind: "directory", allowMissing: false });
            const created = await this.fs.mkdtemp(path.join(parent, prefix));
            if (path.dirname(created) !== parent || !path.basename(created).startsWith(prefix)
                || path.basename(created) === prefix) {
                throw new ManagedPathError("El staging queda fuera del destino administrado.");
            }
            stageInfo = await assertSafe(created, { kind: "directory", allowMissing: false });
            stage = created;
            const inspectStage = async (allowMissing = false) => {
                const info = await assertSafe(stage, { kind: "directory", allowMissing });
                if (info && (info.dev !== stageInfo.dev || info.ino !== stageInfo.ino)) {
                    throw new ManagedPathError("La carpeta temporal ya no pertenece a esta exportación.");
                }
                return info;
            };

            await writeStage(stage);
            assertActive();
            await inspectStage();
            phase = "LOCK_INVALID";
            const actual = await this.fs.readdir(stage);
            if (actual.length !== files.length || files.some(file => !actual.includes(file))) {
                throw new JavaScriptExportError("LOCK_INVALID");
            }
            for (const file of files) {
                const info = await this.fs.lstat(path.join(stage, file));
                if (!info.isFile() || info.isSymbolicLink()) { throw new JavaScriptExportError("LOCK_INVALID"); }
            }
            if (await validateStage(stage) !== true) { throw new JavaScriptExportError("LOCK_INVALID"); }

            phase = "PUBLISH_FAILED";
            const previous = await assertSafe(target, { kind: "directory" });
            await inspectStage();
            assertActive();
            if (previous) {
                const candidate = path.join(parent, `.${descriptor.name}.backup-${randomUUID()}`);
                if (await assertSafe(candidate)) { throw new ManagedPathError("Ya existe el destino de respaldo."); }
                assertActive();
                await rename(target, candidate);
                backup = candidate;
            }
            try {
                // Este rename es el punto de compromiso. Hasta justo antes de
                // iniciarlo una cancelación restaura el proyecto anterior.
                await inspectStage();
                if (await assertSafe(target)) { throw new ManagedPathError("El destino cambió durante la publicación."); }
                assertActive();
                await rename(stage, target);
                stage = null;
            } catch (cause) {
                if (backup) {
                    try {
                        await assertSafe(backup, { kind: "directory", allowMissing: false });
                        if (await assertSafe(target)) { throw new ManagedPathError("El destino cambió antes de restaurar."); }
                        // Aunque se haya cancelado, el proyecto anterior vuelve a su sitio.
                        await renameDirectory(backup, target, { waitMs: RENAME_WAIT_MS, fileSystem: this.fs });
                        backup = undefined;
                    } catch (restoreError) {
                        // No borrar el respaldo si el SO impide restaurar.
                        throw new JavaScriptExportError("PUBLISH_FAILED", new AggregateError([cause, restoreError],
                            "No se pudo restaurar el nombre original del respaldo."));
                    }
                }
                throw cause;
            }

            if (backup) { await this.#removeDependencies(backup); }

            return Object.freeze({ ...artifact, kind: "node-project", projectDirectory: descriptor.projectDirectory,
                outputDirectory: descriptor.projectDirectory, outputFileName: descriptor.entryFile, outputPath: descriptor.entryPath,
                files: Object.freeze(files.map(file => path.join(descriptor.projectDirectory, file))),
                backupPath: backup ? path.join(descriptor.exportRoot, path.basename(backup)) : undefined });
        } catch (cause) {
            if (cause instanceof JavaScriptExportError || cause?.code === "CLRS_GUI_DEP_NODE_UNSUPPORTED") { throw cause; }
            if (cause instanceof ManagedPathError) { throw new JavaScriptExportError("INVALID_TARGET", cause); }
            assertActive();
            throw new JavaScriptExportError(
                phase === "PUBLISH_FAILED" && isBusyDirectoryError(cause) ? "TARGET_BUSY" : phase, cause);
        } finally {
            // Un fallo al retirar un temporal no convierte un commit válido en
            // una exportación fallida ni sustituye el diagnóstico original.
            try {
                if (stage) {
                    const current = await inspectManagedPath(parent, stage,
                        { kind: "directory", allowMissing: true, fileSystem: this.fs });
                    if (current && current.dev === stageInfo.dev && current.ino === stageInfo.ino) {
                        await this.fs.rm(stage, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
                    }
                }
            } catch (error) { this.reportCleanupError(error); }
            try { await release?.(); } catch (error) { this.reportCleanupError(error); }
        }
    }

    /** La copia guarda lo que se escribió. Las dependencias ocupan mucho, y `npm ci` las vuelve a instalar. */
    async #removeDependencies(backup) {
        try {
            await this.fs.rm(path.join(backup, "node_modules"), { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        } catch (error) { this.reportCleanupError(error); }
    }

    reportCleanupError(error) {
        try { this.onCleanupError(error); } catch { /* Es observación, no parte del commit. */ }
    }
}

function requireTransactionRequest({ artifact, descriptor, files, writeStage, validateStage }) {
    if (!artifact || typeof artifact.sourcePath !== "string" || !artifact.sourcePath || !descriptor
        || typeof writeStage !== "function" || typeof validateStage !== "function") {
        throw new TypeError("La solicitud de publicación JavaScript no es válida.");
    }
    const identity = createJavaScriptProjectIdentity(artifact.sourcePath);
    if (["name", "sourceDirectory", "exportRoot", "projectDirectory", "entryFile", "entryPath"]
        .some(field => descriptor[field] !== identity[field])) {
        throw new JavaScriptExportError("INVALID_TARGET");
    }
    const validFiles = Array.isArray(files) && files.length > 0 && new Set(files).size === files.length
        && [identity.entryFile, "package.json", "package-lock.json"].every(file => files.includes(file))
        && files.every(file => typeof file === "string" && /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)+$/u.test(file));
    if (!validFiles) { throw new JavaScriptExportError("INVALID_TARGET"); }
}
