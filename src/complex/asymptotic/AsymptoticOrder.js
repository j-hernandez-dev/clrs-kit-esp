import {
    constantGrowthTerm,
    createSpecialFactor,
    createGrowthTerm,
    divideGrowthTerms,
    formatGrowthTerm,
    growthTermDominates,
    growthTermKey,
    isIteratedLogarithmFactor,
    iteratedLogarithmFactor,
    iteratedProfile,
    logarithmicGrowthTerm,
    minimumTerm,
    multiplyGrowthTerms,
    powerGrowthTerm,
    segmentName,
    specialGrowthTerm,
    strictlyLargerTerm,
    uniformlyGrowing,
    variableGrowthTerm
} from "./GrowthTerm.js";
import { isMainMeasure } from "../algebra/MeasureName.js";

/**
 * Signo de la magnitud que ordena: un orden habla de `|x|`, y el valor `x` puede
 * ser negativo para entradas grandes (`5 - n`). Sin otra información es una
 * medida: no negativa.
 */
export const EventualSign = Object.freeze({
    POSITIVE: "positive",
    NON_NEGATIVE: "non-negative",
    NEGATIVE: "negative",
    ZERO: "zero",
    UNKNOWN: "unknown"
});

export function isNonNegativeOrder(order) {
    return order.eventualSign === EventualSign.POSITIVE ||
        order.eventualSign === EventualSign.NON_NEGATIVE ||
        order.eventualSign === EventualSign.ZERO;
}

export function createKnownOrder(
    terms,
    metadata = {}
) {
    return freezeOrder({
        known: true,
        terms:
            Object.freeze(
                reduceTerms(terms)
            ),
        code: null,
        message: null
    }, metadata);
}

export function createUnknownOrder(
    code,
    message,
    metadata = {}
) {
    return freezeOrder({
        known: false,
        terms: Object.freeze([]),
        code,
        message
    }, {
        boundKind: "unknown",
        ...metadata
    });
}

export function withOrderMetadata(
    order,
    metadata = {}
) {
    return freezeOrder(
        {
            known: order.known,
            terms: order.terms,
            code: order.code,
            message: order.message
        },
        {
            boundKind:
                metadata.boundKind ??
                order.boundKind,
            eventualSign:
                metadata.eventualSign ??
                order.eventualSign,
            onlyAbove:
                metadata.onlyAbove ??
                order.onlyAbove,
            normalForm:
                metadata.normalForm ??
                order.normalForm,
            conditions: [
                ...(order.conditions ?? []),
                ...(metadata.conditions ?? [])
            ],
            evidence: [
                ...(order.evidence ?? []),
                ...(metadata.evidence ?? [])
            ]
        }
    );
}

export function constantOrder() {
    return createKnownOrder([
        constantGrowthTerm()
    ]);
}

export function variableOrder(name) {
    return createKnownOrder([
        variableGrowthTerm(name)
    ]);
}

export function logarithmicOrder(
    name
) {
    return createKnownOrder([
        logarithmicGrowthTerm(name)
    ]);
}

export function polylogarithmicOrder(
    name,
    polynomialExponent = 0,
    logarithmicExponent = 0
) {
    return createKnownOrder([
        createGrowthTerm({
            polynomial:
                polynomialExponent === 0
                    ? {}
                    : {
                        [name]:
                            polynomialExponent
                    },
            logarithmic:
                logarithmicExponent === 0
                    ? {}
                    : {
                        [name]:
                            logarithmicExponent
                    }
        })
    ]);
}

export function exponentialOrder(
    base,
    name
) {
    const exponentKey =
        JSON.stringify({
            kind: "symbol",
            name
        });

    return specialOrder(
        createSpecialFactor({
            key:
                "exponential:" +
                base +
                ":" +
                exponentKey,
            label:
                base +
                "^" +
                segmentName(name),
            rank: 2,
            type: "exponential",
            base,
            exponentKey,
            logOrder:
                variableOrder(name),
            comparable: true
        })
    );
}

export function factorialOrder(
    name,
    exponent = 1
) {
    return powerOrder(
        specialOrder(
            createSpecialFactor({
                key:
                    "factorial:" +
                    name,
                label:
                    segmentName(name) +
                    "!",
                rank: 3,
                type: "factorial",
                variable: name,
                comparable: true
            })
        ),
        exponent
    );
}

