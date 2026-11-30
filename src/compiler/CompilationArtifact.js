import path from "node:path";
import { createJavaScriptProjectIdentity } from "./export/JavaScriptProjectDescriptor.js";
import { requireJavaScriptExportProfile } from "./export/JavaScriptExportProfile.js";
import { normalizeGenerationContext } from "./GenerationContext.js";

/**
 * Resultado inmutable de generar un programa JavaScript.
 */
export class CompilationArtifact {

    #runFiles;
    #temporaryKey;

    constructor({
        ast,
        sourcePath,
        temporary,
        userCode,
        generatedCode,
        requiredCapabilities = [],
        runtimeNodeCommand,
        guiBindingSpecifier,
        exportProfile,
        exportProject = false,
        generationContext,
        temporaryFiles,
        programKey
    }) {
        const context = normalizeGenerationContext(generationContext);
        const temporaryKey = programKey ?? context.programKey;
        if (temporary && (typeof temporaryKey !== "string" || !/^[a-zA-Z0-9_-]{1,96}$/u.test(temporaryKey))) {
            throw new TypeError("La clave del archivo temporal no es válida.");
        }
        this.#runFiles = temporary ? temporaryFiles : null;
        this.#temporaryKey = temporaryKey;
        const sourceFileName =
            path.basename(sourcePath);
        const extension =
            path.extname(sourceFileName);
        const baseOutputFileName =
            extension === ""
                ? sourceFileName + ".js"
                : sourceFileName.replace(
                    extension,
                    ".js"
                );
        let outputFileName = this.#runFiles ? "program.mjs"
            : temporary ? `${temporaryKey}_${baseOutputFileName}` : baseOutputFileName;
        // El hijo temporal es ESM independientemente del package.json de un ancestro.
        if (temporary && !this.#runFiles && requiredCapabilities.includes("gui")) {
            outputFileName = outputFileName.replace(/\.js$/u, ".mjs");
        }
        let outputDirectory;
        if (temporary) {
            outputDirectory = this.#runFiles?.directory ?? ".";
        } else if (exportProject) {
            const identity = createJavaScriptProjectIdentity(sourcePath);
            outputFileName = identity.entryFile;
            outputDirectory = identity.projectDirectory;
        } else {
            outputDirectory = path.join(path.dirname(sourcePath), ".clrs", "js");
        }

        this.ast = ast;
        this.sourcePath = sourcePath;
        this.sourceFileName = sourceFileName;
        this.outputFileName = outputFileName;
        this.outputDirectory = outputDirectory;
        this.outputPath = this.#runFiles?.file(outputFileName) ?? path.join(
            outputDirectory,
            outputFileName
        );
        this.temporary = temporary;
        this.generationContext = context;
        this.userCode = userCode;
        this.generatedCode = generatedCode;
        this.requiredCapabilities = Object.freeze([...requiredCapabilities]);
        if (exportProfile !== undefined) {
            if (temporary) { throw new TypeError("Un artefacto temporal no puede declarar un perfil de exportación."); }
            this.exportProfile = requireJavaScriptExportProfile(exportProfile);
        }
        if (runtimeNodeCommand) { this.runtimeNodeCommand = runtimeNodeCommand; }
        if (guiBindingSpecifier) { this.guiBindingSpecifier = guiBindingSpecifier; }

        Object.freeze(this);
    }

    get ownsTemporaryFiles() {
        return this.#runFiles != null;
    }

    withTemporaryFiles(temporaryFiles) {
        if (!this.temporary || this.ownsTemporaryFiles) {
            throw new TypeError("Sólo un artefacto temporal sin materializar puede recibir sus archivos.");
        }
        return new CompilationArtifact({ ...this, programKey: this.#temporaryKey, temporaryFiles });
    }

    async releaseTemporaryFiles() {
        await this.#runFiles?.dispose();
    }
}
