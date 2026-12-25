import {
    LanguageError
} from "../../errors/LanguageError.js";
import {
    TranspilerError
} from "../../errors/TranspilerError.js";
import { LanguageAnalysis } from "../../language/analysis/LanguageAnalysis.js";
import { normalizeGenerationContext } from "../GenerationContext.js";
import { createExecutionGenerationContext, materializeArtifact } from "./ArtifactMaterialization.js";
import {
    CompilationArtifact
} from "../CompilationArtifact.js";
import {
    JavaScriptGenerator
} from "../JavaScriptGenerator.js";
import {
    FileSystemEmitter
} from "../../infrastructure/process/FileSystemEmitter.js";
import {
    NodeProgramRunner
} from "../adapters/NodeProgramRunner.js";
import { createGuiExportContext } from "../gui/GuiExportContext.js";
import { JavaScriptExportProfiles, classifyJavaScriptExportProfile } from "../export/JavaScriptExportProfile.js";
import { JavaScriptProjectExportRouter } from "../export/JavaScriptProjectExportRouter.js";
import { checkExportCancellation } from "../export/JavaScriptExportError.js";
import path from "node:path";
import { FrontendInputError } from "../../errors/FrontendErrors.js";
import { includesFiles } from "../../ast/core/IncludeNode.js";
import { linkProgram } from "../../language/linking/ProgramLinker.js";
import { analyzeLinkedSemantics } from "../../language/linking/LinkedSemantics.js";
import { NodeSourceResolver } from "../../infrastructure/sources/NodeSourceResolver.js";
import { createRuntimeSources } from "../LinkedProgramSources.js";
import { normalizeSourcePath } from "../../language/linking/SourcePaths.js";

/**
 * Coordina frontend, generación, persistencia y ejecución. No carga el
 * analizador de costo: la CLI solo ejecuta programas y así arranca sin
 * cargar sus módulos. `CompilationService` agrega el análisis de costo.
 */
export class ProgramCompilationService {

    constructor(options = {}) {
        this.generator =
            options.generator ??
            new JavaScriptGenerator();
        this.fileEmitter =
            options.fileEmitter ??
            new FileSystemEmitter();
        this.programRunner =
            options.programRunner ??
            new NodeProgramRunner({
                fileEmitter: this.fileEmitter
            });
        this.languageAnalysis = options.languageAnalysis ?? new LanguageAnalysis({
            semanticAnalyzer: options.semanticAnalyzer
        });
        this.runtimePreparation = options.runtimePreparation ?? null;
        this.runtimeSignal = options.runtimeSignal;
        this.createRunFiles = options.createRunFiles;
        this.projectExporter = options.projectExporter ?? new JavaScriptProjectExportRouter();
        this.sourceResolver = options.sourceResolver ?? new NodeSourceResolver();
    }

    /**
     * Prepara un archivo para compilarlo o analizarlo. Si no incluye otros
     * archivos se analiza solo; si lo hace, se enlaza con ellos y se analiza
     * el programa completo.
     *
     * @returns {{
     *   ast: any,
     *   semanticModel: any|null,
     *   sources: ReturnType<typeof createRuntimeSources>|null,
     *   linked: any|null
     * }}
     */
    prepareSource(sourceCode, sourcePath = null) {
        const { ast } = this.languageAnalysis.parse(sourceCode);

        if (!includesFiles(ast)) {
            return { ast, semanticModel: null, sources: null, linked: null };
        }

        const linked = linkProgram({
            sourceId: this.resolveLinkedPath(sourcePath),
            sourceCode,
            resolver: this.sourceResolver
        });
        const semantics = analyzeLinkedSemantics(linked, {
            semanticAnalyzer: this.languageAnalysis.semanticAnalyzer
        });
        const error = semantics.toError();

        if (error != null) {
            // Los formateadores nombran los demás archivos respecto de este.
            error.sourceDisplay = linked.displayOptions;
            throw error;
        }

        return {
            ast: linked.ast,
            semanticModel: semantics.semanticModel,
            sources: createRuntimeSources(linked),
            linked
        };
    }

    /**
     * El programa de un archivo de pruebas, como lo espera `TestExecutor`.
     *
     * @returns {{ ast: any, rootAST: any, semanticModel: any, sources: any, sourceCode: string, sourcePath: string }}
     */
    prepareTestProgram(sourceCode, sourcePath) {
        const { ast, semanticModel, sources, linked } = this.prepareSource(sourceCode, sourcePath);

        return {
            ast,
            rootAST: linked?.root.frontend.ast ?? ast,
            semanticModel: semanticModel ?? this.analyzeSemantics(ast),
            sources,
            sourceCode,
            sourcePath
        };
    }

    async tryPrepareTestProgram(sourceCode, sourcePath) {
        return this.tryOperation(() => this.prepareTestProgram(sourceCode, sourcePath));
    }

    /** Las rutas de `incluir` parten de la carpeta del archivo: hace falta su ruta. */
    resolveLinkedPath(sourcePath) {
        if (typeof sourcePath !== "string" || sourcePath.trim() === "") {
            throw new FrontendInputError(
                "Para usar «incluir», guarda primero el archivo: las rutas de los archivos incluidos se calculan desde su carpeta."
            );
        }

        // Una ruta ya absoluta se conserva: en Windows, «/carpeta» es la raíz
        // de la unidad actual y el resolutor la entiende así.
        return normalizeSourcePath(sourcePath) ?? path.resolve(sourcePath);
    }

