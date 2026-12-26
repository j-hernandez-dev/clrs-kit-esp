import { displayExponent } from "../algebra/CostExpressionNotation.js";
import { withoutInternalMark } from "../algebra/InternalNameMark.js";
import { isMainMeasure } from "../algebra/MeasureName.js";
import { nameTable } from "../algebra/NameTable.js";
import { memoizeByIdentity } from "../algebra/IdentityMemo.js";

export function createGrowthTerm({
    polynomial = {},
    logarithmic = {},
    specialFactors = []
} = {}) {
    return Object.freeze({
        polynomial:
            freezePowers(polynomial),
        logarithmic:
            freezePowers(logarithmic),
        specialFactors:
            Object.freeze(
                normalizeSpecialFactors(
                    specialFactors
                )
            )
    });
}

export function constantGrowthTerm() {
    return createGrowthTerm();
}

export function variableGrowthTerm(name) {
    return createGrowthTerm({
        polynomial: {
            [name]: 1
        }
    });
}

export function logarithmicGrowthTerm(
    name
) {
    return createGrowthTerm({
        logarithmic: {
            [name]: 1
        }
    });
}

export function specialGrowthTerm(
    factor
) {
    return createGrowthTerm({
        specialFactors: [
            factor
        ]
    });
}

/**
 * Logaritmo iterado `log^(depth) name` (depth ≥ 2: log log n, log log log n).
 * Se guarda como factor especial para que los solucionadores que sólo
 * entienden n^a log^b n lo rechacen, pero se compara y divide como un
 * exponente más: el perfil de cada variable es (n, log n, log log n, …) y se
 * ordena lexicográficamente.
 */
export function iteratedLogarithmFactor(name, depth = 2, count = 1) {
    return createSpecialFactor({
        key: `iterated-log:${depth}:${name}`,
        label: `${"log ".repeat(depth)}${segmentName(name)}`,
        rank: 0.5,
        type: "iterated-log",
        count,
        iterations: depth,
        variable: name,
        comparable: true
    });
}

export function isIteratedLogarithmFactor(factor) {
    return factor?.type === "iterated-log" &&
        typeof factor.variable === "string" &&
        Number.isInteger(factor.iterations) &&
        factor.iterations >= 2;
}

/**
 * `argument` es la expresión del exponente o del factorial, o la potencia completa
 * de una genérica, si el factor viene de una. Sirve para escribirlo sin interpretar
 * su etiqueta (ver `OrderExpression.js`); no cuenta para compararlo.
 */
export function createSpecialFactor({
    key,
    label,
    rank,
    type,
    count = 1,
    base = null,
    exponentKey = null,
    variable = null,
    logOrder = null,
    argumentOrder = null,
    alternatives = null,
    iterations = null,
    logarithmicCoefficient = null,
    polynomialExponent = null,
    logBase = null,
    argument = null,
    comparable = false
}) {
    return Object.freeze({
        key,
        label,
        rank,
        type,
        count,
        base,
        exponentKey,
        variable,
        logOrder,
        argumentOrder,
        ...(alternatives ? { alternatives: Object.freeze([...alternatives]) } : {}),
        iterations,
        logarithmicCoefficient,
        polynomialExponent,
        logBase,
        ...(argument ? { argument } : {}),
        comparable
    });
}

export function multiplyGrowthTerms(
    left,
    right
) {
    return createGrowthTerm({
        polynomial:
            addPowers(
                left.polynomial,
                right.polynomial
            ),
        logarithmic:
            addPowers(
                left.logarithmic,
                right.logarithmic
            ),
        specialFactors: [
            ...left.specialFactors,
            ...right.specialFactors
        ]
    });
}

export function divideGrowthTerms(
    numerator,
    denominator
) {
    const specialFactors =
        subtractSpecialFactors(
            numerator.specialFactors,
            denominator.specialFactors
        );

    if (specialFactors == null) {
        return null;
    }

    return createGrowthTerm({
        polynomial:
            subtractPowers(
                numerator.polynomial,
                denominator.polynomial
            ),
        logarithmic:
            subtractPowers(
                numerator.logarithmic,
                denominator.logarithmic
            ),
        specialFactors
    });
}

