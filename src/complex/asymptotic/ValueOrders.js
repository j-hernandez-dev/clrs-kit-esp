import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { isMainMeasure } from "../algebra/MeasureName.js";
import {
    constantOrder,
    EventualSign,
    formatOrder,
    isNonNegativeOrder,
    sumOrders,
    unboundedBelow,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import { uniformlyGrowing } from "./GrowthTerm.js";

/**
 * Órdenes de valores con signo o redondeados, y el paso de un orden a una
 * expresión.
 */

/**
 * `-x` con el signo repartido en sus partes, o `null` si no se puede repartir.
 */
export function oppositeExpression(expression) {
    const negated = item => simplifyCostExpression(
        Cost.product([Cost.constant(-1), item])
    );

    switch (expression.kind) {
        case CostExpressionKind.GROUP:
            return oppositeExpression(expression.expression);
        case CostExpressionKind.CONSTANT:
        case CostExpressionKind.SUM:
        case CostExpressionKind.DIFFERENCE:
        case CostExpressionKind.PRODUCT:
            return negated(expression);
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(negated(expression.numerator), expression.denominator);
        case CostExpressionKind.MAXIMUM:
            return Cost.minimum(expression.expressions.map(negated));
        case CostExpressionKind.MINIMUM:
            return Cost.maximum(expression.expressions.map(negated));
        case CostExpressionKind.CALL: {
            const effect = getStandardLibraryDefinition(expression.name)?.symbolicEffect;

            // Redondear cambia el valor en menos de una unidad.
            return effect?.kind === StandardLibrarySymbolicEffect.ROUNDING
                ? Cost.call(expression.name, expression.args.map(negated))
                : effect?.kind === StandardLibrarySymbolicEffect.EXTREMUM
                    ? Cost[effect.operation === "maximum" ? "minimum" : "maximum"](expression.args.map(negated))
                    : null;
        }
        default:
            return null;
    }
}

export function signedConstant(value) {
    return withOrderMetadata(constantOrder(), {
        eventualSign: value > 0
            ? EventualSign.POSITIVE
            : value < 0
                ? EventualSign.NEGATIVE
                : EventualSign.ZERO
    });
}

/**
 * Redondear cambia el valor en menos de una unidad: si el argumento crece sin
 * cota, Piso(x) = Θ(x). Si no crece (Piso(1/n), Piso(n/(n + 1))) el redondeo
 * puede valer 0 y sólo queda la cota superior O(x + 1).
 */
export function roundedOrder(order) {
    if (
        !order.known ||
        (
            isNonNegativeOrder(order) &&
            order.terms.some(uniformlyGrowing)
        )
    ) {
        return order;
    }

    return withOrderMetadata(
        sumOrders([order, constantOrder()]),
        {
            boundKind: "upper",
            eventualSign: isNonNegativeOrder(order)
                ? EventualSign.NON_NEGATIVE
                : order.eventualSign
        }
    );
}

/** `|x|` conserva la magnitud y nunca es negativo. */
export function absoluteOrder(order) {
    if (!order.known || isNonNegativeOrder(order)) {
        return order;
    }

    return order.onlyAbove
        ? unboundedBelow()
        : withOrderMetadata(order, { eventualSign: EventualSign.NON_NEGATIVE });
}

/**
 * Orden elegido primero cuando el mínimo es incomparable: el que usa `n`,
 * después el de texto menor. Sólo fija una elección estable.
 */
export function compareCandidates(left, right) {
    const usesN = order => order.terms.some(term =>
        [term.polynomial ?? {}, term.logarithmic ?? {}].some(powers =>
            Object.keys(powers).some(isMainMeasure)
        )
    );
    const byN = Number(usesN(right)) - Number(usesN(left));

    return byN !== 0
        ? byN
        : formatOrder(left).localeCompare(formatOrder(right));
}

/**
 * El orden como expresión (n^2 log n + m), o null si tiene factores
 * especiales.
 */
export function orderExpression(order) {
    if (order.terms.some(term => (term.specialFactors?.length ?? 0) > 0)) {
        return null;
    }

    const terms = order.terms.map(term => {
        const factors = [
            ...Object.entries(term.polynomial ?? {}).map(([name, power]) =>
                power === 1
                    ? Cost.symbol(name)
                    : Cost.power(Cost.symbol(name), Cost.constant(power))
            ),
            ...Object.entries(term.logarithmic ?? {}).map(([name, power]) => {
                const log = Cost.logarithm(Cost.symbol(name), Cost.constant(2));

                return power === 1
                    ? log
                    : Cost.power(log, Cost.constant(power));
            })
        ];

        return factors.length === 0
            ? Cost.constant(1)
            : factors.length === 1
                ? factors[0]
                : Cost.product(factors);
    });

    return terms.length === 1 ? terms[0] : Cost.sum(terms);
}

export function isLinearOrder(order) {
    if (
        !order.known ||
        order.terms.length !== 1
    ) {
        return false;
    }

    const [term] =
        order.terms;
    const polynomial =
        Object.entries(
            term.polynomial
        );

    return (
        polynomial.length === 1 &&
        polynomial[0][1] === 1 &&
        Object.keys(
            term.logarithmic
        ).length === 0 &&
        term.specialFactors.length === 0
    );
}
