import {
    addAffine,
    affineKey,
    constantAffine,
    isConstant,
    scaleAffine,
    subtractAffine,
    symbolAffine
} from "../algebra/AffineForm.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { exact, isExact, PRE } from "./LoopPathExecution.js";

/** Cotas del número de vueltas a partir de las holguras que cada una reduce. */

/**
 * Valor de una variable al salir del ciclo: `salida(id, desde, hasta)`. Las
 * cotas valen para cualquier ejecución que termine normalmente; el
 * clasificador asintótico las usa para eliminar el valor (ver
 * `ExitValueElimination.js`).
 */
export function exitValueExpression(id, low, high) {
    return Cost.call(InternalCall.EXIT_VALUE, [Cost.symbol(id), low, high]);
}

/**
 * Para cada variable que sólo avanza (de 0 a d por vuelta) y que una guarda
 * acota por arriba con algo que el ciclo no cambia: al salir vale entre su
 * valor inicial y esa cota más d - 1.
 */
export function exitValueBounds(node, measures, continuing, pathContexts, toCost) {
    const values = new Map();
    const changed = new Set(continuing.flatMap(path => [...path.state.keys()]));
    const location = node.location ?? {};

    for (const variable of changed) {
        const pre = symbolAffine(PRE + variable);
        let step = 0;
        const advances = continuing.every((path, index) => {
            const value = path.state.get(variable) ?? exact(pre);

            if (value.lo == null || value.hi == null) {
                return false;
            }

            const context = pathContexts[index];

            if (context.decide(">=", subtractAffine(value.lo, pre)) !== true) {
                return false;
            }

            for (const candidate of [0, 1, 2, 3]) {
                if (
                    context.decide(
                        "<=",
                        subtractAffine(value.hi, addAffine(pre, constantAffine(candidate)))
                    ) === true
                ) {
                    step = Math.max(step, candidate);
                    return true;
                }
            }

            return false;
        });

        if (!advances || step === 0) {
            continue;
        }

        for (const { measure } of measures) {
            const coefficient = measure.coefficients[PRE + variable];

            if (coefficient !== -1) {
                continue;
            }

            // m = R - v ≥ 1 mientras corre ⇒ v ≤ R - 1, y una vuelta suma a
            // lo más `step`.
            const rest = addAffine(measure, pre);

            if (
                Object.keys(rest.coefficients).some(name =>
                    changed.has(name.slice(PRE.length))
                )
            ) {
                continue;
            }

            const low = toCost(pre);
            const high = toCost(addAffine(rest, constantAffine(step - 1)));

            if (low == null || high == null) {
                continue;
            }

            values.set(
                variable,
                exitValueExpression(
                    `${variable}@${location.startLine ?? 0}:${location.startColumn ?? 0}`,
                    low,
                    high
                )
            );
            break;
        }
    }

    return values;
}

/**
 * Una suma de variables con valor de salida que sube exactamente 1 en cada
 * camino que continúa: las vueltas son su valor final menos el inicial.
 */
export function exactCounter(continuing, exitValues, entryValue) {
    const variables = [...exitValues.keys()];

    for (let mask = 1; mask < 1 << variables.length; mask++) {
        const chosen = variables.filter((_, index) => mask & (1 << index));
        const counts = continuing.every(path => {
            let total = 0;

            for (const variable of chosen) {
                const pre = symbolAffine(PRE + variable);
                const value = path.state.get(variable) ?? exact(pre);

                if (
                    value?.lo == null ||
                    value.hi == null ||
                    !isExact(value)
                ) {
                    return false;
                }

                const change = subtractAffine(value.lo, pre);

                if (!isConstant(change)) {
                    return false;
                }

                total += change.constant;
            }

            return total === 1;
        });

        if (!counts) {
            continue;
        }

        const starts = chosen.map(entryValue);

        if (starts.includes(null)) {
            continue;
        }

        return simplifyCostExpression(
            Cost.sum([
                ...chosen.map(variable => exitValues.get(variable)),
                ...starts.map(start =>
                    Cost.product([Cost.constant(-1), start])
                )
            ])
        );
    }

    return null;
}

/**
 * Iteraciones mínimas bajo un conjunto de caminos factibles: el ciclo sigue
 * mientras ninguna holgura se agote, y cada una baja a lo más lo que permiten
 * sus caminos. Devuelve una expresión de costo o `null` si no hay cota.
 */
