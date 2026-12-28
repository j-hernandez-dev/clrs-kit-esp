import { getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { mapCostParts } from "../algebra/CostExpressionParts.js";
import { memoizeByIdentity } from "../algebra/IdentityMemo.js";
import { explainValues } from "../memory/MemoryExplanations.js";
import { createAsymptoticAnalysis } from "./AsymptoticAnalysis.js";
import { asymptoticOrderVariables, createUnknownOrder } from "./AsymptoticOrder.js";
import { freeSymbols } from "./SummationClosedForm.js";
import { analyzeAsymptoticConditions } from "./ConditionAnalysis.js";

/** Clasificación del costo de un nodo del árbol. */

export function createAnalysis(
    classifier,
    expression,
    context,
    location,
    order = null
) {
    const resolvedOrder =
        order ??
        classifier.classify(
            expression,
            context
        );
    const safeOrder =
        unresolvedLocalSymbols(
            unresolvedOrderSymbols(
                resolvedOrder,
                context?.allowedSymbols
            ),
            expression,
            context
        );
    const conditions =
        analyzeAsymptoticConditions(
            expression,
            {
                ...context,
                classifyAtScale: item =>
                    classifier.classify(item, context)
            }
        );

    return createAsymptoticAnalysis(
        safeOrder,
        location,
        {
            conditions:
                conditions.conditions
        }
    );
}

/**
 * Un costo que depende de una variable local sin valor conocido (`leer k`,
 * `k = A[0]`) no se expresa con las entradas de la función, aunque la
 * variable tenga un nombre de medida (n, m, k…). El orden no vale: ni
 * siquiera si esa variable queda dominada (n + log k no es O(n) si k puede
 * ser cualquier valor).
 */
function unresolvedLocalSymbols(order, expression, context) {
    if (
        order?.known !== true ||
        !(context?.allowedSymbols instanceof Set) ||
        !(context?.localSymbols instanceof Set) ||
        context.localSymbols.size === 0
    ) {
        return order;
    }

    // Los argumentos de llamadas a funciones del usuario los resuelve la
    // resolución de llamadas (con las alternativas de cada camino); si no
    // pudo, el orden nombra la variable o es desconocido.
    // Una variable del orden cuenta sólo si la expresión la usa: la `n` de
    // O(n) puede ser el alias de Longitud(A), no la local `n = Longitud(A)`.
    const free = freeSymbols(expression);
    const mentioned = new Set(
        asymptoticOrderVariables(order).filter(name => free.has(name))
    );
    const locals = [
        ...new Set([
            ...freeSymbols(withoutUserCalls(expression)),
            ...mentioned
        ])
    ].filter(name =>
        context.localSymbols.has(name) &&
        (
            mentioned.has(name) ||
            (context.resolveSymbol?.(name) ?? null) == null
        )
    );

    return locals.length === 0
        ? order
        : createUnknownOrder(
            "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
            `El costo depende de ${locals.join(", ")}: una variable local cuyo valor no se relaciona con las entradas de la función.`
        );
}

/**
 * La expresión sin las llamadas a funciones del usuario (TF(…)): sus
 * argumentos no son parte de la aritmética del costo.
 */
const withoutUserCalls = memoizeByIdentity(expression =>
    expression.kind === CostExpressionKind.CALL &&
    getStandardLibraryDefinition(expression.name) == null
        ? Cost.constant(1)
        : mapCostParts(expression, withoutUserCalls)
);

export function isRecursiveNode(node) {
    return Boolean(
        node?.functionCostSummary
            ?.directRecursion?.worst ||
        node?.functionCallComponent
            ?.mutual
    );
}

function unresolvedOrderSymbols(
    order,
    allowedSymbols
) {
    if (
        !order?.known ||
        !(allowedSymbols instanceof Set)
    ) {
        return order;
    }

    const symbols = new Set(asymptoticOrderVariables(order));

    for (const term of order.terms ?? []) {
        for (const factor of term.specialFactors ?? []) {

            const exponentSymbol =
                symbolFromExpressionKey(
                    factor.exponentKey
                );

            if (exponentSymbol != null) {
                symbols.add(exponentSymbol);
            }
        }
    }

    const unresolved = [...symbols]
        .filter(name =>
            !segmentSymbols(name).every(symbol =>
                allowedSymbols.has(symbol)
            )
        )
        .sort();

    if (unresolved.length === 0) {
        return order;
    }

    const { code, message } = explainValues(unresolved) ?? {
        code: "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
        message: `El orden conserva símbolos locales sin una relación demostrada con las entradas: ${unresolved.join(", ")}.`
    };

    return createUnknownOrder(code, message);
}

/**
 * Símbolos de una medida: el propio nombre o, en una medida de segmento
 * (`r - p`), los dos extremos.
 */
function segmentSymbols(name) {
    const parts = name.split(" - ");

    return parts.length === 2 ? parts : [name];
}

function symbolFromExpressionKey(key) {
    if (typeof key !== "string") {
        return null;
    }

    try {
        const expression = JSON.parse(key);

        return expression?.kind === "symbol"
            ? expression.name ?? null
            : null;
    } catch {
        return null;
    }
}

export function isTightOrder(analysis) {
    return analysis?.order?.known === true &&
        analysis.boundKind === "tight";
}
