import { CostExpressionKind, createCostExpression, isCostExpression } from "./CostExpression.js";
import { memoizeByIdentity } from "./IdentityMemo.js";
import { getRecurrenceCallMetadata, withRecurrenceCallMetadata } from "./RecurrenceCallMetadata.js";

/** Expresiones que forman otra directamente, en su orden. */
export const costParts = memoizeByIdentity(expression => Object.freeze(
    Object.values(expression)
        .flatMap(value => Array.isArray(value) ? value : [value])
        .filter(isCostExpression)
));

/** Si la expresión, o algo dentro de ella, cumple `test`. */
export function someCostPart(expression, test) {
    return test(expression) || costParts(expression).some(part => someCostPart(part, test));
}

/**
 * La expresión con `change` aplicado a cada una de sus partes directas. Si
 * ninguna cambia, la misma.
 *
 * @param {object} expression
 * @param {(part: object) => object} change
 * @returns {object}
 */
export function mapCostParts(expression, change) {
    const properties = {};
    let changed = false;

    for (const [name, value] of Object.entries(expression)) {
        if (name === "kind") {
            continue;
        }

        const next = Array.isArray(value)
            ? value.map(part => change(part))
            : isCostExpression(value) ? change(value) : value;

        changed ||= Array.isArray(value)
            ? next.some((part, index) => part !== value[index])
            : next !== value;
        properties[name] = next;
    }

    if (!changed) {
        return expression;
    }

    const mapped = createCostExpression(expression.kind, properties);

    return expression.kind === CostExpressionKind.CALL
        ? withRecurrenceCallMetadata(mapped, getRecurrenceCallMetadata(expression))
        : mapped;
}

/** Nombres de todas las llamadas de una expresión. No se debe modificar. */
export const calledNames = memoizeByIdentity(expression => {
    const names = new Set(expression.kind === CostExpressionKind.CALL ? [expression.name] : []);

    for (const part of costParts(expression)) {
        for (const name of calledNames(part)) {
            names.add(name);
        }
    }

    return names;
});

/** La expresión llama en algún punto a la función de costo `name`. */
export function mentionsCall(expression, name) {
    return expression != null && calledNames(expression).has(name);
}
