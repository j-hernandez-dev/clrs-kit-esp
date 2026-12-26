import { CostExpressionKind } from "./CostExpression.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";

/**
 * Sentido en que cambia un costo cuando crece una magnitud: 1 si nunca baja, -1
 * si nunca sube, 0 si no depende de ella y `null` si no se sabe.
 *
 * Con un sentido fijo, los valores extremos del costo están en los extremos de lo
 * que puede valer la magnitud: basta evaluarlo ahí.
 *
 * @param {object} node Expresión de costo.
 * @param {object} magnitude
 * @param {(node: object) => 1|0|null|undefined} magnitude.directionAt Sentido de
 *   un nodo concreto; `undefined` si hay que mirar dentro.
 * @param {(node: object) => boolean} magnitude.isNonNegative
 * @returns {1|0|-1|null}
 */
export function directionOf(node, magnitude) {
    const known = magnitude.directionAt(node);

    if (known !== undefined) {
        return known;
    }

    const directions = nodes => combine(nodes.map(item => directionOf(item, magnitude)));

    switch (node.kind) {
        case CostExpressionKind.CONSTANT:
        case CostExpressionKind.SYMBOL:
            return 0;
        case CostExpressionKind.GROUP:
            return directionOf(node.expression, magnitude);
        case CostExpressionKind.EQUATION:
            return directionOf(node.right, magnitude);
        case CostExpressionKind.SUM:
            return directions(node.terms);
        case CostExpressionKind.DIFFERENCE:
            return combine([
                directionOf(node.left, magnitude),
                opposite(directionOf(node.right, magnitude))
            ]);
        case CostExpressionKind.PRODUCT:
            return productDirection(node.factors, magnitude);
        case CostExpressionKind.QUOTIENT:
            return magnitude.isNonNegative(node.numerator) && magnitude.isNonNegative(node.denominator)
                ? combine([
                    directionOf(node.numerator, magnitude),
                    opposite(directionOf(node.denominator, magnitude))
                ])
                : null;
        case CostExpressionKind.MAXIMUM:
        case CostExpressionKind.MINIMUM:
            return directions(node.expressions);
        case CostExpressionKind.SUMMATION:
            // Más términos, o términos mayores, si ninguno es negativo.
            return magnitude.isNonNegative(node.term)
                ? combine([
                    opposite(directionOf(node.lower, magnitude)),
                    directionOf(node.upper, magnitude),
                    directionOf(node.term, magnitude)
                ])
                : null;
        case CostExpressionKind.POWER:
            return powerDirection(node, magnitude);
        case CostExpressionKind.LOGARITHM:
            return node.base == null || directionOf(node.base, magnitude) === 0
                ? directionOf(node.argument, magnitude)
                : null;
        case CostExpressionKind.CALL: {
            const kind = getStandardLibraryDefinition(node.name)?.symbolicEffect?.kind;

            return kind === StandardLibrarySymbolicEffect.ROUNDING ||
                kind === StandardLibrarySymbolicEffect.EXTREMUM
                ? directions(node.args)
                : null;
        }
        default:
            return null;
    }
}

/** `a·b` sigue el sentido de sus factores si los demás no son negativos. */
function productDirection(factors, magnitude) {
    const parts = factors.map(factor => ({
        factor,
        direction: directionOf(factor, magnitude)
    }));
    const moving = parts.filter(({ direction }) => direction !== 0);

    if (moving.some(({ direction }) => direction == null)) {
        return null;
    }

    const constants = parts.filter(({ factor }) => factor.kind === CostExpressionKind.CONSTANT);
    const scale = constants.reduce((total, { factor }) => total * factor.value, 1);
    const signed = parts.filter(part =>
        !constants.includes(part) &&
        (moving.length > 1 || part !== moving[0]) &&
        !magnitude.isNonNegative(part.factor)
    );

    if (signed.length > 0) {
        return moving.length === 0 ? 0 : null;
    }

    const direction = combine(moving.map(part => part.direction));

    return scale < 0 ? opposite(direction) : direction;
}

function powerDirection({ base, exponent }, magnitude) {
    if (exponent.kind === CostExpressionKind.CONSTANT) {
        const direction = magnitude.isNonNegative(base) ? directionOf(base, magnitude) : null;

        return exponent.value >= 0 ? direction : opposite(direction);
    }

    return base.kind === CostExpressionKind.CONSTANT && base.value >= 1
        ? directionOf(exponent, magnitude)
        : null;
}

function combine(directions) {
    if (directions.includes(null)) {
        return null;
    }

    const moving = directions.filter(direction => direction !== 0);

    return moving.every(direction => direction === moving[0])
        ? moving[0] ?? 0
        : null;
}

function opposite(direction) {
    return direction == null || direction === 0 ? direction : -direction;
}
