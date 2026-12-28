import { NodeTypes } from "../ast/core/NodeTypes.js";
import { TranspilerError } from "../errors/TranspilerError.js";
import { normalizeGenerationContext } from "./GenerationContext.js";
import { buildProgramRuntime } from "./runtime/ProgramRuntimeSource.js";
import { OwnershipInstrumentation } from "./runtime/OwnershipInstrumentation.js";
import { TestCoverageInstrumentation } from "./runtime/TestCoverageInstrumentation.js";
import { buildTestProgramCall } from "./runtime/source/RuntimeFramingSource.js";
import {
    JavaScriptExpressionVisitor
} from "./visitors/JavaScriptExpressionVisitor.js";
import {
    JavaScriptStatementVisitor
} from "./visitors/JavaScriptStatementVisitor.js";
import {
    SemanticAnalyzer
} from "../semantic/SemanticAnalyzer.js";
import {
    JavaScriptIdentifierResolver
} from "./JavaScriptIdentifierResolver.js";
import { LibraryModule } from "../standard-library/LibraryNames.js";
import { OwnerFlow } from "../semantic/OwnerFlow.js";
import { findSynchronousFunctions } from "../semantic/SynchronousFunctions.js";
import { assembleGuiJavaScript } from "./gui/GuiJavaScriptAssembly.js";

/**
 * En un programa gráfico, cada operación deja pasar a los eventos que provocó, así que las
 * funciones que las usan esperan; no lo hacen las que sólo calculan ni las que responden a
 * un evento en el acto.
 */
function findProgramSynchronousFunctions(ast, semanticModel) {
    const { gui } = semanticModel;

    return gui?.usage.requiresGui
        ? new Set([...gui.synchronousFunctions, ...findSynchronousFunctions(ast, semanticModel, { usesGui: false }).keys()])
        : findSynchronousFunctions(ast, semanticModel);
}

/**
 * Va lo primero en un programa con memoria. Un módulo ya es estricto, pero al construir el ejecutable deja de serlo,
 * y entonces el número que recibe cada función con `Reservar.call(5, …)` llegaría como un objeto distinto cada vez.
 */
const STRICT_MODE = "// @ts-nocheck\n\"use strict\";\n";

/**
 * Generador puro de JavaScript. No conoce rutas, archivos ni procesos.
 */
export class JavaScriptGenerator {

    constructor(options = {}) {
        this.generationContext = normalizeGenerationContext(options.generationContext);
        this.expressionVisitor =
            options.expressionVisitor ??
            new JavaScriptExpressionVisitor();
        this.statementVisitor =
            options.statementVisitor ??
            new JavaScriptStatementVisitor(
                this.expressionVisitor,
                { generationContext: this.generationContext }
            );
        this.semanticAnalyzer =
            options.semanticAnalyzer ??
            new SemanticAnalyzer();
        this.identifierResolverFactory =
            options.identifierResolverFactory ??
            (semanticModel =>
                new JavaScriptIdentifierResolver(
                    semanticModel
                ));
    }

    /**
     * @param {import("../ast/core/ASTTypes.js").ProgramNode} ast
     * @returns {string}
     */
    emitProgram(ast, options = {}) {
        this.assertProgram(ast);

        const generationContext = normalizeGenerationContext(options.generationContext ?? this.generationContext);
        const semanticModel =
            options.semanticModel ??
            this.semanticAnalyzer.analyze(ast);
        const resolver =
            this.identifierResolverFactory(
                semanticModel
            );
        const restoreContext = this.statementVisitor.setGenerationContext?.(generationContext);
        const restoreCoverage = options.coverage == null
            ? null
            : this.statementVisitor.setCoverage(options.coverage);
        const restoreSources = this.statementVisitor.setSources?.(options.sources ?? null);
        const previousResolver =
            this.statementVisitor
                .setIdentifierResolver(
                    resolver
                );
        const previousEntry = this.statementVisitor.callsEntryFunction;
        this.statementVisitor.callsEntryFunction = options.isTestProgram !== true;
        const previousGui = this.expressionVisitor.gui;
        this.expressionVisitor.gui = semanticModel.gui ?? null;
        const previousSynchronous = this.expressionVisitor.synchronousFunctions;
        this.expressionVisitor.synchronousFunctions = findProgramSynchronousFunctions(ast, semanticModel);
        const previousMemory = this.expressionVisitor.usesMemory;
        this.expressionVisitor.usesMemory = semanticModel.usesMemory;
        const restoreOwnership = this.statementVisitor.setOwnership?.(new OwnershipInstrumentation({
            programKey: generationContext.programKey,
            program: ast,
            flow: semanticModel.usesMemory ? new OwnerFlow(ast, semanticModel) : null,
            getSymbol: node => semanticModel.getSymbol(node)
        }));
        const previousSettles = this.expressionVisitor.settlesGuiCalls;
        this.expressionVisitor.settlesGuiCalls = options.isTestProgram === true;
        const restoreLocations = this.expressionVisitor.setLocations?.(this.statementVisitor.runtimeLocations ?? null);

        try {
            return this.statementVisitor
                .emitProgram(ast.statements, ast.structures);
        } finally {
            this.expressionVisitor.gui = previousGui;
            this.expressionVisitor.synchronousFunctions = previousSynchronous;
            this.expressionVisitor.settlesGuiCalls = previousSettles;
            this.expressionVisitor.usesMemory = previousMemory;
            restoreOwnership?.();
            this.statementVisitor.callsEntryFunction = previousEntry;
            restoreLocations?.();
            this.statementVisitor
                .setIdentifierResolver(
                    previousResolver
                );
            restoreSources?.();
            restoreCoverage?.();
            restoreContext?.();
        }
    }

