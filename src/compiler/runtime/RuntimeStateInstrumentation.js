import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    normalizeJavaScriptIdentifierResolver
} from "../JavaScriptIdentifierResolver.js";
import {
    assignedIdentifier,
    declaresJavaScriptBinding
} from "../JavaScriptBindingDeclarations.js";
import { DEFAULT_GENERATION_CONTEXT } from "../GenerationContext.js";
import { RuntimeSourceTable } from "./RuntimeSourceTable.js";

/**
 * Instrumenta el estado visible para el depurador. Con ámbito de bloque,
 * cada bloque que declara variables registra al entrar una lectura creada
 * dentro del propio bloque y la retira al salir; el marco de una función
 * sólo lee sus parámetros.
 */
export class RuntimeStateInstrumentation {

    constructor(options = {}) {
        const programKey =
            options.programKey ??
            DEFAULT_GENERATION_CONTEXT.programKey;

        this.registerGlobalsName =
            options.registerGlobalsName ??
            `registerRuntimeGlobals_${programKey}`;
        this.enterFrameName =
            options.enterFrameName ??
            `enterRuntimeFrame_${programKey}`;
        this.leaveFrameName =
            options.leaveFrameName ??
            `leaveRuntimeFrame_${programKey}`;
        this.enterBlockName =
            options.enterBlockName ??
            `enterRuntimeBlock_${programKey}`;
        this.leaveBlockName =
            options.leaveBlockName ??
            `leaveRuntimeBlock_${programKey}`;
        this.blockProviderName =
            options.blockProviderName ??
            `setRuntimeBlockProvider_${programKey}`;
        this.unboundName =
            options.unboundName ??
            `runtimeUnboundBinding_${programKey}`;
        this.identifierResolver =
            normalizeJavaScriptIdentifierResolver(
                options.identifierResolver
            );
        this.sources = new RuntimeSourceTable(options.sources);
    }

    /** Tabla de archivos: el marco de una función incluida indica el suyo. */
    setSources(sources) {
        const previous = this.sources;

        this.sources = new RuntimeSourceTable(sources);

        return () => {
            this.sources = previous;
        };
    }

    /** Variables declaradas directamente en el nivel superior del programa. */
    registerGlobals(statements) {
        const bindings =
            this.declaredIn(statements);

        if (bindings.length === 0) {
            return "";
        }

        return (
            `${this.registerGlobalsName}(` +
            `${this.bindingsProvider(bindings)}` +
            ");\n"
        );
    }

    enterFrame(declaration) {
        const parameterBindings =
            (declaration.parameters ?? [])
                .map(parameter =>
                    bindingEntry(
                        parameter.identifier
                    )
                );

        return (
            `${this.enterFrameName}(` +
            `${JSON.stringify(
                declaration.identifier.name
            )}, ` +
            `${JSON.stringify(
                this.frameLocation(
                    declaration.location
                )
            )}, ` +
            `${JSON.stringify(
                parameterBindings.map(
                    binding => binding.name
                )
            )}, ` +
            `${this.bindingsProvider(parameterBindings)}` +
            ");\n"
        );
    }

    frameLocation(location) {
        const normalized = normalizeLocation(location);
        const sourceIndex = this.sources.indexOf(location);

        return normalized == null || sourceIndex == null
            ? normalized
            : { ...normalized, sourceIndex };
    }

    leaveFrame() {
        return `${this.leaveFrameName}();\n`;
    }

    /**
     * Registra las variables que el bloque declara. Devuelve una cadena vacía
     * si el bloque no declara ninguna.
     */
    enterBlock(statements) {
        const bindings =
            this.declaredIn(statements);

        if (bindings.length === 0) {
            return "";
        }

        return (
            `${this.enterBlockName}(` +
            `${JSON.stringify(
                bindings.map(binding => binding.name)
            )}, ` +
            `${this.bindingsProvider(bindings)}` +
            ");\n"
        );
    }

    leaveBlock() {
        return `${this.leaveBlockName}();\n`;
    }

    /** El ciclo registra su variable antes de la primera vuelta... */
    enterLoop(identifier) {
        return (
            `${this.enterBlockName}(` +
            `${JSON.stringify([identifier.name])}, ` +
            "null);\n"
        );
    }

    /** ...y la lee desde la condición, donde el binding de la vuelta es visible. */
    loopProvider(identifier) {
        return (
            `${this.blockProviderName}(` +
            `${this.bindingsProvider([bindingEntry(identifier)])}` +
            ")"
        );
    }

    declaredIn(statements) {
        const bindings = new Map();
        const semanticModel =
            this.identifierResolver.semanticModel;

        for (const statement of statements ?? []) {
            if (
                statement?.type !== NodeTypes.ASSIGNMENT &&
                statement?.type !== NodeTypes.ARRAY_DECLARATION &&
                statement?.type !== NodeTypes.DECLARATION_ITEM
            ) {
                continue;
            }

            const identifier =
                statement.type === NodeTypes.ASSIGNMENT
                    ? assignedIdentifier(statement.left)
                    : statement.identifier;

            if (
                typeof identifier?.name !== "string" ||
                identifier.name.length === 0 ||
                declaresJavaScriptBinding(semanticModel, identifier) === false
            ) {
                continue;
            }

            if (!bindings.has(identifier.name)) {
                bindings.set(
                    identifier.name,
                    bindingEntry(identifier)
                );
            }
        }

        return [...bindings.values()];
    }

    bindingsProvider(bindings) {
        const entries = bindings.map(
            binding => {
                const emittedName =
                    this.identifierResolver.resolve(
                        binding.identifier
                    );

                // Antes de su declaración, un `let` lanza un error al
                // leerse: la variable aún no es visible y se omite.
                return (
                    `${JSON.stringify(binding.name)}: ` +
                    `(() => { try { return ${emittedName}; } ` +
                    `catch { return ${this.unboundName}; } })()`
                );
            }
        );

        return `() => ({${entries.join(", ")}})`;
    }

    setIdentifierResolver(resolver) {
        const previous =
            this.identifierResolver;

        this.identifierResolver =
            normalizeJavaScriptIdentifierResolver(
                resolver
            );

        return previous;
    }
}

function bindingEntry(identifier) {
    return {
        name: identifier.name,
        identifier
    };
}

function normalizeLocation(location) {
    const startLine =
        positiveInteger(
            location?.startLine
        );

    if (startLine == null) {
        return null;
    }

    return {
        startLine,
        startColumn:
            positiveInteger(
                location?.startColumn
            ) ?? 1,
        endLine:
            positiveInteger(
                location?.endLine
            ) ?? startLine,
        endColumn:
            positiveInteger(
                location?.endColumn
            ) ?? 1
    };
}

function positiveInteger(value) {
    return Number.isInteger(value) && value > 0
        ? value
        : null;
}
