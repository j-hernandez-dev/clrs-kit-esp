import { CostExpressionKind } from "./CostExpression.js";
import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";
import { InternalCall } from "./InternalCall.js";

/**
 * Valor que el análisis no conoce, pero acota: `salida(id, desde, hasta)`. Las
 * cotas valen para cualquier ejecución que termine normalmente, y dos apariciones
 * con el mismo `id` son el mismo valor. El clasificador asintótico las usa para
 * eliminarlo (ver `ExitValueElimination.js`).
 */
export function exitValueExpression(id, low, high) {
    return Cost.call(InternalCall.EXIT_VALUE, [Cost.symbol(id), low, high]);
}

export function isExitValue(expression) {
    return expression?.kind === CostExpressionKind.CALL &&
        expression.name === InternalCall.EXIT_VALUE &&
        expression.args.length === 3 &&
        expression.args[0].kind === CostExpressionKind.SYMBOL;
}

/** Identifica el valor con el que `variable` sale del ciclo de esa posición. */
export function loopExitId(variable, location) {
    return variable + position(location);
}

/** Identifica el valor que devuelve la llamada a `name` de esa posición. */
export function returnedValueId(name, location) {
    return `${name}()${position(location)}`;
}

const EXIT_ID = /^(.+?)(\(\))?@(\d+):(\d+)$/u;

/**
 * De dónde sale un valor acotado, o `null` si el identificador no viene del
 * programa.
 */
export function describeExitId(id) {
    const match = EXIT_ID.exec(id);

    return match == null
        ? null
        : { name: match[1], returned: match[2] != null, line: Number(match[3]), column: Number(match[4]) };
}

function position(location) {
    return `@${location?.startLine ?? 0}:${location?.startColumn ?? 0}`;
}
