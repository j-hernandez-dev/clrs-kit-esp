import { CostExpressionKind } from "../algebra/CostExpression.js";
import { areCostExpressionsEquivalent } from "../algebra/CostExpressionCanonicalizer.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";

/**
 * Semántica entera de las actualizaciones redondeadas de un ciclo.
 *
 * `Piso` y `Redondear` producen enteros. Una progresión como
 * `i = Piso(i / 2)` alcanza exactamente 0, mientras que `Redondear(i / 2)` se
 * detiene en el punto fijo 1. La aproximación real (`i · 0.5`) no distingue
 * estos casos: puede declarar infinito un ciclo que termina o finito uno que
 * se queda en un punto fijo. Este módulo decide la terminación con aritmética
 * entera exacta y sólo afirma no terminación con un testigo: un ciclo de
 * valores que satisface la guarda.
 *
 * Cada actualización se describe con una envolvente afín: para expresiones
 * monótonas formadas con sumas, productos y cocientes por constantes, Piso y
 * Redondear, `g(v) = k · v + e(v)` con `e(v)` acotado. A partir de un umbral la
 * variable avanza al menos una unidad por iteración; por debajo, la región de
 * enteros es finita y se recorre con exactitud.
 */

export const RoundingMode = Object.freeze({
    FLOOR: "floor",
    NEAREST: "nearest"
});

export const IntegerLoopOutcome = Object.freeze({
    TERMINATES: "terminates",
    NON_TERMINATING: "non-terminating",
    UNDECIDED: "undecided"
});

/** Iteraciones simuladas como máximo antes de abstenerse. */
const SIMULATION_LIMIT = 100000;

/** Tamaño máximo de la región pequeña que se recorre exhaustivamente. */
const REGION_LIMIT = 4096;

/**
 * Describe las actualizaciones exactas de la variable de control, una por
 * cada expresión distinta que asignan los caminos que continúan.
 *
 * @param {object[]} expressions Expresión resuelta de cada camino.
 * @param {string} variable
 * @returns {null | Readonly<{
 *   apply: ((value: number) => number) | null,
 *   updates: ReadonlyArray<ReturnType<typeof describePathUpdate>>
 * }>}
 *   `apply` sólo existe si todos los caminos aplican la misma expresión.
 */
export function createControlUpdateFunction(
    expressions,
    variable
) {
    if (
        !Array.isArray(expressions) ||
        expressions.length === 0 ||
        expressions.some(expression => expression == null)
    ) {
        return null;
    }

    const distinct = [];

    for (const expression of expressions) {
        if (
            !distinct.some(item =>
                areCostExpressionsEquivalent(item, expression)
            )
        ) {
            distinct.push(expression);
        }
    }

    const updates = distinct.map(expression =>
        describePathUpdate(expression, variable)
    );

    if (updates.some(update => update == null)) {
        return null;
    }

    return Object.freeze({
        apply:
            updates.length === 1
                ? updates[0].apply
                : null,
        updates: Object.freeze(updates)
    });
}

/**
 * Evalúa la expresión de la actualización para un valor de la variable con la
 * misma semántica que el runtime (`Piso` = Math.floor, `Redondear` = Math.round).
 * Devuelve `NaN` si la expresión depende de otra cosa.
 */
export function evaluateControlUpdate(
    expression,
    variable,
    value
) {
    switch (expression?.kind) {
        case CostExpressionKind.CONSTANT:
            return expression.value;
        case CostExpressionKind.SYMBOL:
            return expression.name === variable
                ? value
                : Number.NaN;
        case CostExpressionKind.GROUP:
            return evaluateControlUpdate(
                expression.expression,
                variable,
                value
            );
        case CostExpressionKind.SUM:
            return expression.terms.reduce(
                (total, term) =>
                    total +
                    evaluateControlUpdate(term, variable, value),
                0
            );
        case CostExpressionKind.DIFFERENCE:
            return (
                evaluateControlUpdate(expression.left, variable, value) -
                evaluateControlUpdate(expression.right, variable, value)
            );
        case CostExpressionKind.PRODUCT:
            return expression.factors.reduce(
                (total, factor) =>
                    total *
                    evaluateControlUpdate(factor, variable, value),
                1
            );
        case CostExpressionKind.QUOTIENT:
            return (
                evaluateControlUpdate(expression.numerator, variable, value) /
                evaluateControlUpdate(expression.denominator, variable, value)
            );
        case CostExpressionKind.CALL:
            return evaluateCall(expression, variable, value);
        default:
            return Number.NaN;
    }
}

/**
 * Simula el ciclo con aritmética exacta. Una repetición de un valor que
 * satisface la guarda es un testigo de no terminación.
 */