export function lowerIterations(ranking, feasible) {
    let lowest = null;

    for (const atom of ranking.atoms) {
        const steps = atom.progress.filter((_, index) => feasible[index]);

        if (steps.length === 0) {
            return null;
        }

        if (steps.every(step => step.kind === "nondecreasing")) {
            continue;
        }

        let estimate = null;

        if (steps.every(step =>
            step.kind === "nondecreasing" || step.kind === "additive"
        )) {
            const drop = Math.max(
                ...steps.map(step => step.kind === "additive" ? step.drop : 0)
            );

            estimate = drop === 1
                ? atom.initial
                : Cost.product([Cost.constant(1 / drop), atom.initial]);
        } else if (steps.every(step => step.kind !== "unbounded")) {
            const slack = Math.max(
                ...steps.map(step => step.kind === "halving" ? step.slack : 0)
            );

            // Con m' ≥ m/2 - c la holgura sigue en al menos 1 durante
            // log₂(m₀/(1 + 2c)) ≥ log₂(m₀ + 1) - 1 - log₂(1 + 2c) vueltas.
            // Se usa el mismo argumento que la cota superior.
            estimate = Cost.sum([
                Cost.logarithm(
                    Cost.sum([atom.initial, Cost.constant(1)]),
                    Cost.constant(2)
                ),
                Cost.constant(-1 - Math.log2(1 + 2 * slack))
            ]);
        } else {
            return null;
        }

        lowest = lowest == null
            ? estimate
            : Cost.minimum([lowest, estimate]);
    }

    return lowest == null
        ? null
        : Cost.maximum([Cost.constant(0), lowest]);
}

// El analizador estructural usa el paso más lento para el techo. El
// mayor avance de cualquier rama da un piso independiente: sin una
// salida temprana deben consumirse al menos |límite - inicio| unidades.
export function lowerAdditiveIterations(analysis) {
    const { transition, updates, pathAnalysis } = analysis;
    if (transition?.kind !== "loop-transition" || analysis.guard || analysis.counting ||
        transition.relational || transition.nonlinear || updates.length < 2 ||
        pathAnalysis?.hasEarlyExit || pathAnalysis?.unknownPaths || pathAnalysis?.overflow ||
        pathAnalysis?.continuingPaths !== updates.length) return null;

    const { start, bound, condition: { operator } } = transition;
    if (!["<", "<=", ">", ">="].includes(operator)) return null;
    const ascending = operator.startsWith("<");
    if (!updates.every(update =>
        update.progression === "additive" && !update.rounded && !update.absolute &&
        Number.isSafeInteger(update.amount) && (ascending ? update.amount > 0 : update.amount < 0)
    )) return null;
    const max = Math.max(...updates.map(update => Math.abs(update.amount)));
    const distance = ascending ? Cost.difference(bound, start) : Cost.difference(start, bound);
    return simplifyCostExpression(Cost.maximum([
        Cost.constant(0),
        Cost.product([Cost.constant(1 / max), distance])
    ]));
}

export function upperIterations(bound, toCost, entryValue) {
    if (bound.kind === "stepped") {
        const initial = toCost(bound.measure);
        const step = toCost(bound.step);

        return initial == null || step == null
            ? null
            : Cost.maximum([
                Cost.constant(0),
                Cost.call(InternalCall.CEILING, [Cost.quotient(initial, step)])
            ]);
    }

    if (bound.kind === "geometric") {
        // g = v + k crece de g₀ a lo más hasta la cota G: ⌈log₂(G/g₀ + 1)⌉.
        const limit = toCost(bound.measure);
        const start = entryValue(bound.variable);

        if (limit == null || start == null) {
            return null;
        }

        const initial = start.kind === "constant"
            ? Cost.constant(start.value + bound.offset)
            : Cost.sum([start, Cost.constant(bound.offset)]);

        if (initial.kind === "constant" && initial.value < 1) {
            return null;
        }

        const ratio = initial.kind === "constant"
            ? (initial.value === 1
                ? limit
                : Cost.product([Cost.constant(1 / initial.value), limit]))
            : Cost.quotient(limit, initial);

        return Cost.maximum([
            Cost.constant(0),
            Cost.call(InternalCall.CEILING, [
                Cost.logarithm(
                    Cost.sum([ratio, Cost.constant(1)]),
                    Cost.constant(2)
                )
            ])
        ]);
    }

    if (bound.kind === "additive") {
        const initial = toCost(bound.measure);

        return initial == null
            ? null
            : Cost.maximum([Cost.constant(0), initial]);
    }

    const initial = toCost(bound.measure);

    return initial == null
        ? null
        : Cost.maximum([
            Cost.constant(0),
            Cost.call(InternalCall.CEILING, [
                Cost.logarithm(
                    Cost.sum([
                        bound.composition ? Cost.maximum([Cost.constant(0), initial]) : initial,
                        Cost.constant(1)
                    ]),
                    Cost.constant(2)
                )
            ])
        ]);
}