export function quasiPolynomialOrder(
    name,
    {
        logarithmicCoefficient = 1,
        polynomialExponent = 0,
        logBase = 2
    } = {}
) {
    const normalizedLogarithmic =
        normalizeDisplayNumber(
            logarithmicCoefficient
        );
    const normalizedPolynomial =
        normalizeDisplayNumber(
            polynomialExponent
        );
    const normalizedBase =
        normalizeDisplayNumber(logBase);
    const exponentParts = [];

    if (normalizedLogarithmic !== 0) {
        exponentParts.push(
            (
                normalizedLogarithmic === 1
                    ? ""
                    : `${normalizedLogarithmic} `
            ) +
            `log_${normalizedBase} ${name}`
        );
    }

    if (normalizedPolynomial !== 0) {
        exponentParts.push(
            String(normalizedPolynomial)
        );
    }

    const exponent =
        exponentParts.length === 0
            ? "0"
            : exponentParts.join(" + ");

    return specialOrder(
        createSpecialFactor({
            key: [
                "quasi-polynomial",
                name,
                normalizedLogarithmic,
                normalizedPolynomial,
                normalizedBase
            ].join(":"),
            label:
                `${name}^(${exponent})`,
            rank: 1.5,
            type: "quasi-polynomial",
            variable: name,
            argumentOrder:
                variableOrder(name),
            logarithmicCoefficient:
                normalizedLogarithmic,
            polynomialExponent:
                normalizedPolynomial,
            logBase:
                normalizedBase,
            comparable: true
        })
    );
}

export function specialOrder(factor) {
    return createKnownOrder([
        specialGrowthTerm(factor)
    ]);
}

export function sumOrders(orders) {
    const unknown =
        orders.find(
            order =>
                !order.known
        );

    if (unknown != null) {
        return unknown;
    }

    if (orders.length > 0 && orders.every(order => order.eventualSign === EventualSign.ZERO)) {
        return zeroOrder();
    }

    return createKnownOrder(
        orders.flatMap(
            order =>
                order.terms
        ),
        {
            ...mergeOrderMetadata(orders),
            eventualSign: signOfSum(orders)
        }
    );
}

function signOfSum(orders) {
    if (orders.every(isNonNegativeOrder)) {
        return orders.some(order => order.eventualSign === EventualSign.POSITIVE)
            ? EventualSign.POSITIVE
            : EventualSign.NON_NEGATIVE;
    }

    return orders.every(order =>
        order.eventualSign === EventualSign.NEGATIVE ||
        order.eventualSign === EventualSign.ZERO
    )
        ? EventualSign.NEGATIVE
        : EventualSign.UNKNOWN;
}

/** Signo de un producto (o de un cociente) por el de sus factores. */
function signOfProduct(orders) {
    if (orders.some(order => order.eventualSign === EventualSign.UNKNOWN)) {
        return EventualSign.UNKNOWN;
    }

    const negatives = orders.filter(order =>
        order.eventualSign === EventualSign.NEGATIVE
    ).length;

    if (negatives > 0) {
        return negatives % 2 === 0 ? EventualSign.POSITIVE : EventualSign.NEGATIVE;
    }

    return orders.every(order => order.eventualSign === EventualSign.POSITIVE)
        ? EventualSign.POSITIVE
        : EventualSign.NON_NEGATIVE;
}

/**
 * `x ≤ O(f)` sin nada que acote cuánto baja `x` (`min(5, n - m)`) sólo sirve
 * multiplicado por algo que no sea negativo.
 */
function loosesItsBound(orders) {
    return orders.some(order => order.onlyAbove) &&
        !orders.every(order => order.onlyAbove || isNonNegativeOrder(order)) ||
        orders.filter(order => order.onlyAbove).length > 1;
}

export function unboundedBelow() {
    return createUnknownOrder(
        "CLRS_ASYMPTOTIC_EXPRESSION_UNSUPPORTED",
        "La expresión usa un valor que puede ser tan negativo como se quiera."
    );
}

/** El mismo valor con el signo contrario. */
export function negatedOrder(order) {
    if (!order.known) {
        return order;
    }

    if (order.onlyAbove) {
        return unboundedBelow();
    }

    return withOrderMetadata(order, {
        eventualSign: {
            [EventualSign.POSITIVE]: EventualSign.NEGATIVE,
            [EventualSign.NON_NEGATIVE]: EventualSign.NEGATIVE,
            [EventualSign.NEGATIVE]: EventualSign.POSITIVE
        }[order.eventualSign] ?? order.eventualSign
    });
}

/**
 * Suma de valores con signo. La suma de magnitudes siempre la acota; es
 * ajustada si sus términos dominantes lo son y no restan: los demás, aunque
 * resten o sólo se acoten por arriba, son de orden menor.
 */