export function powerGrowthTerm(
    term,
    exponent
) {
    return createGrowthTerm({
        polynomial:
            scalePowers(
                term.polynomial,
                exponent
            ),
        logarithmic:
            scalePowers(
                term.logarithmic,
                exponent
            ),
        specialFactors:
            term.specialFactors.map(
                factor =>
                    createSpecialFactor({
                        ...factor,
                        count:
                            factor.count *
                            exponent
                    })
            )
    });
}

export const growthTermKey = memoizeByIdentity(({ polynomial, logarithmic, specialFactors }) =>
    JSON.stringify({
        polynomial,
        logarithmic,
        specialFactors: specialFactors.map(({ key, count }) => ({ key, count }))
    })
);

export function growthTermDominates(
    left,
    right
) {
    if (
        growthTermKey(left) ===
        growthTermKey(right)
    ) {
        return true;
    }

    const leftProfile = iteratedProfile(left);
    const rightProfile = iteratedProfile(right);

    if (leftProfile != null && rightProfile != null) {
        return dominatesProfiles(leftProfile, rightProfile);
    }

    if (left.specialFactors.some(isMinimumFactor) || right.specialFactors.some(isMinimumFactor)) {
        const a = minimumBranches(left);
        const b = minimumBranches(right);
        // min(A) ≥ min(B) si cada alternativa de A domina alguna de B.
        return a != null && b != null && a.every(x => b.some(y => growthTermDominates(x, y)));
    }

    // Una jerarquía global (factorial > exponencial > polinomio) sólo
    // vale sobre la MISMA dimensión. Por ejemplo m puede superar a 2^n.
    const a = dimensionProfiles(left);
    const b = dimensionProfiles(right);
    if (!a || !b) {
        // Un exponente simbólico desconocido sólo se cancela por identidad.
        return specialSignature(left.specialFactors) === specialSignature(right.specialFactors) &&
            compareSpecialCounts(left.specialFactors, right.specialFactors) === 0 &&
            dominatesPowers(left, right);
    }
    for (const name of new Set([...a.keys(), ...b.keys()])) {
        if (!dominatesDimension(a.get(name), b.get(name))) return false;
    }
    return true;
}

// Para descartar un término que RESTA hace falta o(·), no sólo O(·).
// Por ejemplo n domina min(n,m), pero ambos coinciden cuando n ≤ m.
export function strictlyLargerTerm(left, right) {
    const a = minimumBranches(left);
    const b = minimumBranches(right);
    return a != null && b != null && a.every(x =>
        b.some(y => growthTermDominates(x, y) && !growthTermDominates(y, x))
    );
}

// Un factor conserva las alternativas estructurales: la composición de
// llamadas y la validación de símbolos nunca interpretan su etiqueta.
export function minimumTerm(terms) {
    if (terms.length < 2 || terms.length > 32 ||
        terms.some(term => !term.specialFactors.every(isIteratedLogarithmFactor))) return null;

    return specialGrowthTerm(createSpecialFactor({
        type: "minimum",
        key: "minimum:" + JSON.stringify(terms.map(growthTermKey)),
        label: "min(" + terms.map(formatGrowthTerm).join(", ") + ")",
        rank: 0,
        alternatives: terms
    }));
}

// Prueba suficiente de crecimiento uniforme cuando todas las dimensiones
// aumentan, sin fijar una proporción entre ellas. n/m no supera esta prueba.
export function uniformlyGrowing(term) {
    const profile = iteratedProfile(term);
    if (profile != null) {
        const signs = [...profile.values()].map(levels => levels.find(value => value));
        return signs.some(value => value > 0) && signs.every(value => value > 0);
    }
    return term.specialFactors.length > 0 && term.specialFactors.every(factor =>
        factor.count > 0 && (isMinimumFactor(factor)
            ? factor.alternatives.every(uniformlyGrowing)
            : isIteratedLogarithmFactor(factor) || factor.comparable &&
                (factor.variable != null || factor.type === "exponential" &&
                    factor.base > 1 && factor.logOrder?.terms.some(uniformlyGrowing)))
    ) &&
        [...Object.values(term.polynomial), ...Object.values(term.logarithmic)].every(value => value >= 0);
}