/**
 * Cada camino cambia la medida exactamente en `-d`, con `d` igual en todos
 * los caminos, sin variables que el ciclo cambie y al menos 1. Devuelve `d`
 * cuando no es una constante 1 (ese caso es la progresión aditiva común).
 */
export function steppedDecrease(candidate, after, pathContexts, changedNames) {
    let step = null;

    for (const value of after) {
        if (!isExact(value)) {
            return null;
        }

        const change = scaleAffine(subtractAffine(value.hi, candidate), -1);

        if (step == null) {
            step = change;
        } else if (affineKey(step) !== affineKey(change)) {
            return null;
        }
    }

    if (
        step == null ||
        Object.keys(step.coefficients).some(name =>
            changedNames.has(name.slice(PRE.length))
        ) ||
        (isConstant(step) && step.constant <= 1)
    ) {
        return null;
    }

    return pathContexts.every(context =>
        context.decide(">=", addAffine(step, constantAffine(-1))) === true
    )
        ? step
        : null;
}

/**
 * `v ≥ a` y `v ≤ b` para los símbolos de la guarda que el ciclo no cambia y
 * cuyo intervalo se conoce a la entrada.
 */
export function invariantBounds(affines, changedNames, entryInterval) {
    const names = new Set(
        affines.flatMap(affine =>
            Object.keys(affine.coefficients)
                .filter(name => name.startsWith(PRE))
                .map(name => name.slice(PRE.length))
        )
    );
    const facts = [];

    for (const name of names) {
        if (changedNames.has(name)) {
            continue;
        }

        const interval = entryInterval(name);
        const symbol = symbolAffine(PRE + name);

        if (Number.isFinite(interval?.lower)) {
            facts.push({
                affine: addAffine(symbol, constantAffine(-interval.lower)),
                strict: false
            });
        }

        if (Number.isFinite(interval?.upper)) {
            facts.push({
                affine: subtractAffine(constantAffine(interval.upper), symbol),
                strict: false
            });
        }
    }

    return facts;
}

/**
 * `v + k` al menos se duplica en todo camino que continúa y alguna guarda
 * acota `v` por arriba con una expresión que el ciclo no cambia: la medida es
 * esa cota (con `v + k ≥ 1` al empezar, las vueltas son a lo más
 * `⌈log₂(cota + 1)⌉`).
 */
export function geometricBound(measures, continuing, pathContexts) {
    const variables = new Set(
        continuing.flatMap(path => [...path.state.keys()])
    );

    for (const variable of variables) {
        const pre = symbolAffine(PRE + variable);

        // El mayor desplazamiento admite más valores de entrada.
        for (const offset of [2, 1, 0]) {
            // Inducción: si v + k ≥ 1 al empezar la vuelta y se duplica,
            // sigue siendo al menos 1. La entrada se comprueba aparte.
            const grows = continuing.every((path, index) => {
                const value = path.state.get(variable);

                return value?.lo != null &&
                    pathContexts[index]
                        .withInequalities([{
                            affine: addAffine(pre, constantAffine(offset - 1)),
                            strict: false
                        }])
                        .decide(
                            ">=",
                            subtractAffine(
                                addAffine(value.lo, constantAffine(offset)),
                                scaleAffine(addAffine(pre, constantAffine(offset)), 2)
                            )
                        ) === true;
            });

            if (!grows) {
                continue;
            }

            for (const { measure } of measures) {
                const coefficient = measure.coefficients[PRE + variable];

                if (!(coefficient < 0)) {
                    continue;
                }

                // m = R + c·v ≥ 1 con c < 0 ⇒ v + k ≤ (R - 1)/|c| + k.
                const rest = subtractAffine(measure, scaleAffine(pre, coefficient));
                const changed = Object.keys(rest.coefficients).some(name =>
                    continuing.some(path =>
                        path.state.has(name.slice(PRE.length))
                    )
                );

                if (changed) {
                    continue;
                }

                return {
                    kind: "geometric",
                    variable,
                    offset,
                    measure: addAffine(
                        scaleAffine(
                            addAffine(rest, constantAffine(-1)),
                            1 / -coefficient
                        ),
                        constantAffine(offset)
                    )
                };
            }
        }
    }

    return null;
}