export function simulateIntegerLoop({
    apply,
    guard,
    start,
    limit = SIMULATION_LIMIT
}) {
    const seen = new Set();
    let value = start;
    let iterations = 0;

    while (guard(value)) {
        if (seen.has(value)) {
            return {
                outcome: IntegerLoopOutcome.NON_TERMINATING,
                iterations,
                witness: value
            };
        }

        seen.add(value);
        value = apply(value);
        iterations += 1;

        if (
            !Number.isFinite(value) ||
            iterations > limit
        ) {
            return {
                outcome: IntegerLoopOutcome.UNDECIDED,
                iterations,
                witness: null
            };
        }
    }

    return {
        outcome: IntegerLoopOutcome.TERMINATES,
        iterations,
        witness: null
    };
}

/**
 * Decide la terminación de `mientras v > B` (o `>=`) cuando cada iteración
 * aplica una de las actualizaciones decrecientes descritas.
 *
 * Por encima del umbral T, toda actualización resta al menos una unidad y,
 * desde un valor no negativo, nunca produce uno negativo. Basta recorrer los
 * enteros de la guarda en [0, T).
 *
 * - Una sola actualización: si todos los valores salen, termina; si todos
 *   quedan en un ciclo de la guarda y ningún valor por encima de T puede
 *   saltar fuera de ella, no termina (con testigo).
 * - Varias actualizaciones: termina si ninguna elección de camino puede
 *   repetir un valor dentro de la guarda; en otro caso no se afirma nada.
 *
 * Con un inicio numérico, recorre exactamente desde ese valor y devuelve el
 * camino más largo hasta salir.
 */
export function analyzeRoundedDescent({
    updates,
    guard,
    start = null
}) {
    const thresholds = updates.map(update =>
        update.descentThreshold
    );

    if (thresholds.some(threshold => threshold == null)) {
        return undecided();
    }

    const threshold = Math.max(...thresholds);

    if (updates.length === 1) {
        return decideSingleDescent(
            updates[0].apply,
            threshold,
            guard,
            start
        );
    }

    return decideBranchingDescent(
        updates.map(update => update.apply),
        threshold,
        guard,
        start
    );
}

/**
 * Decide si una actualización creciente avanza sin límite desde un inicio
 * numérico. Por encima del umbral U suma al menos una unidad; por debajo se
 * simula. Un ciclo antes de alcanzar U es un testigo de que la variable nunca
 * llega a un límite suficientemente grande.
 */
export function analyzeRoundedAscent({
    updates,
    start
}) {
    if (
        updates.length !== 1 ||
        updates[0].ascentThreshold == null ||
        !Number.isFinite(start)
    ) {
        return undecided();
    }

    const [{ apply, ascentThreshold: threshold, canonical }] = updates;

    if (canonical && start <= 0) {
        // R(k · v) <= v para v <= 0: la variable nunca crece.
        return {
            outcome: IntegerLoopOutcome.NON_TERMINATING,
            threshold,
            witness: apply(start)
        };
    }

    const result = simulateIntegerLoop({
        apply,
        guard: value => value < threshold,
        start
    });

    if (result.outcome === IntegerLoopOutcome.TERMINATES) {
        return {
            outcome: IntegerLoopOutcome.TERMINATES,
            threshold,
            witness: null
        };
    }

    return result.outcome === IntegerLoopOutcome.NON_TERMINATING
        ? {
            outcome: IntegerLoopOutcome.NON_TERMINATING,
            threshold,
            witness: result.witness
        }
        : undecided(threshold);
}

export function comparisonGuard(operator, bound) {
    switch (operator) {
        case "<":
            return value => value < bound;
        case "<=":
            return value => value <= bound;
        case ">":
            return value => value > bound;
        case ">=":
            return value => value >= bound;
        default:
            return () => false;
    }
}

/**
 * Envolvente afín de una expresión de la variable: `slope · v + e`, con
 * `low <= e <= high`. `monotone` indica que la expresión no decrece al crecer
 * la variable e `integerValued`, que produce enteros para entradas enteras.
 */
