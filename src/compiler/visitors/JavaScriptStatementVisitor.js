import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { ASTVisitor } from "../../ast/visitors/ASTVisitor.js";
import { TranspilerError } from "../../errors/TranspilerError.js";
import * as Tokens from "../../lexer/tokens/Index.js";
import { normalizeGenerationContext } from "../GenerationContext.js";
import {
    JavaScriptExpressionVisitor
} from "./JavaScriptExpressionVisitor.js";
import {
    RuntimeLocationInstrumentation
} from "../runtime/RuntimeLocationInstrumentation.js";
import { TestCoverageInstrumentation } from "../runtime/TestCoverageInstrumentation.js";
import {
    RuntimeStateInstrumentation
} from "../runtime/RuntimeStateInstrumentation.js";
import {
    normalizeJavaScriptIdentifierResolver
} from "../JavaScriptIdentifierResolver.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";
import { declaresJavaScriptBinding } from "../JavaScriptBindingDeclarations.js";
import { evaluateLiteralStep, forLoopStep } from "../../ast/statements/ForNode.js";

/**
 * Emite instrucciones y bloques JavaScript.
 */
export class JavaScriptStatementVisitor extends ASTVisitor {

    constructor(
        expressionVisitor =
            new JavaScriptExpressionVisitor(),
        options = {}
    ) {
        super();

        if (
            !expressionVisitor ||
            typeof expressionVisitor.visit !== "function"
        ) {
            throw new TranspilerError(
                "A JavaScript expression visitor is required."
            );
        }

        this.expressionVisitor =
            expressionVisitor;
        // Al probar un archivo, su función principal sólo se ejecuta si se la llama.
        this.callsEntryFunction = true;
        this.generationContext = normalizeGenerationContext(options.generationContext);
        const { programKey } = this.generationContext;
        this.runtimeLocations =
            options.runtimeLocations ??
            new RuntimeLocationInstrumentation({ programKey });
        // Sin nada que medir, no emite nada.
        this.testCoverage = new TestCoverageInstrumentation({ programKey });
        this.runtimeState =
            options.runtimeState ??
            new RuntimeStateInstrumentation({ programKey });
        this.instrumentation = {
            locations: options.runtimeLocations,
            state: options.runtimeState
        };
        this.identifierResolver =
            normalizeJavaScriptIdentifierResolver(
                options.identifierResolver
            );
        this.setIdentifierResolver(
            this.identifierResolver
        );

        this.registerHandlers({
            [NodeTypes.ASSIGNMENT]:
                this.assignment,
            [NodeTypes.FUNCTION_DECLARATION]:
                this.functionsDeclaration,
            [NodeTypes.FUNCTION_CALL]:
                this.functionCall,
            [NodeTypes.WRITE_STATEMENT]:
                this.writeStatement,
            [NodeTypes.READ_STATEMENT]:
                this.readStatement,
            [NodeTypes.IF_STATEMENT]:
                this.ifStatement,
            [NodeTypes.WHILE_STATEMENT]:
                this.whileStatement,
            [NodeTypes.FOR_STATEMENT]:
                this.forStatement,
            [NodeTypes.RETURN_STATEMENT]:
                this.returnStatement
        });
    }

    emitProgram(statements) {
        return (
            this.runtimeState
                .registerGlobals(statements) +
            this.visitMany(statements).join("")
        );
    }

    /**
     * Mide la cobertura de unas pruebas; ver `TestCoverageInstrumentation`.
     *
     * @returns {() => void} restaura la anterior
     */
    setCoverage(coverage) {
        const previous = this.testCoverage;

        this.testCoverage = coverage;

        return () => { this.testCoverage = previous; };
    }

    /** Tabla de archivos de un programa enlazado para la instrumentación. */
    setSources(sources) {
        const restore = [this.runtimeLocations, this.runtimeState]
            .map(instrumentation => instrumentation.setSources?.(sources ?? null));

        return () => restore.forEach(callback => callback?.());
    }