export function signedSumOrders(orders) {
    const total = sumOrders(orders);

    if (!total.known) {
        return total;
    }

    const { eventualSign, tight } = dominantOf(orders);

    return withOrderMetadata(total, {
        eventualSign,
        boundKind: tight
            ? "tight"
            : total.boundKind === "tight"
                ? "upper"
                : total.boundKind
    });
}

/** Signo de una suma para entradas grandes, y si su magnitud es ajustada. */
function dominantOf(orders) {
    const maximal = orders.filter(candidate =>
        !orders.some(other =>
            other !== candidate &&
            candidate.terms.every(term =>
                other.terms.some(larger => strictlyLargerTerm(larger, term))
            )
        )
    );
    const exact = maximal.every(order => order.boundKind === "tight");

    if (orders.every(isNonNegativeOrder)) {
        const grows = orders.some(order =>
            order.eventualSign === EventualSign.POSITIVE ||
            order.terms.some(uniformlyGrowing)
        );

        return {
            eventualSign: grows ? EventualSign.POSITIVE : EventualSign.NON_NEGATIVE,
            tight: exact
        };
    }

    const isNegative = order =>
        order.eventualSign === EventualSign.NEGATIVE ||
        order.eventualSign === EventualSign.ZERO;

    if (orders.every(isNegative)) {
        return { eventualSign: EventualSign.NEGATIVE, tight: false };
    }

    // Un dominante que sólo se acota por arriba puede acabar siendo menor que
    // los demás, y un valor sin cota inferior, mayor que el dominante.
    if (!exact || orders.some(order => order.onlyAbove)) {
        return { eventualSign: EventualSign.UNKNOWN, tight: false };
    }

    return maximal.every(isNonNegativeOrder)
        ? { eventualSign: EventualSign.POSITIVE, tight: true }
        : {
            eventualSign: maximal.every(isNegative)
                ? EventualSign.NEGATIVE
                : EventualSign.UNKNOWN,
            tight: false
        };
}

export function minimumOrders(orders) {
    const known =
        orders.filter(
            order =>
                order.known
        );

    if (known.length === 0) {
        return orders[0];
    }

    const hasUnknown = known.length !==
        orders.length;
    const signed = known.filter(order => !isNonNegativeOrder(order));

    if (signed.some(order => order.eventualSign === EventualSign.NEGATIVE)) {
        // Manda la alternativa más negativa: ninguna que no lo sea influye.
        return hasUnknown || signed.some(order => order.onlyAbove)
            ? unboundedBelow()
            : withOrderMetadata(sumOrders(signed), {
                boundKind: "upper",
                eventualSign: EventualSign.NEGATIVE
            });
    }

    const smallest = smallestOrder(known, hasUnknown);

    return signed.length === 0 || !smallest.known
        ? smallest
        : withOrderMetadata(smallest, {
            boundKind: "upper",
            eventualSign: EventualSign.UNKNOWN,
            onlyAbove: true
        });
}

function smallestOrder(known, hasUnknown) {
    const candidates = [];

    for (const order of known) {
        if (
            candidates.some(candidate =>
                orderDominates(
                    order,
                    candidate
                )
            )
        ) {
            continue;
        }

        for (
            let index =
                candidates.length - 1;
            index >= 0;
            index -= 1
        ) {
            if (
                orderDominates(
                    candidates[index],
                    order
                )
            ) {
                candidates.splice(index, 1);
            }
        }

        candidates.push(order);
    }

    if (candidates.length === 1) {
        return withOrderMetadata(
            candidates[0],
            {
                ...mergeOrderMetadata(known),
                boundKind:
                    hasUnknown
                        ? "upper"
                        : mergeOrderMetadata(
                            known
                        ).boundKind,
                evidence:
                    hasUnknown
                        ? [
                            "El mínimo de una alternativa conocida y otra desconocida conserva la alternativa conocida únicamente como cota superior."
                        ]
                        : []
            }
        );
    }

    // No se elige una coordenada suponiendo que es la menor.
    if (!hasUnknown && known.every(order => order.boundKind === "tight" &&
        isNonNegativeOrder(order)) &&
        candidates.every(order => order.terms.length === 1)) {
        const minimum = minimumTerm(candidates.map(order => order.terms[0]).sort(compareGrowthTerms));
        if (minimum) return createKnownOrder([minimum], mergeOrderMetadata(known));
    }

    return createUnknownOrder(
        "CLRS_ASYMPTOTIC_MINIMUM_INCOMPARABLE",
        "No se pudo determinar un orden mínimo común entre rutas con medidas incomparables."
    );
}

