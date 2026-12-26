import { CostExpressionKind } from "./CostExpression.js";
import { costParts } from "./CostExpressionParts.js";
import { memoizeByIdentity } from "./IdentityMemo.js";

/**
 * Símbolos libres de una expresión. El índice de una sumatoria sólo liga su
 * sumando, no sus límites. No se debe modificar.
 *
 * @type {(expression: object) => ReadonlySet<string>}
 */
export const expressionSymbols = memoizeByIdentity(expression => {
    if (expression.kind === CostExpressionKind.SYMBOL) {
        return new Set([expression.name]);
    }

    if (expression.kind === CostExpressionKind.SUMMATION) {
        const { index, lower, upper, term } = expression;

        return new Set([
            ...expressionSymbols(lower),
            ...expressionSymbols(upper),
            ...[...expressionSymbols(term)].filter(name => name !== index)
        ]);
    }

    return new Set(costParts(expression).flatMap(part => [...expressionSymbols(part)]));
});

/** Un nombre para el índice que no aparece en esas expresiones, ni como índice. */
export function freshIndex(index, ...expressions) {
    const reserved = new Set();
    const reserve = expression => {
        if (expression.kind === CostExpressionKind.SYMBOL) {
            reserved.add(expression.name);
        }

        if (expression.kind === CostExpressionKind.SUMMATION) {
            reserved.add(expression.index);
        }

        costParts(expression).forEach(reserve);
    };

    expressions.forEach(reserve);

    let fresh = `${index}'`;

    while (reserved.has(fresh)) {
        fresh += "'";
    }

    return fresh;
}