export function isMinimumFactor(factor) {
    return factor.type === "minimum" && Array.isArray(factor.alternatives);
}

function minimumBranches(term) {
    if (!term.specialFactors.some(isMinimumFactor)) return [term];
    let terms = [createGrowthTerm({
        ...term, specialFactors: term.specialFactors.filter(factor => !isMinimumFactor(factor))
    })];
    for (const factor of term.specialFactors.filter(isMinimumFactor)) {
        if (factor.count <= 0 || terms.length * factor.alternatives.length > 32) return null;
        terms = terms.flatMap(prefix => factor.alternatives.map(item =>
            multiplyGrowthTerms(prefix, powerGrowthTerm(item, factor.count))
        ));
    }
    return terms;
}

function dimensionProfiles(term) {
    const profiles = new Map();
    function axis(name) {
        if (!profiles.has(name)) profiles.set(name, { powers: [], factors: [] });
        return profiles.get(name);
    }
    for (const [name, value] of Object.entries(term.polynomial)) axis(name).powers[0] = value;
    for (const [name, value] of Object.entries(term.logarithmic)) axis(name).powers[1] = value;
    for (const factor of term.specialFactors) {
        if (isIteratedLogarithmFactor(factor)) {
            axis(factor.variable).powers[factor.iterations] = factor.count;
            continue;
        }
        if (!factor.comparable || !(factor.count > 0)) return null;
        let name = factor.variable;
        if (factor.type === "exponential") {
            const order = factor.logOrder;
            if (!order?.known || order.terms.length !== 1) return null;
            const [exponent] = order.terms;
            const variables = Object.keys(exponent.polynomial);
            if (variables.length !== 1 || Object.keys(exponent.logarithmic).length ||
                exponent.specialFactors.length || order.boundKind !== "tight") return null;
            name = variables[0];
            const degree = exponent.polynomial[name];
            if (!(degree > 0)) return null;
            if (degree !== 1) {
                // b^(m^p) supera cualquier polinomio en m. Si p > 1
                // supera incluso m^m; si p < 1 queda por debajo de b^m.
                axis(name).factors.push({ ...factor, rank: degree > 1 ? 5 : 1.75 });
                continue;
            }
        }
        if (!name) return null;
        axis(name).factors.push(factor);
    }
    return profiles;
}

export function isConstantGrowthTerm(
    term
) {
    return (
        Object.keys(
            term.polynomial
        ).length === 0 &&
        Object.keys(
            term.logarithmic
        ).length === 0 &&
        term.specialFactors.length === 0
    );
}

export function formatGrowthTerm(term) {
    const factors = [];

    for (
        const name
        of orderedNames(
            term.polynomial
        )
    ) {
        factors.push(
            formatPower(
                segmentName(name),
                term.polynomial[name]
            )
        );
    }

    for (
        const name
        of orderedNames(
            term.logarithmic
        )
    ) {
        factors.push(
            formatPower(
                `log ${segmentName(name)}`,
                term.logarithmic[name],
                true
            )
        );
    }

    for (
        const factor
        of term.specialFactors
    ) {
        factors.push(
            formatPower(
                factor.label,
                factor.count,
                factor.count !== 1
            )
        );
    }

    return factors.length === 0
        ? "1"
        // «n (n - k)!» puede leerse como una llamada a n.
        : withoutInternalMark(factors.join(factors.some(f => /^\(.+ - .+\)!/u.test(f)) ? " · " : " "));
}

/**
 * Una medida de segmento (`r - p`) se escribe entre paréntesis para que no se
 * confunda con una resta de términos.
 */
export function segmentName(name) {
    return name.includes(" - ") ? `(${name})` : name;
}