/** Un valor que es 0 para entradas grandes, como las vueltas de `1` a `5 - n`. */
export function zeroOrder() {
    return withOrderMetadata(constantOrder(), { eventualSign: EventualSign.ZERO });
}

export function multiplyOrders(
    orders
) {
    if (orders.some(order => order.known && order.eventualSign === EventualSign.ZERO)) {
        return zeroOrder();
    }

    const unknown =
        orders.find(
            order =>
                !order.known
        );

    if (unknown != null) {
        return unknown;
    }

    if (loosesItsBound(orders)) {
        return unboundedBelow();
    }

    let terms = [
        constantGrowthTerm()
    ];

    for (const order of orders) {
        terms =
            terms.flatMap(left =>
                order.terms.map(
                    right =>
                        multiplyGrowthTerms(
                            left,
                            right
                        )
                )
            );
    }

    return createKnownOrder(
        terms,
        {
            ...mergeOrderMetadata(orders),
            eventualSign: signOfProduct(orders)
        }
    );
}

export function divideOrders(
    numerator,
    denominator
) {
    if (!numerator.known) {
        return numerator;
    }

    if (!denominator.known) {
        return denominator;
    }

    if (denominator.onlyAbove || loosesItsBound([numerator, denominator])) {
        return unboundedBelow();
    }

    // X / Σ Yj ≍ min_j(X / Yj) para magnitudes positivas. Una cota
    // unilateral o un denominador con cancelación no justifica la identidad.
    if (denominator.terms.length > 1 && numerator.terms.length * denominator.terms.length <= 64 &&
        [numerator, denominator].every(order => order.boundKind === "tight" &&
            isNonNegativeOrder(order))) {
        const parts = numerator.terms.map(top => minimumOrders(denominator.terms.map(bottom =>
            divideOrders(createKnownOrder([top]), createKnownOrder([bottom]))
        )));
        if (parts.every(part => part.known && part.boundKind === "tight")) {
            return withOrderMetadata(sumOrders(parts), quotientOrderMetadata(numerator, denominator));
        }
    }

    if (
        denominator.terms.length !== 1
    ) {
        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_QUOTIENT_UNSUPPORTED",
            "No se puede comparar un cociente cuyo denominador tiene varios términos dominantes."
        );
    }

    const terms =
        numerator.terms.map(term =>
            divideGrowthTerms(
                term,
                denominator.terms[0]
            )
        );

    if (
        terms.some(
            term =>
                term == null
        )
    ) {
        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_QUOTIENT_UNSUPPORTED",
            "No se pudo simplificar el orden asintótico del cociente."
        );
    }

    const metadata = quotientOrderMetadata(
        numerator,
        denominator
    );

    return createKnownOrder(terms, {
        ...metadata,
        boundKind: metadata.eventualSign === EventualSign.NEGATIVE
            ? "upper"
            : metadata.boundKind
    });
}

export function powerOrder(
    order,
    exponent
) {
    if (!order.known) {
        return order;
    }

    if (
        !Number.isFinite(exponent)
    ) {
        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_POWER_UNSUPPORTED",
            "El exponente del orden asintótico debe ser una constante finita."
        );
    }

    if (order.onlyAbove && exponent !== 0 && exponent !== 1) {
        return unboundedBelow();
    }

    if (
        exponent < 0 &&
        order.terms.some(term =>
            !term.specialFactors.every(isIteratedLogarithmFactor)
        )
    ) {
        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_POWER_UNSUPPORTED",
            "No se puede invertir de forma segura un factor asintótico especial."
        );
    }

    // Al invertir el máximo de magnitudes aparece un mínimo, nunca
    // la suma de los inversos.
    if (exponent < 0 && order.terms.length > 1) {
        const inverse = minimumOrders(order.terms.map(term =>
            createKnownOrder([powerGrowthTerm(term, exponent)])
        ));
        return inverse.known ? withOrderMetadata(inverse, powerOrderMetadata(order, exponent)) : inverse;
    }

    return createKnownOrder(
        order.terms.map(term =>
            powerGrowthTerm(
                term,
                exponent
            )
        ),
        powerOrderMetadata(
            order,
            exponent
        )
    );
}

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

