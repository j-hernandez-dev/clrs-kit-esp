import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { receivedParameters } from "../../ast/declarations/MethodHeaderNode.js";
import { ASTVisitor } from "../../ast/visitors/ASTVisitor.js";
import { TranspilerError } from "../../errors/TranspilerError.js";
import { normalizeGenerationContext } from "../GenerationContext.js";
import {
    isMemoryPlace,
    JavaScriptExpressionVisitor
} from "./JavaScriptExpressionVisitor.js";
import {
    RuntimeLocationInstrumentation
} from "../runtime/RuntimeLocationInstrumentation.js";
import { TestCoverageInstrumentation } from "../runtime/TestCoverageInstrumentation.js";
import {
    RuntimeStateInstrumentation
} from "../runtime/RuntimeStateInstrumentation.js";
import { OwnershipInstrumentation } from "../runtime/OwnershipInstrumentation.js";
import {
    normalizeJavaScriptIdentifierResolver
} from "../JavaScriptIdentifierResolver.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";
import { declaresJavaScriptBinding } from "../JavaScriptBindingDeclarations.js";
import { evaluateLiteralStep, forLoopStep } from "../../ast/statements/ForNode.js";

/** Dónde estaba el programa cuando llamó a la función. Ningún nombre de CLRS puede escribirse así. */
const CALLER_LOCATION = "$clrs$caller";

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
        // Si la función que se emite vuelve a la ubicación de quien llamó en su `finally`.
        this.returnsAtEnd = false;
        this.generationContext = normalizeGenerationContext(options.generationContext);
        this.expressionVisitor.programKey = this.generationContext.programKey;
        const { programKey } = this.generationContext;
        this.runtimeLocations =
            options.runtimeLocations ??
            new RuntimeLocationInstrumentation({ programKey });
        // Sin nada que medir, no emite nada.
        this.testCoverage = new TestCoverageInstrumentation({ programKey });
        this.ownership = new OwnershipInstrumentation({ programKey });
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
            [NodeTypes.METHOD_CALL]:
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

    /** Las estructuras van antes que todo: una función las puede usar desde el principio. */
    emitProgram(statements, structures = []) {
        return (
            structures.map(structure => this.emitStructure(structure)).join("") +
            this.runtimeState
                .registerGlobals(statements) +
            this.visitMany(statements).join("")
        );
    }

    emitStructure({ identifier, fields }) {
        const list = fields
            .map(({ field, valueType }) => `[${JSON.stringify(field.name)}, ${this.identifierResolver.resolve(valueType)}]`)
            .join(", ");
        const { semanticModel } = this.identifierResolver;
        const methods = [...semanticModel?.methods.get(semanticModel.getSymbol(identifier)) ?? []]
            .map(([name, symbol]) => `${JSON.stringify(name)}: ${this.identifierResolver.resolve(symbol.declarations[0].node)}`);

        return `const ${this.identifierResolver.resolve(identifier)} = ` +
            `${this.expressionVisitor.helper("defineStructure")}(${JSON.stringify(identifier.name)}, [${list}]` +
            `${methods.length === 0 ? "" : `, { ${methods.join(", ")} }`});\n`;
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

    /**
     * Libera los bloques con propiedad; ver `OwnershipInstrumentation`.
     *
     * @returns {() => void} restaura la anterior
     */
    setOwnership(ownership) {
        const previous = this.ownership;

        this.ownership = ownership;
        this.expressionVisitor.ownership = ownership;

        return () => {
            this.ownership = previous;
            this.expressionVisitor.ownership = previous;
        };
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
        this.expressionVisitor.programKey = programKey;
        this.runtimeLocations = this.instrumentation.locations ?? new RuntimeLocationInstrumentation({ programKey });
        this.runtimeState = this.instrumentation.state ?? new RuntimeStateInstrumentation({
            programKey,
            identifierResolver: this.identifierResolver
        });
        return () => {
            Object.assign(this, previous);
            this.expressionVisitor.programKey = previous.generationContext.programKey;
        };
    }

    /**
     * `let` sólo en la asignación que crea la variable: las demás cambian la
     * misma. Sin modelo semántico no hay ámbitos de bloque, y `var` admite
     * declararla otra vez.
     */
    declarationKeyword(identifier) {
        const declares = this.declaresBinding(identifier);

        return declares === false
            ? ""
            : declares == null ? "var " : "let ";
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

        const { left, right } = statement;
        const value = this.expressionVisitor.emitStored(right, { target: this.expressionVisitor.emitHolder(left) });

        return (
            this.markStatement(
                statement.location
            ) +
            (isMemoryPlace(left)
                ? this.ownership.settle(this.expressionVisitor.emitPlaceWrite(left, value))
                : `${this.declarationKeyword(left)}${this.identifierResolver.resolve(left)} = ` +
                    this.ownership.settle(this.ownership.assign(left, value))) +
            ";\n"
        );
    }

    functionsDeclaration(statement) {
        const previousAwaitCalls = this.expressionVisitor.awaitCalls;
        const symbol = this.identifierResolver.semanticModel?.getSymbol(statement.identifier);
        this.expressionVisitor.awaitCalls = !this.expressionVisitor.synchronousFunctions.has(symbol);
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
            receivedParameters(statement);

        let instruction =
            `${this.expressionVisitor.awaitCalls ? "async " : ""}function ${identifier}(`;

        instruction +=
            parameters
                // Un argumento que falta es NULO, no un valor de JavaScript.
                .map(parameter =>
                    `${this.identifierResolver
                        .resolve(
                            parameter.identifier
                        )} = null`
                )
                .join(", ");

        instruction += ") {\n";
        instruction += `\tconst ${CALLER_LOCATION} = currentRuntimeLocation_${this.generationContext.programKey}();\n`;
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
        // Al terminar sus variables puede haber un error, y es de esta función: sólo después se
        // vuelve a la ubicación de quien llamó. Un error que sale de ella guarda antes la suya.
        const previousReturn = this.returnsAtEnd;
        this.returnsAtEnd = this.ownership.usesOwners(statement);
        instruction += "\ttry {\n";
        instruction +=
            this.indentInstruction(
                this.buildBlock(
                    statement.body,
                    statement
                ) +
                (statement.body?.statements.at(-1)?.type === NodeTypes.RETURN_STATEMENT
                    ? ""
                    : this.indentInstruction(this.emitReturn("null")))
            );
        if (this.returnsAtEnd || this.expressionVisitor.gui?.usage.requiresGui) {
            instruction += `\t} catch ($clrs$gui$error) {\n\t\tthrow locateRuntimeError_${this.generationContext.programKey}($clrs$gui$error);\n`;
        }
        instruction += "\t} finally {\n";
        if (this.returnsAtEnd) {
            instruction += `\t\t${this.emitRestore("null")};\n`;
        }
        this.returnsAtEnd = previousReturn;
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
                `${this.ownership.discard(
                    `${this.expressionVisitor.awaitCalls ? "await " : ""}${identifier}()`,
                    this.ownership.returnsOwner(statement)
                )};\n`;
        }

        return instruction;
    }

    functionCall(statement) {
        return (
            this.markStatement(
                statement.location
            ) +
            this.ownership.settle(
                this.ownership.discard(
                    this.expressionVisitor.emitCall(statement),
                    this.ownership.mayOwn(statement)
                )
            ) +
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
            `${this.ownership.settle(`writeLine_${this.generationContext.programKey}(${values})`)};\n`
        );
    }

    readStatement(statement) {
        const value = `await readValue_${this.generationContext.programKey}()`;

        return this.markStatement(statement.location) +
            (statement.identifiers ?? []).map(target => isMemoryPlace(target)
                ? `${this.ownership.settle(this.expressionVisitor.emitPlaceWrite(target, value))};\n`
                : `${this.identifierResolver.resolve(target)} = ${this.ownership.assign(target, value)};\n`).join("");
    }

    /** Una expresión de la cabecera de una instrucción, que termina cuando ya se sabe su valor. */
    emitHeader(expression) {
        return this.ownership.settle(this.expressionVisitor.visit(expression));
    }

    ifStatement(statement) {
        const condition =
            this.emitHeader(
                statement.condition
            );
        const thenBlock =
            this.buildBlock(
                statement.thenBlock
            );
        const elseIfBranches =
            statement.elseIfBranches ?? [];
        const { elseBlock } =
            statement;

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
                    this.emitHeader(
                        branch.condition
                    );
                const body =
                    this.buildBlock(
                        branch.block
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

        if (elseBlock?.statements) {
            instruction +=
                `else {\n${this.buildBlock(elseBlock)}\n}\n`;
        }

        return instruction;
    }

    /**
     * Emite un bloque. Si declara variables, las registra para el depurador al
     * entrar y las retira al salir; una salida anticipada con `retornar`
     * descarta el marco completo. Si alguna puede tener la propiedad de un bloque
     * de memoria, al terminar lo libera.
     *
     * @param {any} block
     * @param {any} [declaration] la función de la que es el cuerpo: sus parámetros
     * son del mismo ámbito que sus variables
     */
    buildBlock(block, declaration = null) {
        const statements = block?.statements ?? [];

        this.ownership.open(declaration ?? block);

        const received = (declaration == null ? [] : receivedParameters(declaration)).map(({ identifier }) =>
            this.ownership.receive(identifier, this.identifierResolver.resolve(identifier)));
        const enter =
            this.runtimeState.enterBlock(statements);
        const instructions =
            this.visitMany(statements);

        if (enter !== "") {
            instructions.unshift(enter);
            instructions.push(this.runtimeState.leaveBlock());
        }

        const owners = this.ownership.close();
        const body = [...received, ...instructions]
            .map(instruction =>
                this.indentInstruction(
                    instruction
                )
            )
            .join("");

        return owners === null
            ? body
            : this.indentInstruction(
                `${this.ownership.declare(owners)}try {\n${body}} catch ($clrs$error) {\n\tthrow ${owners}.abandon($clrs$error);\n} finally {\n\t${owners}.close();\n}\n`
            );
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
            this.emitHeader(
                statement.condition
            );
        const body =
            this.buildBlock(
                statement.body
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
            this.ownership.settle(
                this.ownership.assign(
                    statement.initializer?.left,
                    this.expressionVisitor.emitLoopStart(
                        statement.initializer?.right
                    )
                )
            );
        // Un ciclo puede recorrer un bloque con un puntero: `para p = datos hasta datos + 4`.
        const onPointer = this.expressionVisitor.mayBePointer(statement.initializer?.right);
        const end =
            this.expressionVisitor.visit(
                statement.condition?.right
            );
        const comparison = this.ownership.settle(onPointer
            ? `${this.expressionVisitor.helper("compare")}(${variable}, "${conditionOperator}", ${end})`
            : `${variable} ${conditionOperator} ${end}`);
        const incrementValue =
            this.forStepValue(statement);
        const advance = this.ownership.settle(onPointer
            ? `${this.expressionVisitor.helper("advance")}(${variable}, ${incrementOperator}${incrementValue})`
            : `${variable} ${incrementOperator} ${incrementValue}`);
        const body =
            this.buildBlock(
                statement.body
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
                        comparison,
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
                advance,
                statement.increment?.location ??
                    statement.location,
                { debug: false }
            );

        // Cada vuelta es una sola parada, en la condición: ahí la variable ya
        // tiene su valor, y un punto de interrupción puede preguntar por él.
        return (
            this.markStatement(
                statement.initializer?.location ??
                    statement.location,
                { debug: false }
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
            this.expressionVisitor.emitStored(
                statement.expression,
                { isReturned: true }
            );

        return (
            this.markStatement(
                statement.location
            ) +
            this.emitReturn(expression)
        );
    }

    /** Al volver, la ubicación es otra vez la de quien llamó. */
    emitReturn(value) {
        return `return ${this.returnsAtEnd ? value : this.emitRestore(value)};\n`;
    }

    emitRestore(value) {
        return `returnTo_${this.generationContext.programKey}(${CALLER_LOCATION}, ${value})`;
    }

    markStatement(location, options = {}) {
        return (
            this.runtimeLocations.mark(location, options) +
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