function freezePowers(powers) {
    const normalized = nameTable();

    for (
        const name
        of Object.keys(powers)
            .sort(compareNames)
    ) {
        const exponent =
            Number(powers[name]);

        if (
            Number.isFinite(exponent) &&
            exponent !== 0
        ) {
            normalized[name] =
                exponent;
        }
    }

    return Object.freeze(normalized);
}

function normalizeSpecialFactors(
    factors
) {
    const byKey = new Map();

    for (const factor of factors) {
        const existing =
            byKey.get(factor.key);

        if (existing == null) {
            byKey.set(
                factor.key,
                factor
            );
        } else {
            byKey.set(
                factor.key,
                createSpecialFactor({
                    ...existing,
                    count:
                        existing.count +
                        factor.count
                })
            );
        }
    }

    return [
        ...byKey.values()
    ].filter(
        factor =>
            factor.count !== 0
    ).sort(
        (left, right) =>
            left.key.localeCompare(
                right.key
            )
    );
}

function addPowers(left, right) {
    const result = nameTable(left);

    for (const name in right) {
        result[name] = (result[name] ?? 0) + right[name];
    }

    return result;
}

function subtractPowers(
    left,
    right
) {
    const result = nameTable(left);

    for (const name in right) {
        result[name] = (result[name] ?? 0) - right[name];
    }

    return result;
}

function scalePowers(powers, scale) {
    const scaled = nameTable();

    for (const name in powers) {
        scaled[name] = powers[name] * scale;
    }

    return scaled;
}

function subtractSpecialFactors(
    numerator,
    denominator
) {
    const result =
        new Map(
            numerator.map(
                factor => [
                    factor.key,
                    factor
                ]
            )
        );

    for (const factor of denominator) {
        const existing =
            result.get(factor.key);

        if (isIteratedLogarithmFactor(factor)) {
            // log log n se divide como cualquier exponente: n / log log n.
            result.set(
                factor.key,
                createSpecialFactor({
                    ...(existing ?? factor),
                    count:
                        (existing?.count ?? 0) -
                        factor.count
                })
            );
            continue;
        }

        if (
            existing == null ||
            existing.count <
                factor.count
        ) {
            return null;
        }

        result.set(
            factor.key,
            createSpecialFactor({
                ...existing,
                count:
                    existing.count -
                    factor.count
            })
        );
    }

    return [
        ...result.values()
    ].filter(factor => factor.count !== 0);
}

/**
 * Perfil (exponente de n, de log n, de log log n, …) de cada variable, o
 * null si el término tiene un factor especial que no es un logaritmo
 * iterado.
 */
export function iteratedProfile(term) {
    if (!term.specialFactors.every(isIteratedLogarithmFactor)) {
        return null;
    }

    const profile = new Map();
    const entry = name => {
        if (!profile.has(name)) {
            profile.set(name, []);
        }

        return profile.get(name);
    };

    for (const [name, exponent] of Object.entries(term.polynomial)) {
        entry(name)[0] = exponent;
    }

    for (const [name, exponent] of Object.entries(term.logarithmic)) {
        entry(name)[1] = exponent;
    }

    for (const factor of term.specialFactors) {
        const values = entry(factor.variable);

        values[factor.iterations] =
            (values[factor.iterations] ?? 0) + factor.count;
    }

    return profile;
}

function compareProfiles(left = [], right = []) {
    const length = Math.max(left.length, right.length);

    for (let index = 0; index < length; index++) {
        const difference = (left[index] ?? 0) - (right[index] ?? 0);

        if (Math.abs(difference) > 1e-12) {
            return Math.sign(difference);
        }
    }

    return 0;
}

/**
 * Como dominatesPowers: ninguna variable crece menos y alguna crece más.
 */
function dominatesProfiles(left, right) {
    let strictlyGreater = false;

    for (const name of new Set([...left.keys(), ...right.keys()])) {
        const comparison = compareProfiles(left.get(name), right.get(name));

        if (comparison < 0) {
            return false;
        }

        if (comparison > 0) {
            strictlyGreater = true;
        }
    }

    return strictlyGreater;
}