    setGenerationContext(generationContext) {
        const { programKey } = generationContext;
        if (programKey === this.generationContext.programKey) { return () => {}; }

        const previous = {
            generationContext: this.generationContext,
            runtimeLocations: this.runtimeLocations,
            runtimeState: this.runtimeState
        };
        this.generationContext = generationContext;
        this.runtimeLocations = this.instrumentation.locations ?? new RuntimeLocationInstrumentation({ programKey });
        this.runtimeState = this.instrumentation.state ?? new RuntimeStateInstrumentation({
            programKey,
            identifierResolver: this.identifierResolver
        });
        return () => Object.assign(this, previous);
    }

    /**
     * Declara con `let` sólo en la asignación que crea la variable; las
     * demás asignaciones reasignan el mismo binding. Una escritura en un
     * elemento crea el arreglo si todavía no lo es.
     */
    generateVariable(identifier, dimensions) {
        const emittedIdentifier =
            this.identifierResolver.resolve(
                identifier
            );
        const declares =
            this.declaresBinding(identifier);
        const createArray = `cre_array_${this.generationContext.programKey}`;

        if (declares == null) {
            // Sin modelo semántico no hay ámbitos de bloque: se conserva la
            // declaración por función, que admite redeclarar.
            return dimensions === 0
                ? `var ${emittedIdentifier};\n`
                : `var ${emittedIdentifier} = ${createArray}(${emittedIdentifier}, ${dimensions});\n`;
        }

        if (dimensions === 0) {
            return declares
                ? `let ${emittedIdentifier};\n`
                : "";
        }

        return declares
            ? `let ${emittedIdentifier} = ${createArray}(undefined, ${dimensions});\n`
            : `${emittedIdentifier} = ${createArray}(${emittedIdentifier}, ${dimensions});\n`;
    }

    /**
     * ¿Esta asignación es la que declara la variable en su bloque? `null`
     * cuando no hay modelo semántico que lo decida.
     */
    declaresBinding(identifier) {
        return declaresJavaScriptBinding(
            this.identifierResolver.semanticModel,
            identifier
        );
    }

    assignment(statement) {
        if (!statement.left || !statement.right) {
            throw new TranspilerError(
                "The assignment must have a left-hand side and a right-hand side",
                statement.location
            );
        }

        const target =
            this.expressionVisitor.visit(statement.left);
        const value =
            this.expressionVisitor.visit(statement.right);
        const identifier =
            statement.left?.type ===
                NodeTypes.ACCESS
                ? statement.left.identifier
                : statement.left;
        const dimensions =
            statement.left.indexes != undefined
                ? statement.left.indexes.length
                : 0;

        return (
            this.markStatement(
                statement.location
            ) +
            this.generateVariable(
                identifier,
                dimensions
            ) +
            `${target} = ${value};\n`
        );
    }

    functionsDeclaration(statement) {
        const previousAwaitCalls = this.expressionVisitor.awaitCalls;
        const symbol = this.identifierResolver.semanticModel?.getSymbol(statement.identifier);
        this.expressionVisitor.awaitCalls = !this.expressionVisitor.gui?.synchronousFunctions.has(symbol);
        try {
            return this.emitFunctionDeclaration(statement);
        } finally {
            this.expressionVisitor.awaitCalls = previousAwaitCalls;
        }
    }

    emitFunctionDeclaration(statement) {
        const publicIdentifier =
            statement.identifier.name;
        const identifier =
            this.identifierResolver.resolve(
                statement.identifier
            );
        const parameters =
            statement.parameters ?? [];

        let instruction =
            `${this.expressionVisitor.awaitCalls ? "async " : ""}function ${identifier}(`;

        instruction +=
            parameters
                .map(parameter =>
                    this.identifierResolver
                        .resolve(
                            parameter.identifier
                        )
                )
                .join(", ");

        instruction += ") {\n";
        instruction +=
            this.indentInstruction(
                this.testCoverage
                    .markFunction(statement)
            );
        instruction +=
            this.indentInstruction(
                this.runtimeState
                    .enterFrame(statement)
            );
        instruction += "\ttry {\n";
        instruction +=
            this.indentInstruction(
                this.buildBlock(
                    statement.body
                        ?.statements
                )
            );
        if (this.expressionVisitor.gui?.usage.requiresGui) {
            instruction += `\t} catch ($clrs$gui$error) {\n\t\tthrow locateRuntimeError_${this.generationContext.programKey}($clrs$gui$error);\n`;
        }
        instruction += "\t} finally {\n";
        instruction +=
            this.indentInstruction(
                this.indentInstruction(
                    this.runtimeState
                        .leaveFrame()
                )
            );
        instruction += "\t}\n";
        instruction += "}\n";

        if (publicIdentifier === ENTRY_FUNCTION_NAME && this.callsEntryFunction) {
            instruction +=
                this.runtimeLocations.mark(
                    statement.location,
                    { debug: false }
                ) +
                `${this.expressionVisitor.awaitCalls ? "await " : ""}${identifier}();\n`;
        }

        return instruction;
    }

