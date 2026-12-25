import { NodeTypes } from "../ast/core/NodeTypes.js";
import { TranspilerError } from "../errors/TranspilerError.js";
import { normalizeGenerationContext } from "./GenerationContext.js";
import { buildProgramRuntime } from "./runtime/ProgramRuntimeSource.js";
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
import {
    collectRuntimeCoveragePoints
} from "./runtime/RuntimeCoverageCatalog.js";
import { LibraryModule } from "../standard-library/LibraryNames.js";
import { assembleGuiJavaScript } from "./gui/GuiJavaScriptAssembly.js";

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
        const previousSettles = this.expressionVisitor.settlesGuiCalls;
        this.expressionVisitor.settlesGuiCalls = options.isTestProgram === true;
        const restoreLocations = this.expressionVisitor.setLocations?.(this.statementVisitor.runtimeLocations ?? null);

        try {
            return this.statementVisitor
                .emitProgram(ast.statements);
        } finally {
            this.expressionVisitor.gui = previousGui;
            this.expressionVisitor.settlesGuiCalls = previousSettles;
            this.statementVisitor.callsEntryFunction = previousEntry;
            restoreLocations?.();
            this.statementVisitor
                .setIdentifierResolver(
                    previousResolver
                );
            restoreSources?.();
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
            isTestProgram: options.isTestProgram === true
        });
        if (semanticModel.gui?.usage.requiresGui) {
            return assembleGuiJavaScript({ dependencies, library, userCode: emittedCode,
                endProgram, gui: semanticModel.gui, runtimeContext: options.runtimeContext, generationContext,
                isTestProgram: options.isTestProgram === true });
        }

        return (
            dependencies +
            library +
            emittedCode +
            endProgram
        );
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
            requiredCapabilities: semanticModel.gui?.usage.capabilities ?? Object.freeze([]),
            coveragePoints:
                collectRuntimeCoveragePoints(ast, { sources: options.sources })
        };
    }

    /**
     * El programa como módulo que se puede cargar muchas veces para probarlo:
     * ver `buildProgramRuntime`. No llama a la función principal.
     *
     * @param {import("../ast/core/ASTTypes.js").ProgramNode} ast
     * @param {{ functions: Iterable<string>, semanticModel?: any, sources?: any, runtimeContext?: any }} options
     * `functions`: las que quien lo carga necesita llamar.
     * @returns {string}
     */
    generateTestProgram(ast, { functions, ...options }) {
        const generationContext = normalizeGenerationContext(options.generationContext ?? this.generationContext);
        const semanticModel = options.semanticModel ?? this.semanticAnalyzer.analyze(ast);
        const settings = { ...options, semanticModel, generationContext, isTestProgram: true };
        const userCode = this.emitProgram(ast, settings);
        const names = new Set(functions);
        const resolver = this.identifierResolverFactory(semanticModel);
        const emitted = new Map(ast.statements
            .filter(node => node.type === NodeTypes.FUNCTION_DECLARATION && names.has(node.identifier.name))
            .map(node => [node.identifier.name, resolver.resolve(node.identifier)]));

        return this.assembleProgram(ast, userCode + buildTestProgramCall(generationContext.programKey, emitted, {
            isGui: semanticModel.gui?.usage.requiresGui === true
        }), settings);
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

    statementType(statement) {
        return this.statementVisitor.visit(statement);
    }

    getExpression(expression) {
        return this.expressionVisitor.visit(expression);
    }

    getOperator(operator) {
        return this.expressionVisitor.getOperator(operator);
    }

    getLiteral(literal) {
        return this.expressionVisitor.getLiteral(literal);
    }

    getReferenceName(expression) {
        return this.expressionVisitor
            .getReferenceName(expression);
    }

    generateVariable(identifier, dimensions) {
        return this.statementVisitor
            .generateVariable(
                identifier,
                dimensions
            );
    }

    assignment(statement) {
        return this.statementVisitor
            .assignment(statement);
    }

    functionsDeclaration(statement) {
        return this.statementVisitor
            .functionsDeclaration(statement);
    }

    functionCall(statement) {
        return this.statementVisitor
            .functionCall(statement);
    }

    writeStatement(statement) {
        return this.statementVisitor
            .writeStatement(statement);
    }

    readStatement(statement) {
        return this.statementVisitor
            .readStatement(statement);
    }

    ifStatement(statement) {
        return this.statementVisitor
            .ifStatement(statement);
    }

    buildBlock(statements = []) {
        return this.statementVisitor
            .buildBlock(statements);
    }

    whileStatement(statement) {
        return this.statementVisitor
            .whileStatement(statement);
    }

    forStatement(statement) {
        return this.statementVisitor
            .forStatement(statement);
    }

    returnStatement(statement) {
        return this.statementVisitor
            .returnStatement(statement);
    }
}
