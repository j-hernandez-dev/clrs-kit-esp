import { CostExpressionKind } from "../algebra/CostExpression.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { AsymptoticSizeNormalizer } from "./AsymptoticSizeNormalizer.js";
import { RecurrenceBestStrategy } from "../recurrence/RecurrenceScenarioAnalysis.js";
import { createFunctionCostSummary } from "../function-summary/index.js";
import { attachFunctionSummary } from "./CostAnalysisMetadata.js";

function functionParametersFromNode(node) {
    const expression =
        node?.costExpression;

    if (
        expression?.left?.kind !==
        CostExpressionKind.CALL
    ) {
        return [];
    }

    return expression.left.args
        .filter(argument =>
            argument.kind ===
            CostExpressionKind.SYMBOL
        )
        .map(argument =>
            argument.name
        );
}

function containsSymbol(
    expression,
    name
) {
    if (
        expression.kind ===
            CostExpressionKind.SYMBOL &&
        expression.name === name
    ) {
        return true;
    }

    for (
        const value
        of Object.values(expression)
    ) {
        if (
            Array.isArray(value) &&
            value.some(item =>
                item != null &&
                typeof item === "object" &&
                typeof item.kind ===
                    "string" &&
                containsSymbol(
                    item,
                    name
                )
            )
        ) {
            return true;
        }

        if (
            value != null &&
            typeof value === "object" &&
            typeof value.kind ===
                "string" &&
            containsSymbol(
                value,
                name
            )
        ) {
            return true;
        }
    }

    return false;
}

function visitCostNodes(node, visitor) {
    visitor(node);

    for (
        const instruction
        of node.instructions ?? []
    ) {
        visitCostNodes(
            instruction,
            visitor
        );
    }
}

/**
 * Funciones que participan en un ciclo de llamadas (recursión directa o
 * mutua), según las llamadas de su costo de peor caso.
 */
function findRecursiveFunctions(roots) {
    const calls = new Map();

    for (const root of roots) {
        const name = functionNameFromNode(root);

        if (name != null) {
            const worst = root.scenarioCost?.worst;

            // El costo es una ecuación T(...) = cuerpo: sólo cuenta el cuerpo.
            calls.set(
                name,
                collectUserCalls(worst?.right ?? worst)
            );
        }
    }

    const recursive = new Set();

    for (const name of calls.keys()) {
        const pending = [...(calls.get(name) ?? [])];
        const seen = new Set();

        while (pending.length > 0) {
            const next = pending.pop();

            if (next === name) {
                recursive.add(name);
                break;
            }

            if (seen.has(next) || !calls.has(next)) {
                continue;
            }

            seen.add(next);
            pending.push(...calls.get(next));
        }
    }

    return recursive;
}

function collectUserCalls(expression, names = new Set()) {
    if (expression == null || typeof expression !== "object") {
        return names;
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        typeof expression.name === "string" &&
        expression.name.startsWith("T")
    ) {
        names.add(expression.name.slice(1));
    }

    for (const [key, value] of Object.entries(expression)) {
        if (key === "kind") {
            continue;
        }

        if (Array.isArray(value)) {
            value.forEach(item => collectUserCalls(item, names));
        } else if (value != null && typeof value === "object") {
            collectUserCalls(value, names);
        }
    }

    return names;
}

