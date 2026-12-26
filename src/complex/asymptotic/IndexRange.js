import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { isNonNegativeOrder, asymptoticOrderVariables } from "./AsymptoticOrder.js";

/**
 * Intervalo que recorre el índice de una sumatoria con algún término. Si el
 * extremo es `max(0, X) - 1` y se suma desde 0, hay términos sólo cuando
 * `X ≥ 1`: ahí `max(0, X)` es `X`.
 */
export function indexRange({ lower, upper }) {
    const from = simplifyCostExpression(lower);
    const to = simplifyCostExpression(upper);
    const extremum = findFlooredValue(to);

    if (extremum == null || from.kind !== CostExpressionKind.CONSTANT) {
        return Object.freeze({ lower: from, upper: to });
    }

    const without = replaceNode(to, extremum.node, Cost.constant(0));

    return Object.freeze({
        lower: from,
        upper: without.kind === CostExpressionKind.CONSTANT && without.value < from.value
            ? replaceNode(to, extremum.node, extremum.value)
            : to
    });
}

/**
 * Un argumento es una medida si no es negativo para entradas grandes. Dentro de
 * una sumatoria basta comprobar los extremos del índice cuando el argumento es
 * lineal en él: `Piso(n / 2) - 1 - k` lo es para `k` de 0 a `Piso(n / 2) - 1`.
 *
 * @param {object} expression
 * @param {object} context Contexto de clasificación, con `indexRanges`.
 * @param {(expression: object, context: object) => object} classify
 */
export function isMeasureInContext(expression, context, classify) {
    const order = classify(expression, context);

    // Un segmento `r - p` mide lo que recorre un ciclo de `p` a `r`, que es 0 si
    // `p` lo pasa; como valor suelto puede ser negativo.
    if (!order.known || (
        isNonNegativeOrder(order) &&
        !asymptoticOrderVariables(order).some(name => name.includes(" - "))
    )) {
        return true;
    }

    const mentioned = expressionSymbols(expression);
    const index = [...(context?.indexRanges?.keys() ?? [])]
        .findLast(name => mentioned.has(name));

    if (index == null) {
        return false;
    }

    const at = value => simplifyCostExpression(
        substituteCostExpression(expression, new Map([[index, value]]))
    );
    const [first, second, third] = [0, 1, 2].map(value => at(Cost.constant(value)));
    const curvature = simplifyCostExpression(Cost.sum([
        first, Cost.product([Cost.constant(-2), second]), third
    ]));

    if (curvature.kind !== CostExpressionKind.CONSTANT || curvature.value !== 0) {
        return false;
    }

    const { lower, upper } = context.indexRanges.get(index);

    return [lower, upper].every(end => isMeasureInContext(at(end), context, classify));
}

function findFlooredValue(node) {
    if (node == null || typeof node !== "object") {
        return null;
    }

    if (node.kind === CostExpressionKind.MAXIMUM && node.expressions.length === 2) {
        const zero = node.expressions.findIndex(item =>
            item.kind === CostExpressionKind.CONSTANT && item.value === 0
        );

        if (zero >= 0) {
            return { node, value: node.expressions[1 - zero] };
        }
    }

    for (const value of Object.values(node)) {
        const items = Array.isArray(value) ? value : [value];

        for (const item of items) {
            const found = findFlooredValue(item);

            if (found != null) {
                return found;
            }
        }
    }

    return null;
}

function replaceNode(expression, target, replacement) {
    const key = canonicalCostExpressionKey(target);
    const visit = node => {
        if (node == null || typeof node !== "object") {
            return node;
        }

        if (Array.isArray(node)) {
            return node.map(visit);
        }

        if (node.kind === target.kind && canonicalCostExpressionKey(node) === key) {
            return replacement;
        }

        return Object.fromEntries(Object.entries(node).map(([name, value]) => [name, visit(value)]));
    };

    return simplifyCostExpression(visit(expression));
}