function dominatesDimension(left, right) {
    const a = left?.factors ?? [];
    const b = right?.factors ?? [];
    const rankA = Math.max(0, ...a.map(item => item.rank));
    const rankB = Math.max(0, ...b.map(item => item.rank));
    if (rankA !== rankB) {
        // n^n y potencias de n! pueden cambiar de orden según la potencia.
        if (Math.min(rankA, rankB) === 3 && [...a, ...b].some(f => f.count !== 1)) return false;
        return rankA > rankB;
    }
    const comparison = compareSpecialFactors(a, b);
    return comparison === 0
        ? compareProfiles(left?.powers, right?.powers) >= 0
        : comparison === 1;
}

function compareSpecialFactors(
    left,
    right
) {
    const leftSignature =
        specialSignature(left);
    const rightSignature =
        specialSignature(right);

    if (leftSignature === rightSignature) {
        return compareSpecialCounts(
            left,
            right
        );
    }

    if (
        left.length === 1 &&
        right.length === 1
    ) {
        const leftFactor = left[0];
        const rightFactor = right[0];

        if (
            leftFactor.type ===
                "exponential" &&
            rightFactor.type ===
                "exponential" &&
            leftFactor.count === rightFactor.count &&
            leftFactor.exponentKey ===
                rightFactor.exponentKey &&
            Number.isFinite(
                leftFactor.base
            ) &&
            Number.isFinite(
                rightFactor.base
            )
        ) {
            return Math.sign(
                leftFactor.base -
                rightFactor.base
            );
        }
    }

    return null;
}

function specialSignature(factors) {
    return factors
        .map(factor =>
            factor.key
        )
        .join("|");
}

function compareSpecialCounts(
    left,
    right
) {
    let comparison = 0;

    for (let index = 0;
        index < left.length;
        index++
    ) {
        const difference =
            left[index].count -
            right[index].count;

        if (difference === 0) {
            continue;
        }

        if (
            comparison !== 0 &&
            Math.sign(difference) !==
                comparison
        ) {
            return null;
        }

        comparison =
            Math.sign(difference);
    }

    return comparison;
}

function dominatesPowers(left, right) {
    const names =
        new Set([
            ...Object.keys(
                left.polynomial
            ),
            ...Object.keys(
                right.polynomial
            ),
            ...Object.keys(
                left.logarithmic
            ),
            ...Object.keys(
                right.logarithmic
            )
        ]);
    let strictlyGreater = false;

    for (const name of names) {
        const comparison =
            compareGrowthPair(
                [
                    left.polynomial[
                        name
                    ] ?? 0,
                    left.logarithmic[
                        name
                    ] ?? 0
                ],
                [
                    right.polynomial[
                        name
                    ] ?? 0,
                    right.logarithmic[
                        name
                    ] ?? 0
                ]
            );

        if (comparison < 0) {
            return false;
        }

        if (comparison > 0) {
            strictlyGreater = true;
        }
    }

    return strictlyGreater;
}

function compareGrowthPair(
    left,
    right
) {
    if (left[0] !== right[0]) {
        return Math.sign(
            left[0] -
            right[0]
        );
    }

    return Math.sign(
        left[1] -
        right[1]
    );
}

function formatPower(
    base,
    exponent,
    grouped = false
) {
    if (exponent === 1) {
        return base;
    }

    const text = displayExponent(exponent);

    return `${grouped ? `(${base})` : base}^${text.includes("/") ? `(${text})` : text}`;
}

/** Nombres de esas potencias en el orden en que se escriben. */
export function orderedNames(powers) {
    return Object.keys(powers)
        .sort(compareNames);
}

function compareNames(left, right) {
    if (left === right) {
        return 0;
    }

    if (isMainMeasure(left) !== isMainMeasure(right)) {
        return isMainMeasure(left) ? -1 : 1;
    }

    return left.localeCompare(right);
}