export function collectFunctions(
    roots,
    recurrenceInput,
    controlFlowAnalysis = null
) {
    const functions =
        new Map();
    const recursiveNames =
        findRecursiveFunctions(roots);

    for (const root of roots) {
        const name =
            functionNameFromNode(root);

        if (name == null) {
            continue;
        }

        const recurrenceDefinition =
            recurrenceInput
                ?.getFunction(name) ??
            null;
        const parameters =
            recurrenceDefinition
                ?.parameters ??
            functionParametersFromNode(
                root
            );
        // Una recursión con una salida temprana que un testigo toma para
        // cualquier tamaño tiene un mejor caso no recursivo.
        const selfRecursive =
            recurrenceDefinition?.calls?.some(call => call.recursive) === true;
        const earlyExitBest =
            selfRecursive &&
            recurrenceDefinition?.soundness?.terminationProven === true
                ? root.boundedEarlyExit ?? null
                : null;
        const summary =
            createFunctionCostSummary({
                name,
                parameters,
                best:
                    earlyExitBest != null
                        ? earlyExitBest
                        : recurrenceDefinition
                            ?.soundness
                            ?.best?.strategy ===
                        RecurrenceBestStrategy
                            .SAME_RECURRENCE
                            ? root.scenarioCost
                                .worst
                            : !recursiveNames.has(name) &&
                                !selfRecursive &&
                                root.boundedBest != null
                                ? root.boundedBest
                                : root.scenarioCost
                                    .best,
                worst:
                    root.scenarioCost.worst,
                lower:
                    root.boundedLower ?? null,
                measure:
                    recurrenceDefinition
                        ?.measure ??
                    null,
                location:
                    root.location
            });

        attachFunctionSummary(
            root,
            summary
        );
        functions.set(
            name,
            {
                node: root,
                summary,
                bounds:
                    collectSymbolBounds([
                        root
                    ]),
                recurrenceDefinition,
                recurrenceScenario:
                    recurrenceDefinition
                        ?.soundness ??
                    null,
                earlyExitBest:
                    earlyExitBest != null,
                relationalContext:
                    controlFlowAnalysis
                        ?.getContextBefore(
                            recurrenceDefinition
                                ?.flow?.node
                        ) ?? null,
                sizeNormalizer: null
            }
        );
    }

    for (const definition of functions.values()) {
        const reservedNames = [
            ...definition.summary
                .parameters,
            ...(
                definition
                    .recurrenceDefinition
                    ?.measure == null
                    ? []
                    : ["n"]
            )
        ];

        definition.sizeNormalizer =
            createSizeNormalizer(
                [definition.node],
                reservedNames
            );
    }

    return functions;
}

export function collectSymbolBounds(roots) {
    const bounds =
        new Map();
    const conflicts =
        new Set();

    for (const root of roots) {
        visitCostNodes(
            root,
            node => {
                const analysis =
                    node.iterationAnalysis;
                const variable =
                    analysis?.variable;
                const valueBound =
                    analysis?.trajectory
                        ?.magnitudeBound ??
                    null;

                if (
                    variable == null ||
                    valueBound == null ||
                    containsSymbol(
                        valueBound,
                        variable
                    ) ||
                    conflicts.has(variable)
                ) {
                    return;
                }

                const previous =
                    bounds.get(variable);

                if (
                    previous != null &&
                    canonicalCostExpressionKey(
                        previous
                    ) !==
                        canonicalCostExpressionKey(
                        valueBound
                    )
                ) {
                    bounds.delete(variable);
                    conflicts.add(variable);
                    return;
                }

                bounds.set(
                    variable,
                    valueBound
                );
            }
        );
    }

    return bounds;
}

export function createSizeNormalizer(
    roots,
    reservedNames = []
) {
    return new AsymptoticSizeNormalizer(
        roots
            .map(root =>
                root.costExpression
            )
            .filter(Boolean),
        {
            reservedNames
        }
    );
}

export function functionNameFromNode(node) {
    const expression =
        node?.costExpression;

    if (
        node?.type !==
            "FunctionDeclaration" ||
        (
            expression?.kind !==
                CostExpressionKind.EQUATION &&
            expression?.kind !==
                CostExpressionKind.RECURRENCE
        ) ||
        expression.left?.kind !==
            CostExpressionKind.CALL
    ) {
        return null;
    }

    return expression.left.name;
}

export function allowedFunctionSymbols(definition) {
    return new Set([
        ...(
            definition?.summary
                ?.parameters ?? []
        ),
        "n",
        "m",
        "k",
        "l",
        "s",
        "t",
        ...(
            definition?.sizeNormalizer
                ?.entries()
                .map(entry =>
                    entry.alias
                ) ?? []
        )
    ]);
}

/**
 * Medidas que crecen por sí solas: los parámetros de la función. Los alias
 * genéricos (n, m, …) de allowedFunctionSymbols también pueden nombrar
 * variables locales, que no crecen con la entrada.
 */
export function scaleFunctionSymbols(definition) {
    return new Set(definition?.summary?.parameters ?? []);
}

/**
 * Variables locales de la función (asignadas o leídas, sin los parámetros).
 */
export function localFunctionSymbols(definition) {
    return new Set(definition?.node?.localNames ?? []);
}

export function definitionMeasure(definition) {
    return (
        definition
            ?.recurrenceDefinition
            ?.measure ??
        definition?.mutualMeasure ??
        null
    );
}