export function formatOrder(order) {
    if (!order.known) {
        return "O(?)";
    }

    const body = order.terms
        .map(formatGrowthTerm)
        .join(" + ");

    // Un único segmento no necesita paréntesis: O(r - p).
    return /^\([^()]+ - [^()]+\)$/u.test(body)
        ? `O${body}`
        : `O(${body})`;
}

export function orderKey(order) {
    return order.known
        ? order.terms
            .map(growthTermKey)
            .join("+")
        : `unknown:${order.code}`;
}

export function orderDominates(
    left,
    right
) {
    if (!left.known || !right.known) {
        return false;
    }

    return right.terms.every(
        rightTerm =>
            left.terms.some(
                leftTerm =>
                    growthTermDominates(
                        leftTerm,
                        rightTerm
                    )
            ) || coveredBySum(rightTerm, left.terms)
    );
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

// Si C ≤ A^t B^(1-t), con 0 ≤ t ≤ 1, entonces C ≤ max(A,B).
// Buscar un t común, no uno por eje. Exponentes enteros pequeños para
// comparar las fracciones por productos cruzados exactos en Number.
function coveredByPair(c, a, b) {
    let lo = 0, loDen = 1, hi = 1, hiDen = 1;
    for (const name of Object.keys(c)) {
        const slope = (a[name] ?? 0) - (b[name] ?? 0);
        const gap = c[name] - (b[name] ?? 0);
        if (slope === 0 && gap > 0) return false;
        if (slope > 0 && gap * loDen > lo * slope) {
            lo = gap;
            loDen = slope;
        }
        if (slope < 0 && -gap * hiDen < -hi * slope) {
            hi = -gap;
            hiDen = -slope;
        }
        if (lo * hiDen > hi * loDen) return false;
    }
    return true;
}

function eligible(term) {
    return term.specialFactors.length === 0 && !Object.keys(term.logarithmic).length &&
        Object.values(term.polynomial).every(p => Number.isInteger(p) && p >= 0 && p <= 1000);
}

// Para monomios crecientes basta cubrir cada elección de la variable
// mayor. Así n log m ≤ n log n + m log m sin imponer n = m.
function coveredAtLargest(term, terms) {
    const axes = new Set([...Object.keys(term.polynomial), ...Object.keys(term.logarithmic)]);
    const powers = [...Object.values(term.polynomial), ...Object.values(term.logarithmic)];
    if (axes.size < 2 || term.specialFactors.length ||
        !powers.every(p => Number.isInteger(p) && p >= 0 && p <= 1000)) return false;
    const degree = Object.values(term.polynomial).reduce((x, y) => x + y, 0);
    const logs = Object.values(term.logarithmic).reduce((x, y) => x + y, 0);
    return [...axes].every(name => terms.some(item => item !== term &&
        !item.specialFactors.length && (item.polynomial[name] ?? 0) >= degree &&
        (item.logarithmic[name] ?? 0) >= logs &&
        [...Object.values(item.polynomial), ...Object.values(item.logarithmic)].every(p => p >= 0)
    ));
}

function coveredBySum(term, terms) {
    if (terms.length < 2 || terms.length > 32) return false;
    if (coveredAtLargest(term, terms)) return true;
    if (!eligible(term)) return false;
    const others = terms.filter(item => item !== term && eligible(item));
    return others.some((a, i) => others.some((b, j) => i < j &&
        coveredByPair(term.polynomial, a.polynomial, b.polynomial)));
}

function reduceTerms(terms) {
    const unique =
        new Map();

    for (const term of terms) {
        unique.set(
            growthTermKey(term),
            term
        );
    }

    const candidates = [...unique.values()].sort(compareGrowthTerms);
    const maximal = candidates.filter((term, index) =>
        !candidates.some((other, otherIndex) =>
            index !== otherIndex && growthTermDominates(other, term) &&
            (otherIndex < index || !growthTermDominates(term, other))
        )
    );
    // Eliminar un término sólo con testigos que siguen en el conjunto.
    for (let i = maximal.length - 1; i >= 0 && maximal.length > 2; i--) {
        if (coveredBySum(maximal[i], maximal)) maximal.splice(i, 1);
    }
    return maximal;
}

function freezeOrder(value, metadata = {}) {
    const order = {
        ...value
    };

    Object.defineProperties(
        order,
        {
            boundKind: {
                value:
                    normalizeBoundKind(
                        metadata.boundKind
                    )
            },
            eventualSign: {
                value:
                    metadata.eventualSign ??
                    EventualSign.NON_NEGATIVE
            },
            onlyAbove: {
                value: metadata.onlyAbove === true
            },
            normalForm: {
                value:
                    metadata.normalForm ?? null
            },
            conditions: {
                value:
                    Object.freeze([
                        ...new Map(
                            (metadata.conditions ?? [])
                                .map(condition => [
                                    condition.key ??
                                        JSON.stringify(
                                            condition
                                        ),
                                    condition
                                ])
                        ).values()
                    ])
            },
            evidence: {
                value:
                    Object.freeze([
                        ...new Set(
                            metadata.evidence ?? []
                        )
                    ])
            }
        }
    );

    return Object.freeze(order);
}

function mergeOrderMetadata(orders) {
    const kinds = new Set(
        orders.map(order =>
            order.boundKind ?? "tight"
        )
    );
    const boundKind = kinds.has("unknown")
        ? "unknown"
        : kinds.has("upper") &&
            kinds.has("lower")
            ? "unknown"
            : kinds.has("upper")
            ? "upper"
            : kinds.has("lower")
                ? "lower"
                : "tight";

    return {
        boundKind,
        onlyAbove: orders.some(order => order.onlyAbove),
        conditions:
            orders.flatMap(order =>
                order.conditions ?? []
            ),
        evidence:
            orders.flatMap(order =>
                order.evidence ?? []
            )
    };
}

function quotientOrderMetadata(
    numerator,
    denominator
) {
    const numeratorKind =
        numerator.boundKind ?? "tight";
    const denominatorKind =
        invertBoundKind(
            denominator.boundKind ??
                "tight"
        );

    return {
        eventualSign: signOfProduct([numerator, denominator]),
        ...mergeOrderMetadata([
            withOrderMetadata(
                numerator,
                {
                    boundKind:
                        numeratorKind
                }
            ),
            withOrderMetadata(
                denominator,
                {
                    boundKind:
                        denominatorKind
                }
            )
        ])
    };
}

function powerOrderMetadata(order, exponent) {
    if (exponent === 0) {
        return {
            ...mergeOrderMetadata([order]),
            boundKind: "tight",
            onlyAbove: false
        };
    }

    return {
        ...mergeOrderMetadata([order]),
        eventualSign: signOfPower(order, exponent),
        boundKind:
            exponent < 0
                ? invertBoundKind(
                    order.boundKind ??
                        "tight"
                )
                : order.boundKind ??
                    "tight"
    };
}

function signOfPower(order, exponent) {
    if (isNonNegativeOrder(order) || exponent % 2 === 0) {
        return EventualSign.NON_NEGATIVE;
    }

    return Number.isInteger(exponent) ? order.eventualSign : EventualSign.UNKNOWN;
}

function invertBoundKind(kind) {
    if (kind === "upper") {
        return "lower";
    }

    if (kind === "lower") {
        return "upper";
    }

    return kind;
}

function normalizeBoundKind(value) {
    return [
        "tight",
        "upper",
        "lower",
        "unknown"
    ].includes(value)
        ? value
        : "tight";
}

function compareGrowthTerms(left, right) {
    const leftUsesN =
        usesPreferredSize(left);
    const rightUsesN =
        usesPreferredSize(right);

    if (leftUsesN !== rightUsesN) {
        return leftUsesN ? -1 : 1;
    }

    return formatGrowthTerm(left)
        .localeCompare(
            formatGrowthTerm(right)
        );
}

function usesPreferredSize(term) {
    return [term.polynomial, term.logarithmic].some(powers =>
        Object.keys(powers).some(isMainMeasure)
    );
}

function normalizeDisplayNumber(value) {
    const number = Number(value);
    const nearest = Math.round(number);

    if (Math.abs(number - nearest) < 1e-8) {
        return nearest;
    }

    return Number(number.toFixed(6));
}

/** Medidas que aparecen en un orden conocido. */
export function asymptoticOrderVariables(order) {
    if (!order?.known) {
        return Object.freeze([]);
    }

    const variables = new Set();

    for (const { polynomial, logarithmic, specialFactors } of order.terms) {
        [...Object.keys(polynomial), ...Object.keys(logarithmic)].forEach(name => variables.add(name));

        for (const { alternatives = [], variable, logOrder, argumentOrder } of specialFactors) {
            [
                ...alternatives.flatMap(item => asymptoticOrderVariables(createKnownOrder([item]))),
                ...(variable == null ? [] : [variable]),
                ...asymptoticOrderVariables(logOrder),
                ...asymptoticOrderVariables(argumentOrder)
            ].forEach(name => variables.add(name));
        }
    }

    return Object.freeze([...variables].sort());
}
