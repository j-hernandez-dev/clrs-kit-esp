import * as fs from "node:fs/promises";

import { createCliJavaScriptProjectDescriptor } from "./JavaScriptProjectDescriptor.js";
import { validCliJavaScriptProjectLock } from "./CliJavaScriptProjectValidator.js";
import { JavaScriptExportError, checkExportCancellation } from "./JavaScriptExportError.js";
import { JavaScriptExportProfiles } from "./JavaScriptExportProfile.js";
import { JavaScriptProjectTransaction } from "./JavaScriptProjectTransaction.js";
import { NpmPackageLockAdapter } from "./NpmPackageLockAdapter.js";
import { createPortableProjectStage } from "./PortableProjectStage.js";

/** Exporta un CLI como proyecto Node mínimo, reproducible y transaccional. */
export class CliJavaScriptProjectExporter {
    constructor(options = {}) {
        this.fs = options.fs ?? fs;
        this.lockGenerator = options.lockGenerator ?? new NpmPackageLockAdapter(options);
        this.transaction = options.transaction ?? new JavaScriptProjectTransaction(options);
    }

    async export(artifact, { signal } = {}) {
        checkExportCancellation(signal);
        if (artifact.exportProfile !== JavaScriptExportProfiles.CLI
            || artifact.requiredCapabilities?.includes("gui") || artifact.temporary
            || artifact.runtimeNodeCommand || artifact.guiBindingSpecifier) {
            throw new JavaScriptExportError("PRIVATE_PATH_LEAK");
        }
        const descriptor = createCliJavaScriptProjectDescriptor(artifact.sourcePath);
        const files = [descriptor.entryFile, "package.json", "package-lock.json"];
        return this.transaction.publish({ artifact, descriptor, files, signal,
            ...createPortableProjectStage({ fileSystem: this.fs, manifest: descriptor.manifest, signal,
                lockGenerator: this.lockGenerator, validateLock: validCliJavaScriptProjectLock,
                createContents: () => ({ [descriptor.entryFile]: artifact.generatedCode }) }) });
    }
}