    functionCall(statement) {
        return (
            this.markStatement(
                statement.location
            ) +
            this.expressionVisitor.visit(statement) +
            ";\n"
        );
    }

    writeStatement(statement) {
        const values =
            this.expressionVisitor
                .visitMany(statement.expressions ?? [])
                .join(", ");

        return (
            this.markStatement(
                statement.location
            ) +
            `console.log(${values});\n`
        );
    }

    readStatement(statement) {
        const identifiers =
            statement.identifiers ?? [];

        return (
            this.markStatement(
                statement.location
            ) +
            identifiers
            .map(identifier => {
                const expression =
                    this.expressionVisitor.visit(
                        identifier
                    );

                return `
${expression} = String(await inputData_${this.generationContext.programKey}());

if (${expression}.trim() !== "" && !Number.isNaN(Number(${expression}))) {
    ${expression} = Number(${expression});
} else if (${expression} === "${Tokens.FalseLiteral.LABEL}") {
    ${expression} = false;
} else if (${expression} === "${Tokens.TrueLiteral.LABEL}") {
    ${expression} = true;
}
`;
            })
            .join("")
        );
    }

    ifStatement(statement) {
        const condition =
            this.expressionVisitor.visit(
                statement.condition
            );
        const thenBlock =
            this.buildBlock(
                statement.thenBlock?.statements
            );
        const elseIfBranches =
            statement.elseIfBranches ?? [];
        const elseBlock =
            statement.elseBlock?.statements;

        const trackedCondition =
            this.runtimeLocations.wrap(
                this.testCoverage
                    .wrapBranch(
                        condition,
                        statement.condition
                            ?.location ??
                            statement.location
                    ),
                statement.condition?.location ??
                    statement.location
            );
        let instruction =
            `if (${trackedCondition}) {\n${thenBlock}\n}\n`;

        instruction += elseIfBranches
            .map(branch => {
                const branchCondition =
                    this.expressionVisitor.visit(
                        branch.condition
                    );
                const body =
                    this.buildBlock(
                        branch.block?.statements
                    );
                const trackedBranchCondition =
                    this.runtimeLocations.wrap(
                        this.testCoverage
                            .wrapBranch(
                                branchCondition,
                                branch.condition
                                    ?.location ??
                                    branch.location ??
                                    statement.location
                            ),
                        branch.condition?.location ??
                            branch.location ??
                            statement.location
                    );

                return `else if (${trackedBranchCondition}) {\n${body}\n}\n`;
            })
            .join("");

        if (elseBlock) {
            instruction +=
                `else {\n${this.buildBlock(elseBlock)}\n}\n`;
        }

        return instruction;
    }

    /**
     * Emite un bloque. Si declara variables, las registra para el depurador al
     * entrar y las retira al salir; una salida anticipada con `retornar`
     * descarta el marco completo.
     */
    buildBlock(statements = []) {
        const enter =
            this.runtimeState.enterBlock(statements);
        const instructions =
            this.visitMany(statements);

        if (enter !== "") {
            instructions.unshift(enter);
            instructions.push(this.runtimeState.leaveBlock());
        }

        return instructions
            .map(instruction =>
                this.indentInstruction(
                    instruction
                )
            )
            .join("");
    }

    indentInstruction(instruction) {
        return String(instruction)
            .split("\n")
            .map(line =>
                line === ""
                    ? ""
                    : "\t" + line
            )
            .join("\n");
    }

    whileStatement(statement) {
        const condition =
            this.expressionVisitor.visit(
                statement.condition
            );
        const body =
            this.buildBlock(
                statement.body?.statements
            );

        const trackedCondition =
            this.runtimeLocations.wrap(
                this.testCoverage
                    .wrapLoop(
                        condition,
                        statement.condition
                            ?.location ??
                            statement.location
                    ),
                statement.condition?.location ??
                    statement.location
            );

        return `while (${trackedCondition}) {\n${body}\n}\n`;
    }