export function affineEnvelope(expression, variable) {
    switch (expression?.kind) {
        case CostExpressionKind.SYMBOL:
            return expression.name === variable
                ? envelope(1, 0, 0, true, true)
                : null;
        case CostExpressionKind.CONSTANT:
            return envelope(
                0,
                expression.value,
                expression.value,
                true,
                Number.isInteger(expression.value)
            );
        case CostExpressionKind.GROUP:
            return affineEnvelope(expression.expression, variable);
        case CostExpressionKind.SUM: {
            const parts = expression.terms.map(term =>
                affineEnvelope(term, variable)
            );

            return parts.some(part => part == null)
                ? null
                : parts.reduce((total, part) =>
                    envelope(
                        total.slope + part.slope,
                        total.low + part.low,
                        total.high + part.high,
                        total.monotone && part.monotone,
                        total.integerValued && part.integerValued
                    )
                );
        }
        case CostExpressionKind.DIFFERENCE: {
            const left = affineEnvelope(expression.left, variable);
            const right = affineEnvelope(expression.right, variable);

            return left == null || right == null
                ? null
                : envelope(
                    left.slope - right.slope,
                    left.low - right.high,
                    left.high - right.low,
                    left.monotone && right.slope === 0,
                    left.integerValued && right.integerValued
                );
        }
        case CostExpressionKind.PRODUCT: {
            const parts = expression.factors.map(factor =>
                affineEnvelope(factor, variable)
            );

            if (parts.some(part => part == null)) {
                return null;
            }

            const variables = parts.filter(part =>
                part.slope !== 0 || part.low !== part.high
            );

            if (variables.length > 1) {
                return null;
            }

            const constant = parts
                .filter(part => !variables.includes(part))
                .reduce((total, part) => total * part.low, 1);
            const base = variables[0] ?? envelope(0, 1, 1, true, true);

            return scaleEnvelope(
                base,
                constant,
                Number.isInteger(constant)
            );
        }
        case CostExpressionKind.QUOTIENT: {
            const numerator = affineEnvelope(expression.numerator, variable);
            const denominator = affineEnvelope(expression.denominator, variable);

            return numerator == null ||
                denominator == null ||
                denominator.slope !== 0 ||
                denominator.low !== denominator.high ||
                denominator.low === 0
                ? null
                : scaleEnvelope(
                    numerator,
                    1 / denominator.low,
                    false
                );
        }
        case CostExpressionKind.CALL: {
            const effect =
                getStandardLibraryDefinition(expression.name)
                    ?.symbolicEffect;
            const inner =
                expression.args?.length === 1
                    ? affineEnvelope(expression.args[0], variable)
                    : null;

            if (
                inner == null ||
                effect?.kind !== StandardLibrarySymbolicEffect.ROUNDING
            ) {
                return null;
            }

            // Piso(y) está en (y - 1, y]; Redondear(y), en [y - 1/2, y + 1/2].
            return effect.direction === "floor"
                ? envelope(inner.slope, inner.low - 1, inner.high, inner.monotone, true)
                : envelope(inner.slope, inner.low - 0.5, inner.high + 0.5, inner.monotone, true);
        }
        default:
            return null;
    }
}

function describePathUpdate(expression, variable) {
    const apply = value =>
        evaluateControlUpdate(expression, variable, value);

    if (!Number.isFinite(apply(7))) {
        return null;
    }

    const bounds = affineEnvelope(expression, variable);
    const canonical = canonicalRounding(expression, variable);

    return Object.freeze({
        expression,
        apply,
        envelope: bounds,
        canonical: canonical != null,
        descentThreshold: descentThreshold(bounds, canonical, apply),
        ascentThreshold: ascentThreshold(bounds, canonical)
    });
}

/**
 * Umbral T a partir del cual g(v) <= v - 1 y g(v) >= 0 para todo entero.
 */
function descentThreshold(bounds, canonical, apply) {
    if (
        bounds == null ||
        !bounds.monotone ||
        !bounds.integerValued ||
        !(bounds.slope > 0 && bounds.slope < 1) ||
        !(apply(0) >= 0)
    ) {
        return null;
    }

    const threshold =
        canonical?.mode === RoundingMode.FLOOR
            // Piso(k · v) < v para todo v >= 1.
            ? 1
            : canonical?.mode === RoundingMode.NEAREST
                // Redondear(k · v) <= v - 1 si v > 1/2 / (1 - k).
                ? Math.floor(0.5 / (1 - bounds.slope)) + 1
                : Math.max(
                    1,
                    Math.floor((bounds.high + 1) / (1 - bounds.slope)) + 1
                );

    return threshold > REGION_LIMIT ? null : threshold;
}

/**
 * Umbral U a partir del cual g(v) >= v + 1 para todo entero.
 */
function ascentThreshold(bounds, canonical) {
    if (
        bounds == null ||
        !bounds.monotone ||
        !bounds.integerValued ||
        !(bounds.slope > 1)
    ) {
        return null;
    }

    const excess = bounds.slope - 1;
    const threshold = Math.max(
        1,
        Math.ceil(
            canonical?.mode === RoundingMode.FLOOR
                ? 1 / excess
                : canonical?.mode === RoundingMode.NEAREST
                    ? 0.5 / excess
                    : (1 - bounds.low) / excess
        )
    );

    return threshold > REGION_LIMIT ? null : threshold;
}