    /**
     * @param {import("../ast/core/ASTTypes.js").ProgramNode} ast
     * @param {string|null} [userCode]
     * @returns {string}
     */
    assembleProgram(ast, userCode = null, options = {}) {
        const semanticModel = options.semanticModel ?? this.semanticAnalyzer.analyze(ast);
        const generationContext = normalizeGenerationContext(options.generationContext ?? this.generationContext);
        const emittedCode =
            userCode ?? this.emitProgram(ast, { semanticModel, generationContext, sources: options.sources });

        if (userCode != null) {
            this.assertProgram(ast);
        }

        const { dependencies, library, endProgram } = buildProgramRuntime(generationContext, {
            sources: options.sources,
            standardFunctions: semanticModel.usedFunctions(LibraryModule.STANDARD),
            testingFunctions: semanticModel.usedFunctions(LibraryModule.TESTING),
            memoryNames: semanticModel.usedFunctions(LibraryModule.MEMORY),
            usesMemory: semanticModel.usesMemory,
            isTestProgram: options.isTestProgram === true,
            coveragePointCount: options.coverage?.points.length ?? 0
        });
        const program = semanticModel.gui?.usage.requiresGui
            ? assembleGuiJavaScript({ dependencies, library, userCode: emittedCode,
                endProgram, gui: semanticModel.gui, runtimeContext: options.runtimeContext, generationContext,
                isTestProgram: options.isTestProgram === true })
            : dependencies + library + emittedCode + endProgram;

        return semanticModel.usesMemory ? STRICT_MODE + program : program;
    }

    /**
     * @param {import("../ast/core/ASTTypes.js").ProgramNode} ast
     */
    generate(ast, options = {}) {
        const generationContext = normalizeGenerationContext(options.generationContext ?? this.generationContext);
        const semanticModel = options.semanticModel ?? this.semanticAnalyzer.analyze(ast);
        const userCode = this.emitProgram(
            ast,
            { ...options, semanticModel, generationContext }
        );

        return {
            userCode,
            generatedCode:
                this.assembleProgram(ast, userCode, { ...options, semanticModel, generationContext }),
            requiredCapabilities: semanticModel.gui?.usage.capabilities ?? Object.freeze([])
        };
    }

    /**
     * El programa como módulo que se puede cargar muchas veces para probarlo:
     * ver `buildProgramRuntime`. No llama a la función principal.
     *
     * @param {import("../ast/core/ASTTypes.js").ProgramNode} ast
     * @param {{ functions: Iterable<string>, semanticModel?: any, sources?: any, runtimeContext?: any,
     *   measures?: ((location: any) => boolean)|null }} options
     * `functions`: las que quien lo carga necesita llamar. `measures`: el código
     * cuya cobertura se mide; ver `TestCoverageInstrumentation`.
     * @returns {{ generatedCode: string, coveragePoints: ReadonlyArray<any> }}
     */
    generateTestProgram(ast, { functions, measures = null, ...options }) {
        const generationContext = normalizeGenerationContext(options.generationContext ?? this.generationContext);
        const semanticModel = options.semanticModel ?? this.semanticAnalyzer.analyze(ast);
        const coverage = new TestCoverageInstrumentation({
            programKey: generationContext.programKey, sources: options.sources, measures
        });
        const settings = { ...options, semanticModel, generationContext, coverage, isTestProgram: true };
        const userCode = this.emitProgram(ast, settings);
        const names = new Set(functions);
        const resolver = this.identifierResolverFactory(semanticModel);
        const emitted = new Map(ast.statements
            .filter(node => node.type === NodeTypes.FUNCTION_DECLARATION && names.has(node.identifier.name))
            .map(node => [node.identifier.name, resolver.resolve(node.identifier)]));

        const call = buildTestProgramCall(generationContext.programKey, emitted, {
            isGui: semanticModel.gui?.usage.requiresGui === true
        });

        return {
            generatedCode: this.assembleProgram(ast, userCode + call, settings),
            coveragePoints: coverage.points
        };
    }

    assertProgram(ast) {
        if (!ast) {
            throw new TranspilerError(
                "There is no AST to analyze"
            );
        }

        if (ast.type !== NodeTypes.PROGRAM) {
            throw new TranspilerError(
                "The root node must be a Program",
                ast.location
            );
        }
    }
}