    forStatement(statement) {
        const variable =
            this.identifierResolver.resolve(
                statement.initializer?.left
            );
        const conditionOperator =
            statement.condition?.operator;
        const incrementOperator =
            statement.increment?.right?.operator;
        const start =
            this.expressionVisitor.visit(
                statement.initializer?.right
            );
        const end =
            this.expressionVisitor.visit(
                statement.condition?.right
            );
        const incrementValue =
            this.forStepValue(statement);
        const body =
            this.buildBlock(
                statement.body?.statements
            );
        const ownsVariable =
            this.ownsLoopVariable(statement) === true;
        const keyword = {
            true: "let ",
            false: "",
            null: "var "
        }[String(this.ownsLoopVariable(statement))];
        const loopCondition =
            this.runtimeLocations.wrap(
                this.testCoverage
                    .wrapLoop(
                        `${variable} ${conditionOperator} ${end}`,
                        statement.condition
                            ?.location ??
                            statement.location
                    ),
                statement.condition?.location ??
                    statement.location
            );
        // La variable propia del ciclo sólo es visible desde la cabecera:
        // la condición actualiza su lectura en cada vuelta.
        const trackedCondition = ownsVariable
            ? `(${this.runtimeState.loopProvider(statement.initializer.left)}, ${loopCondition})`
            : loopCondition;
        const trackedIncrement =
            this.runtimeLocations.wrap(
                `${variable} ${incrementOperator} ${incrementValue}`,
                statement.increment?.location ??
                    statement.location
            );

        return (
            this.markStatement(
                statement.initializer?.location ??
                    statement.location
            ) +
            (ownsVariable
                ? this.runtimeState.enterLoop(statement.initializer.left)
                : "") +
            `for (${keyword}${variable} = ${start}; ${trackedCondition}; ${variable} = ${trackedIncrement}) {\n${body}\n}\n` +
            (ownsVariable
                ? this.runtimeState.leaveBlock()
                : "")
        );
    }

    /**
     * Valor que se suma (hasta) o resta (bajahasta) en cada vuelta.
     *
     * - Sin cláusula paso: el 1 implícito.
     * - Paso literal mayor que cero: se emite tal cual.
     * - Paso calculado: se evalúa en cada vuelta y se comprueba en ejecución.
     *
     * Todo paso que no sea un número ni esté ya entre paréntesis se agrupa, para que
     * `i - (a - b)` no se convierta en `i - a - b`.
     */
    forStepValue(statement) {
        const step = forLoopStep(statement);
        const value =
            this.expressionVisitor.visit(
                statement.increment?.right?.right
            );

        if (step == null) {
            return value;
        }

        const literal = evaluateLiteralStep(step);

        if (literal?.kind === "number" && literal.value > 0) {
            return [NodeTypes.NUMBER_LITERAL, NodeTypes.GROUP_EXPRESSION].includes(step.type)
                ? value
                : `(${value})`;
        }

        return `checkForStep_${this.generationContext.programKey}(${value})`;
    }

    /**
     * La variable de control pertenece al ciclo salvo que ya fuera visible;
     * en ese caso el ciclo reutiliza el binding exterior.
     */
    ownsLoopVariable(statement) {
        const identifier = statement.initializer?.left;
        const symbol =
            this.identifierResolver.semanticModel?.getSymbol?.(identifier) ??
            null;

        if (symbol == null) {
            return null;
        }

        return symbol.scope?.node === statement;
    }

    returnStatement(statement) {
        const expression =
            this.expressionVisitor.visit(
                statement.expression
            );

        return (
            this.markStatement(
                statement.location
            ) +
            `return ${expression};\n`
        );
    }

    markStatement(location) {
        return (
            this.runtimeLocations.mark(location) +
            this.testCoverage
                .markStatement(location)
        );
    }

    setIdentifierResolver(resolver) {
        const previous =
            this.identifierResolver;

        this.identifierResolver =
            normalizeJavaScriptIdentifierResolver(
                resolver
            );
        this.expressionVisitor
            .setIdentifierResolver(
                this.identifierResolver
            );
        this.runtimeState
            .setIdentifierResolver(
                this.identifierResolver
            );

        return previous;
    }
}
