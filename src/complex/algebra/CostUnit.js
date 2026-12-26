import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";
import { CostExpressionKind } from "./CostExpression.js";
import { INTERNAL_NAME_MARK } from "./InternalNameMark.js";

/**
 * Costo de una operación elemental: la constante `c` de los informes. Su
 * nombre interno no es el de ninguna variable del programa, así que un ciclo
 * hasta un parámetro llamado `c` no se confunde con un trabajo constante.
 */
export const COST_UNIT_NAME = `${INTERNAL_NAME_MARK}c`;

export const COST_UNIT = Cost.symbol(COST_UNIT_NAME);

export function isCostUnit(expression) {
    return expression?.kind === CostExpressionKind.SYMBOL &&
        expression.name === COST_UNIT_NAME;
}
