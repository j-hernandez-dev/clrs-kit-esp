import { CostExpressionKind, createCostExpression } from "./CostExpression.js";

const metadataByCall = new WeakMap();

/**
 * La misma llamada, con lo que se sabe de su sitio en el programa.
 *
 * Es otra expresión: dos llamadas iguales en sitios distintos se distinguen por
 * esta información.
 *
 * @param {object} call
 * @param {object|null} metadata `null` si no se sabe nada.
 * @returns {object}
 */
export function withRecurrenceCallMetadata(call, metadata) {
    if (call?.kind !== CostExpressionKind.CALL) {
        throw new TypeError(
            "Recurrence metadata can only be attached to cost calls."
        );
    }

    if (metadata == null) {
        return call;
    }

    const { name, args } = call;
    const located = createCostExpression(CostExpressionKind.CALL, { name, args }, metadata);

    metadataByCall.set(located, metadata);

    return located;
}

export function getRecurrenceCallMetadata(expression) {
    return metadataByCall.get(expression) ?? null;
}