    /**
     * Construye un artefacto sin escribir en el sistema de archivos.
     */
    createArtifact(
        ast,
        sourcePath,
        options = {}
    ) {
        const generator =
            options.generator ??
            this.generator;
        const generationContext = normalizeGenerationContext(options.generationContext ?? generator.generationContext);
        const {
            userCode,
            generatedCode,
            requiredCapabilities
        } = generator.generate(ast, {
            semanticModel:
                options.semanticModel,
            runtimeContext: options.runtimeContext,
            generationContext,
            sources: options.sources ?? null
        });

        return new CompilationArtifact({
            ast,
            sourcePath,
            temporary:
                options.temporary ?? false,
            userCode,
            generatedCode,
            generationContext,
            requiredCapabilities,
            exportProfile: options.exportProfile,
            exportProject: options.exportProject === true,
            guiBindingSpecifier: options.runtimeContext?.gui?.moduleUrl,
            runtimeNodeCommand: options.runtimeContext?.gui?.nodeExecutable
        });
    }

    /**
     * Genera y persiste un AST.
     */
    async compileAST(
        ast,
        sourcePath,
        options = {}
    ) {
        const semanticModel =
            options.semanticModel ??
            this.analyzeSemantics(ast);

        let runtimeContext = options.runtimeContext;
        // Sólo «Generar código JavaScript» solicita un proyecto npm. Las demás
        // superficies de compilación conservan su contrato de artefacto único.
        const exportProfile = options.exportProject === true && !options.temporary
            ? classifyJavaScriptExportProfile(semanticModel) : undefined;
        const exportGui = exportProfile === JavaScriptExportProfiles.GUI;
        if (exportGui) {
            // Exportar nunca aprovisiona ni arrastra la instalación privada del editor.
            runtimeContext = createGuiExportContext();
        }
        if (options.prepareRuntime && semanticModel.gui?.usage.requiresGui && !runtimeContext?.gui && this.runtimePreparation) {
            runtimeContext = await this.runtimePreparation.prepare({ semanticModel, signal: options.signal });
        }
        const assertActive = () => {
            if (!options.signal?.aborted) { return; }
            if (exportGui) { checkExportCancellation(options.signal); }
            throw new LanguageError("La ejecución fue cancelada.", "RuntimeExecutionError", null, {
                phase: "runtime", code: semanticModel.gui?.usage.requiresGui ? "CLRS_GUI_DEP_CANCELLED" : "CLRS_RUNTIME_CANCELLED"
            });
        };
        assertActive();

        const artifact = this.createArtifact(
            ast,
            sourcePath,
            {
                ...options,
                generationContext: options.generationContext ?? (options.temporary ? createExecutionGenerationContext() : undefined),
                semanticModel,
                runtimeContext,
                exportProfile
            }
        );

        if (exportProfile) { return this.projectExporter.export(artifact, { signal: options.signal }); }
        return materializeArtifact(artifact, this.fileEmitter, { createRunFiles: this.createRunFiles, assertActive });
    }

    /**
     * Ejecuta frontend, generación y persistencia.
     */
    async compileSource(
        sourceCode,
        sourcePath,
        options = {}
    ) {
        const { ast, semanticModel, sources } =
            this.prepareSource(sourceCode, sourcePath);

        return this.compileAST(
            ast,
            sourcePath,
            {
                ...options,
                ...(semanticModel == null ? {} : { semanticModel }),
                ...(sources == null ? {} : { sources })
            }
        );
    }

    async writeArtifact(artifact) {
        return this.fileEmitter
            .writeArtifact(artifact);
    }

    async runSource(sourceCode, sourcePath, options = {}) {
        const signal = options.signal ?? this.runtimeSignal;
        const artifact = await this.compileSource(
            sourceCode,
            sourcePath,
            { ...options, signal, temporary: true, prepareRuntime: true }
        );
        const execution =
            await this.runArtifact(artifact, { signal, environment: options.environment });

        return {
            artifact,
            execution
        };
    }

    async runArtifact(artifact, { signal, environment } = {}) {
        try {
            return await this.programRunner.run({
                ...(signal ? { signal } : {}),
                ...(environment ? { environment } : {}),
                ...(artifact.runtimeNodeCommand ? { command: artifact.runtimeNodeCommand } : {}),
                ...(artifact.requiredCapabilities?.includes("gui") ? { gui: true } : {}),
                displayName: artifact.sourceFileName,
                programPath: artifact.outputPath,
                cleanupPath: artifact.temporary && !artifact.ownsTemporaryFiles ? artifact.outputPath : null
            });
        } finally {
            await artifact.releaseTemporaryFiles?.();
        }
    }

    analyzeSemantics(ast) {
        return this.languageAnalysis.analyzeAST(ast);
    }

    async tryCompileSource(
        sourceCode,
        sourcePath,
        options = {}
    ) {
        return this.tryOperation(
            () => this.compileSource(
                sourceCode,
                sourcePath,
                options
            )
        );
    }

    async tryRunSource(
        sourceCode,
        sourcePath,
        options = {}
    ) {
        return this.tryOperation(
            () => this.runSource(
                sourceCode,
                sourcePath,
                options
            )
        );
    }

    async tryOperation(operation) {
        try {
            return {
                ok: true,
                value: await operation(),
                errors: []
            };
        } catch (error) {
            return {
                ok: false,
                value: null,
                errors: [
                    normalizeCompilationError(
                        error
                    )
                ]
            };
        }
    }
}

function normalizeCompilationError(error) {
    if (error instanceof LanguageError) {
        return error;
    }

    return new TranspilerError(
        error instanceof Error
            ? error.message
            : "Unknown compilation error.",
        null,
        { cause: error }
    );
}