function decideSingleDescent(apply, threshold, guard, start) {
    if (start != null) {
        const simulation = simulateIntegerLoop({
            apply,
            guard,
            start
        });

        return {
            ...simulation,
            threshold,
            longestPath: simulation.iterations
        };
    }

    const results = [];

    for (let value = 0; value < threshold; value += 1) {
        if (guard(value)) {
            results.push(
                simulateIntegerLoop({
                    apply,
                    guard,
                    start: value
                })
            );
        }
    }

    if (
        results.every(result =>
            result.outcome === IntegerLoopOutcome.TERMINATES
        )
    ) {
        return {
            outcome: IntegerLoopOutcome.TERMINATES,
            threshold,
            witness: null
        };
    }

    if (
        results.every(result =>
            result.outcome === IntegerLoopOutcome.NON_TERMINATING
        ) &&
        guard(apply(threshold))
    ) {
        return {
            outcome: IntegerLoopOutcome.NON_TERMINATING,
            threshold,
            witness: results[0].witness
        };
    }

    return undecided(threshold);
}

function decideBranchingDescent(functions, threshold, guard, start) {
    const longest = new Map();
    const active = new Set();
    let cyclic = false;
    const visit = value => {
        if (!guard(value)) {
            return 0;
        }

        if (longest.has(value)) {
            return longest.get(value);
        }

        if (active.has(value) || active.size > SIMULATION_LIMIT) {
            cyclic = true;
            return 0;
        }

        active.add(value);

        const steps = 1 + Math.max(
            ...functions.map(apply => visit(apply(value)))
        );

        active.delete(value);
        longest.set(value, steps);

        return steps;
    };

    if (start != null) {
        const steps = visit(start);

        return cyclic
            ? undecided(threshold)
            : {
                outcome: IntegerLoopOutcome.TERMINATES,
                threshold,
                witness: null,
                longestPath: steps
            };
    }

    for (let value = 0; value < threshold; value += 1) {
        visit(value);
    }

    return cyclic
        ? undecided(threshold)
        : {
            outcome: IntegerLoopOutcome.TERMINATES,
            threshold,
            witness: null
        };
}

function envelope(slope, low, high, monotone, integerValued) {
    return {
        slope,
        low,
        high,
        monotone,
        integerValued
    };
}

function scaleEnvelope(base, factor, integerFactor) {
    return factor >= 0
        ? envelope(
            base.slope * factor,
            base.low * factor,
            base.high * factor,
            base.monotone,
            base.integerValued && integerFactor
        )
        : envelope(
            base.slope * factor,
            base.high * factor,
            base.low * factor,
            base.monotone && base.slope === 0,
            base.integerValued && integerFactor
        );
}

function undecided(threshold = null) {
    return {
        outcome: IntegerLoopOutcome.UNDECIDED,
        threshold,
        witness: null
    };
}

function evaluateCall(expression, variable, value) {
    if (expression.args?.length !== 1) {
        return Number.NaN;
    }

    const effect =
        getStandardLibraryDefinition(expression.name)
            ?.symbolicEffect;
    const argument = evaluateControlUpdate(
        expression.args[0],
        variable,
        value
    );

    if (effect?.kind === StandardLibrarySymbolicEffect.ROUNDING) {
        return effect.direction === "floor"
            ? Math.floor(argument)
            : Math.round(argument);
    }

    if (effect?.kind === StandardLibrarySymbolicEffect.ABSOLUTE) {
        return Math.abs(argument);
    }

    return Number.NaN;
}

/**
 * Forma canónica `R(k · v)`: un único redondeo exterior de un múltiplo de la
 * variable. Admite umbrales exactos más finos que la envolvente general.
 */
function canonicalRounding(expression, variable) {
    let call = expression;

    while (call?.kind === CostExpressionKind.GROUP) {
        call = call.expression;
    }

    if (
        call?.kind !== CostExpressionKind.CALL ||
        call.args?.length !== 1
    ) {
        return null;
    }

    const effect =
        getStandardLibraryDefinition(call.name)
            ?.symbolicEffect;
    const inner = affineEnvelope(call.args[0], variable);

    if (
        effect?.kind !== StandardLibrarySymbolicEffect.ROUNDING ||
        inner == null ||
        inner.low !== 0 ||
        inner.high !== 0 ||
        !(inner.slope > 0)
    ) {
        return null;
    }

    return {
        mode:
            effect.direction === "floor"
                ? RoundingMode.FLOOR
                : RoundingMode.NEAREST,
        scale: inner.slope
    };
}
