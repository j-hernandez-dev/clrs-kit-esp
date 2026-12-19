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
    uniformlyGrowing,
    variableGrowthTerm
} from "./GrowthTerm.js";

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
    name = "n"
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
    name = "n",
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
    name = "n",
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

    return createKnownOrder(
        orders.flatMap(
            order =>
                order.terms
        ),
        mergeOrderMetadata(orders)
    );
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

    const candidates = [];
    const hasUnknown = known.length !==
        orders.length;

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
        ["positive", "non-negative"].includes(order.eventualSign)) &&
        candidates.every(order => order.terms.length === 1)) {
        const minimum = minimumTerm(candidates.map(order => order.terms[0]).sort(compareGrowthTerms));
        if (minimum) return createKnownOrder([minimum], mergeOrderMetadata(known));
    }

    return createUnknownOrder(
        "CLRS_ASYMPTOTIC_MINIMUM_INCOMPARABLE",
        "No se pudo determinar un orden mínimo común entre rutas con medidas incomparables."
    );
}

export function multiplyOrders(
    orders
) {
    const unknown =
        orders.find(
            order =>
                !order.known
        );

    if (unknown != null) {
        return unknown;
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
        mergeOrderMetadata(orders)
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

    // X / Σ Yj ≍ min_j(X / Yj) para magnitudes positivas. Una cota
    // unilateral o un denominador con cancelación no justifica la identidad.
    if (denominator.terms.length > 1 && numerator.terms.length * denominator.terms.length <= 64 &&
        [numerator, denominator].every(order => order.boundKind === "tight" &&
            ["positive", "non-negative"].includes(order.eventualSign))) {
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

    return createKnownOrder(
        terms,
        quotientOrderMetadata(
            numerator,
            denominator
        )
    );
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

    return withOrderMetadata(
        sumOrders(logarithms),
        mergeOrderMetadata([order, ...logarithms])
    );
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
        ? withOrderMetadata(logarithm, { boundKind: "upper" })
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
        ? withOrderMetadata(logarithm, { boundKind: "upper" })
        : logarithm;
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
                    "non-negative"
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
            boundKind: "tight"
        };
    }

    return {
        ...mergeOrderMetadata([order]),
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
    return (
        Object.hasOwn(
            term.polynomial,
            "n"
        ) ||
        Object.hasOwn(
            term.logarithmic,
            "n"
        )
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
