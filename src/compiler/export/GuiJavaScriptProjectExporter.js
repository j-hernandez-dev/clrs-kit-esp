import * as fs from "node:fs/promises";
import { createPortableJavaScriptProjectDescriptor, validJavaScriptProjectLock } from "./JavaScriptProjectDescriptor.js";
import { createPackablePreparationScript } from "./PackablePreparationScriptBuilder.js";
import { createBootstrapScript } from "./BootstrapScriptBuilder.js";
import { JavaScriptExportError, checkExportCancellation } from "./JavaScriptExportError.js";
import { JavaScriptExportProfiles } from "./JavaScriptExportProfile.js";
import { JavaScriptProjectTransaction } from "./JavaScriptProjectTransaction.js";
import { NpmPackageLockAdapter } from "./NpmPackageLockAdapter.js";
import { createPortableProjectStage } from "./PortableProjectStage.js";

export class GuiJavaScriptProjectExporter {
    constructor(options = {}) {
        this.fs = options.fs ?? fs;
        this.lockGenerator = options.lockGenerator ?? new NpmPackageLockAdapter(options);
        this.transaction = options.transaction ?? new JavaScriptProjectTransaction(options);
        this.createPrepareScript = options.createPrepareScript ?? createPackablePreparationScript;
        this.createBootstrapScript = options.createBootstrapScript ?? createBootstrapScript;
    }

    async export(artifact, { signal } = {}) {
        checkExportCancellation(signal);
        if (artifact.exportProfile !== JavaScriptExportProfiles.GUI
            || !artifact.requiredCapabilities?.includes("gui") || artifact.temporary || artifact.runtimeNodeCommand
            || artifact.guiBindingSpecifier !== "node-gtk") {
            throw new JavaScriptExportError("PRIVATE_PATH_LEAK");
        }
        const descriptor = createPortableJavaScriptProjectDescriptor(artifact.sourcePath);
        const files = [descriptor.entryFile, descriptor.preparePackableFile, descriptor.bootstrapFile,
            "package.json", "package-lock.json"];
        return this.transaction.publish({ artifact, descriptor, files, signal,
            ...createPortableProjectStage({ fileSystem: this.fs, manifest: descriptor.manifest, signal,
                lockGenerator: this.lockGenerator, validateLock: validJavaScriptProjectLock,
                createContents: () => ({
                    [descriptor.entryFile]: artifact.generatedCode,
                    [descriptor.preparePackableFile]: this.createPrepareScript(descriptor),
                    [descriptor.bootstrapFile]: this.createBootstrapScript(descriptor)
                }) }) });
    }
}
