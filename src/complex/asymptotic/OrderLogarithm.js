import {
    constantOrder,
    createUnknownOrder,
    EventualSign,
    isNonNegativeOrder,
    logarithmicOrder,
    mergeOrderMetadata,
    minimumOrders,
    multiplyOrders,
    powerOrder,
    specialOrder,
    sumOrders,
    variableOrder,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import {
    isIteratedLogarithmFactor,
    iteratedLogarithmFactor,
    iteratedProfile,
    uniformlyGrowing
} from "./GrowthTerm.js";

/** Orden del logaritmo de otro orden. */

export function logarithmOfOrder(
    order
) {
    if (!order.known) {
        return order;
    }

    const logarithms = order.terms.map(
        logarithmOfTerm
    );

    const logarithm = withOrderMetadata(
        sumOrders(logarithms),
        mergeOrderMetadata([order, ...logarithms])
    );

    return isNonNegativeOrder(order) ? logarithm : boundedAbove(logarithm);
}

function logarithmOfTerm(term) {
    const profile = iteratedProfile(term);

    if (profile != null) {
        return logarithmOfProfile(profile);
    }

    const components = [];
    let dividedIterated = false;

    for (
        const factor
        of term.specialFactors
    ) {
        if (
            factor.type ===
                "quasi-polynomial"
        ) {
            const argumentOrder =
                factor.argumentOrder ??
                (
                    factor.variable == null
                        ? null
                        : variableOrder(
                            factor.variable
                        )
                );

            if (argumentOrder == null) {
                return createUnknownOrder(
                    "CLRS_ASYMPTOTIC_LOGARITHM_UNSUPPORTED",
                    "No se pudo determinar el argumento del termino cuasipolinomico."
                );
            }

            const logarithm =
                logarithmOfOrder(
                    argumentOrder
                );

            if (!logarithm.known) {
                return logarithm;
            }

            if (
                factor.logarithmicCoefficient !== 0
            ) {
                components.push(
                    powerOrder(
                        logarithm,
                        2
                    )
                );
            } else if (
                factor.polynomialExponent !== 0
            ) {
                components.push(logarithm);
            }
            continue;
        }

        if (isIteratedLogarithmFactor(factor)) {
            // log((log log n)^c) = c·log log log n: con c < 0 el logaritmo
            // sólo resta, como log(n/t).
            if (factor.count < 0) {
                dividedIterated = true;
                continue;
            }

            components.push(
                specialOrder(
                    iteratedLogarithmFactor(
                        factor.variable,
                        factor.iterations + 1
                    )
                )
            );
            continue;
        }

        if (factor.type === "minimum" && factor.count > 0 &&
            factor.alternatives.every(uniformlyGrowing)) {
            const parts = factor.alternatives.map(logarithmOfTerm);
            if (parts.every(part => part.known)) {
                components.push(minimumOrders(parts));
                continue;
            }
        }

        if (factor.logOrder != null) {
            components.push(
                factor.logOrder
            );
            continue;
        }

        if (
            factor.type ===
                "factorial" &&
            factor.variable != null
        ) {
            components.push(
                multiplyOrders([
                    variableOrder(
                        factor.variable
                    ),
                    logarithmicOrder(
                        factor.variable
                    )
                ])
            );
            continue;
        }

        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_LOGARITHM_UNSUPPORTED",
            "No se pudo determinar el logaritmo del término dominante."
        );
    }

    // log(n/t) = log n - log t: un exponente negativo sólo resta. Sin él
    // queda una cota superior (con t ≥ 1), no un orden ajustado.
    let divided = false;

    for (
        const [name, exponent]
        of Object.entries(
            term.polynomial
        )
    ) {
        if (exponent > 0) {
            components.push(
                logarithmicOrder(name)
            );
        } else if (exponent < 0) {
            divided = true;
        }
    }

    if (divided) {
        return withOrderMetadata(
            components.length === 0
                ? constantOrder()
                : sumOrders(components),
            { boundKind: "upper" }
        );
    }

    // log(log^a n · log^b m) = a·log log n + b·log log m: un término por
    // variable, no un único factor con una suma dentro.
    let dividedLogarithm = false;

    for (
        const [name, exponent]
        of Object.entries(
            term.logarithmic
        )
    ) {
        if (exponent > 0) {
            components.push(
                specialOrder(
                    iteratedLogarithmFactor(name, 2)
                )
            );
        } else if (exponent < 0) {
            dividedLogarithm = true;
        }
    }

    const logarithm = components.length === 0
        ? constantOrder()
        : sumOrders(components);

    return dividedLogarithm || dividedIterated
        ? boundedAbove(logarithm)
        : logarithm;
}

/**
 * log(n^a · log^b n · (log log n)^c · …) = a·log n + b·log log n + …: por
 * cada variable manda el primer nivel con exponente distinto de cero. Si es
 * positivo da el logaritmo de un nivel más (log(n / log n) = Θ(log n)); si
 * es negativo el factor tiende a cero y su logaritmo sólo resta, así que el
 * resultado queda como cota superior, igual que log(n/t).
 */
function logarithmOfProfile(profile) {
    const parts = [];
    let shrinking = false;

    for (const [name, levels] of profile) {
        const level = levels.findIndex(value =>
            value != null && Math.abs(value) > 1e-12
        );

        if (level < 0) {
            continue;
        }

        if (levels[level] < 0) {
            shrinking = true;
            continue;
        }

        parts.push(
            level === 0
                ? logarithmicOrder(name)
                : specialOrder(iteratedLogarithmFactor(name, level + 1))
        );
    }

    const logarithm = parts.length === 0
        ? constantOrder()
        : sumOrders(parts);

    return shrinking
        ? boundedAbove(logarithm)
        : logarithm;
}

/** `log(n / t)` no pasa de `log n`, pero baja tanto como quiera `t`. */
function boundedAbove(order) {
    return withOrderMetadata(order, {
        boundKind: "upper",
        eventualSign: EventualSign.UNKNOWN,
        onlyAbove: true
    });
}
