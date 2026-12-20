import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { EXIT_VALUE_CALL } from "../asymptotic/ExitValueElimination.js";
import { composedBound, transitionContext } from "./CompositeTransitions.js";
import { collectWrittenNames } from "./LoopControlVariables.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import {
    addAffine,
    isConstant,
    lengthSymbol,
    scaleAffine,
    subtractAffine,
    symbolAffine,
    toAffine
} from "../scenario/FactContext.js";
import { StandardFunctionName as S, isLengthSymbol } from "../../standard-library/LibraryNames.js";

/**
 * Funciones de rango para ciclos `mientras` con varios caminos.
 *
 * Cada camino del cuerpo se ejecuta simbólicamente: el valor de cada
 * variable es un intervalo de expresiones afines en los valores al inicio de
 * la vuelta (`Piso` se aproxima por abajo con su error de redondeo). Las
 * medidas candidatas salen de la guarda: para cada átomo afín `a < b`, la
 * holgura `b - a` (que vale al menos 1 mientras el átomo se cumple, si los
 * valores son enteros), la suma de todas las holguras y, para variables que
 * crecen geométricamente hacia una cota, `v + k`.
 *
 * Una medida acota las iteraciones si decrece en todo camino que continúa:
 *
 * - aditiva: baja al menos 1 por vuelta ⇒ a lo más `M₀` vueltas;
 * - por mitades: queda en a lo más la mitad ⇒ a lo más `⌈log₂(M₀ + 1)⌉`;
 * - geométrica: `v + k` al menos se duplica sin pasar de la cota ⇒
 *   a lo más `⌈log₂(B + 1)⌉` vueltas.
 *
 * Además, por átomo y por camino se registra cuánto puede bajar su holgura
 * como máximo. Con eso, un oráculo que descarta caminos (por ejemplo, el que
 * nunca encuentra el valor buscado) obtiene una cota inferior: el ciclo no
 * puede terminar antes de que alguna holgura se agote.
 */
const MAX_PATHS = 64;
const PRE = "^";

export function analyzeRankingLoop(node, entryValue, entryInterval = () => null, entryTruth = () => null) {
    if (node?.type !== NodeTypes.WHILE_STATEMENT) {
        return null;
    }

    const atoms = conjunctionAtoms(node.condition);
    const measures = [];
    const dataAtoms = [];
    const resized = writtenArrays(node.body);

    for (const atom of atoms) {
        const measure = atomMeasure(atom);

        if (
            measure == null ||
            Object.keys(measure.coefficients).some(name =>
                [...resized].some(array => name === lengthSymbol(array))
            )
        ) {
            dataAtoms.push(atom);
        } else {
            measures.push({ atom, measure });
        }
    }

    if (measures.length === 0) {
        return null;
    }

    const execution = executePaths(node.body?.statements ?? []);

    if (execution == null) {
        return null;
    }

    const continuing = execution.filter(path => path.outcome === "continue");

    if (continuing.length === 0) {
        return null;
    }

    const changedNames = new Set(
        continuing.flatMap(path => [...path.state.keys()])
    );
    const guardFacts = [
        ...measures.map(({ measure }) => ({
            affine: addAffine(measure, constant(-1)),
            strict: false
        })),
        // Cotas conocidas de las variables que el ciclo no cambia (por
        // ejemplo, el índice de un `para` externo).
        ...invariantBounds(
            [
                ...measures.map(({ measure }) => measure),
                ...continuing.flatMap(path =>
                    [...path.state.values()].flatMap(value =>
                        [value.lo, value.hi].filter(Boolean)
                    )
                )
            ],
            changedNames,
            entryInterval
        )
    ];
    const pathContexts = continuing.map(path => transitionContext(guardFacts, path));
    const candidates = [
        ...measures.map(({ measure }) => measure),
        ...(measures.length > 1
            ? [measures.map(({ measure }) => measure).reduce(addAffine)]
            : [])
    ];
    let bound = null;

    for (const candidate of candidates) {
        const after = continuing.map(path => postValue(candidate, path.state));

        if (after.some(value => value?.hi == null)) {
            continue;
        }

        const halves = after.every((value, index) =>
            pathContexts[index].decide(
                "<=",
                subtractAffine(value.hi, scaleAffine(candidate, 1 / 2))
            ) === true
        );
        const decreases = halves || after.every((value, index) =>
            pathContexts[index].decide(
                "<=",
                addAffine(subtractAffine(value.hi, candidate), constant(1))
            ) === true
        );

        if (halves) {
            bound = { kind: "halving", measure: candidate };
            break;
        }

        const stepped = steppedDecrease(
            candidate,
            after,
            pathContexts,
            changedNames
        );

        if (
            stepped != null &&
            (bound == null || bound.kind === "additive")
        ) {
            bound = {
                kind: "stepped",
                measure: candidate,
                step: stepped,
                exact:
                    measures.length === 1 &&
                    after.every(isExact) &&
                    !execution.some(path => path.outcome === "return")
            };
            continue;
        }

        if (decreases && bound == null) {
            bound = { kind: "additive", measure: candidate };
        }
    }

    if (bound?.kind !== "halving" && bound?.kind !== "stepped") {
        const geometric = geometricBound(measures, continuing, pathContexts);

        if (geometric != null) {
            bound = geometric;
        }
    }

    if (bound == null && composable(node, changedNames) &&
        measures.every(({ measure }) => integralMeasure(measure, entryValue))) {
        bound = composedBound({
            candidates, continuing, contexts: pathContexts, guardFacts, postValue,
            advance: prefix => executePaths(node.body.statements, {
                ...prefix,
                facts: [
                    ...prefix.facts,
                    ...conditionFacts(node.condition, true, prefix.state)
                ]
            })
        });
    }

    if (bound == null) {
        return null;
    }

    const toCost = affine => affineToCost(affine, entryValue);
    const iterations = upperIterations(bound, toCost, entryValue);

    if (iterations == null) {
        return null;
    }

    const hasExit = execution.some(path => path.outcome === "return");
    const exitValues = hasExit || bound.composition
        ? new Map()
        : exitValueBounds(node, measures, continuing, pathContexts, toCost);
    const counter = hasExit || bound.exact || bound.composition
        ? null
        : exactCounter(continuing, exitValues, entryValue);

    return Object.freeze({
        kind: bound.kind,
        composition: bound.composition ?? null,
        iterations: bound.composition
            ? Cost.product([Cost.constant(bound.composition.steps), iterations])
            : counter ?? iterations,
        // Con un contador exacto, las vueltas son su avance total, expresado
        // con los valores de salida. Un paso exacto da ⌈M₀/d⌉ vueltas.
        exact: counter != null || bound.exact === true,
        exitValues,
        hasExit,
        dataAtoms: Object.freeze(dataAtoms),
        flags: Object.freeze(dataAtoms.map(atom =>
            bound.composition ? guardFlag(atom, continuing, entryTruth) : null
        )),
        atoms: Object.freeze(
            measures.map(({ atom, measure }) => Object.freeze({
                atom,
                initial: toCost(measure),
                // Cota inferior de la holgura después de cada camino.
                progress: Object.freeze(
                    continuing.map((path, index) =>
                        atomProgress(
                            measure,
                            postValue(measure, path.state),
                            pathContexts[index]
                        )
                    )
                )
            }))
        ),
        paths: Object.freeze(
            continuing.map(path => Object.freeze({
                conditions: Object.freeze(path.conditions)
            }))
        ),
        exitPaths: Object.freeze(
            execution
                .filter(path => path.outcome === "return")
                .map(path => Object.freeze({
                    conditions: Object.freeze(path.conditions)
                }))
        ),
        assumptions: Object.freeze([
            "Las magnitudes de la función de rango toman valores enteros.",
            bound.composition?.evidence ?? (bound.kind === "additive"
                ? "Cada vuelta reduce en al menos 1 la medida de la guarda."
                : bound.kind === "halving"
                    ? "Cada vuelta deja la medida de la guarda en a lo más la mitad."
                    : bound.kind === "stepped"
                        ? "Cada vuelta reduce la holgura en el mismo paso positivo."
                        : "Cada vuelta al menos duplica la variable que se acerca a la cota.")
        ])
    });
}

/**
 * Valor de una variable al salir del ciclo: `salida(id, desde, hasta)`. Las
 * cotas valen para cualquier ejecución que termine normalmente; el
 * clasificador asintótico las usa para eliminar el valor (ver
 * `ExitValueElimination.js`).
 */
export function exitValueExpression(id, low, high) {
    return Cost.call(EXIT_VALUE_CALL, [Cost.symbol(id), low, high]);
}

/**
 * Para cada variable que sólo avanza (de 0 a d por vuelta) y que una guarda
 * acota por arriba con algo que el ciclo no cambia: al salir vale entre su
 * valor inicial y esa cota más d - 1.
 */
function exitValueBounds(node, measures, continuing, pathContexts, toCost) {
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
                        subtractAffine(value.hi, addAffine(pre, constant(candidate)))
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
            const rest = {
                coefficients: { ...measure.coefficients },
                constant: measure.constant
            };

            delete rest.coefficients[PRE + variable];

            if (
                Object.keys(rest.coefficients).some(name =>
                    changed.has(name.slice(PRE.length))
                )
            ) {
                continue;
            }

            const low = toCost(pre);
            const high = toCost(addAffine(rest, constant(step - 1)));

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
function exactCounter(continuing, exitValues, entryValue) {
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

function upperIterations(bound, toCost, entryValue) {
    if (bound.kind === "stepped") {
        const initial = toCost(bound.measure);
        const step = toCost(bound.step);

        return initial == null || step == null
            ? null
            : Cost.maximum([
                Cost.constant(0),
                Cost.call("ceil", [Cost.quotient(initial, step)])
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
            Cost.call("ceil", [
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
            Cost.call("ceil", [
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
function steppedDecrease(candidate, after, pathContexts, changedNames) {
    let step = null;

    for (const value of after) {
        if (!isExact(value)) {
            return null;
        }

        const change = scaleAffine(subtractAffine(value.hi, candidate), -1);

        if (step == null) {
            step = change;
        } else if (JSON.stringify(normalizeAffine(step)) !== JSON.stringify(normalizeAffine(change))) {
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
        context.decide(">=", addAffine(step, constant(-1))) === true
    )
        ? step
        : null;
}

function normalizeAffine(affine) {
    return {
        coefficients: Object.fromEntries(
            Object.entries(affine.coefficients)
                .filter(([, value]) => value !== 0)
                .sort(([left], [right]) => left.localeCompare(right))
        ),
        constant: affine.constant
    };
}

/**
 * `v ≥ a` y `v ≤ b` para los símbolos de la guarda que el ciclo no cambia y
 * cuyo intervalo se conoce a la entrada.
 */
function invariantBounds(affines, changedNames, entryInterval) {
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
                affine: addAffine(symbol, constant(-interval.lower)),
                strict: false
            });
        }

        if (Number.isFinite(interval?.upper)) {
            facts.push({
                affine: subtractAffine(constant(interval.upper), symbol),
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
function geometricBound(measures, continuing, pathContexts) {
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
                            affine: addAffine(pre, constant(offset - 1)),
                            strict: false
                        }])
                        .decide(
                            ">=",
                            subtractAffine(
                                addAffine(value.lo, constant(offset)),
                                scaleAffine(addAffine(pre, constant(offset)), 2)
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
                const rest = { ...measure, coefficients: { ...measure.coefficients } };

                delete rest.coefficients[PRE + variable];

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
                            addAffine(rest, constant(-1)),
                            1 / -coefficient
                        ),
                        constant(offset)
                    )
                };
            }
        }
    }

    return null;
}

function atomProgress(measure, after, context) {
    if (after?.lo == null) {
        return { kind: "unbounded" };
    }

    const change = subtractAffine(after.lo, measure);

    if (context.decide(">=", change) === true) {
        return { kind: "nondecreasing" };
    }

    for (const drop of [1, 2, 3, 4]) {
        if (context.decide(">=", addAffine(change, constant(drop))) === true) {
            return { kind: "additive", drop };
        }
    }

    for (const slack of [0, 0.5, 1, 2]) {
        if (
            context.decide(
                ">=",
                addAffine(
                    subtractAffine(after.lo, scaleAffine(measure, 1 / 2)),
                    constant(slack)
                )
            ) === true
        ) {
            return { kind: "halving", slack };
        }
    }

    return { kind: "unbounded" };
}

/**
 * Holgura de un átomo afín: vale al menos 1 exactamente cuando el átomo se
 * cumple (con valores enteros).
 */
function atomMeasure(atom) {
    let node = atom;

    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }

    if (node?.type !== NodeTypes.BINARY_EXPRESSION) {
        return null;
    }

    const left = preAffine(node.left);
    const right = preAffine(node.right);

    if (left == null || right == null) {
        return null;
    }

    switch (node.operator) {
        case "<":
            return subtractAffine(right, left);
        case "<=":
            return addAffine(subtractAffine(right, left), constant(1));
        case ">":
            return subtractAffine(left, right);
        case ">=":
            return addAffine(subtractAffine(left, right), constant(1));
        default:
            return null;
    }
}

function preAffine(node) {
    const affine = toAffine(node);

    if (affine == null || isConstant(affine)) {
        return affine;
    }

    return {
        coefficients: Object.fromEntries(
            Object.entries(affine.coefficients).map(([name, value]) => [
                isLengthSymbol(name) ? name : PRE + name,
                value
            ])
        ),
        constant: affine.constant
    };
}

function affineToCost(affine, entryValue) {
    const terms = [];
    let total = affine.constant;

    for (const [name, coefficient] of Object.entries(affine.coefficients)) {
        const value = name.startsWith(PRE)
            ? entryValue(name.slice(PRE.length))
            : entryValue(name);

        if (value == null) {
            return null;
        }

        if (value.kind === "constant") {
            total += coefficient * value.value;
            continue;
        }

        terms.push(
            coefficient === 1
                ? value
                : Cost.product([Cost.constant(coefficient), value])
        );
    }

    if (total !== 0 || terms.length === 0) {
        terms.push(Cost.constant(total));
    }

    return simplifyCostExpression(
        terms.length === 1 ? terms[0] : Cost.sum(terms)
    );
}

// ---------------------------------------------------------------------
// Ejecución simbólica de los caminos del cuerpo
// ---------------------------------------------------------------------

function executePaths(statements, initial = null) {
    let paths = [initial ?? {
        state: new Map(),
        conditions: [],
        facts: [],
        outcome: "continue"
    }];

    for (const statement of statements) {
        const next = [];

        for (const path of paths) {
            if (path.outcome !== "continue") {
                next.push(path);
                continue;
            }

            const result = executeStatement(statement, path);

            if (result == null) {
                return null;
            }

            next.push(...result);
        }

        if (next.length > MAX_PATHS) {
            return null;
        }

        paths = next;
    }

    return paths;
}

function executeStatement(statement, path) {
    switch (statement?.type) {
        case NodeTypes.RETURN_STATEMENT:
            return [{ ...path, outcome: "return" }];
        case NodeTypes.ASSIGNMENT: {
            if (statement.left?.type !== NodeTypes.IDENTIFIER) {
                return [path];
            }

            const state = new Map(path.state);

            // Las medidas suponen valores enteros: una división real o un
            // literal fraccionario deja la variable sin valor conocido.
            state.set(
                statement.left.name,
                isIntegral(statement.right)
                    ? evaluate(statement.right, path.state) ?? UNKNOWN
                    : UNKNOWN
            );

            return [{ ...path, state }];
        }
        case NodeTypes.IF_STATEMENT:
            return branchPaths(statement, path);
        case NodeTypes.READ_STATEMENT: {
            const state = new Map(path.state);

            for (const target of statement.identifiers ?? statement.targets ?? []) {
                if (target?.type === NodeTypes.IDENTIFIER) {
                    state.set(target.name, UNKNOWN);
                }
            }

            return [{ ...path, state }];
        }
        case NodeTypes.WHILE_STATEMENT:
        case NodeTypes.FOR_STATEMENT: {
            // Un ciclo interno puede cambiar sus variables un número
            // desconocido de veces.
            const state = new Map(path.state);

            for (const name of collectWrittenNames(statement)) {
                state.set(name, UNKNOWN);
            }

            return [{ ...path, state }];
        }
        default:
            return [path];
    }
}

function branchPaths(statement, path) {
    const branches = [
        [statement.condition, statement.thenBlock?.statements],
        ...(statement.elseIfBranches ?? []).map(branch => [
            branch.condition,
            branch.block?.statements
        ]),
        [null, statement.elseBlock?.statements ?? []]
    ];
    const results = [];
    let previous = [];

    for (const [condition, body] of branches) {
        const taken = {
            ...path,
            conditions: [
                ...path.conditions,
                ...previous.map(node => ({ node, truth: false })),
                ...(condition == null ? [] : [{ node: condition, truth: true }])
            ],
            facts: [
                ...path.facts,
                ...previous.flatMap(node => conditionFacts(node, false, path.state)),
                ...(condition == null ? [] : conditionFacts(condition, true, path.state))
            ]
        };
        const executed = executePaths(body ?? [], taken);

        if (executed == null) {
            return null;
        }

        results.push(...executed);

        if (condition != null) {
            previous = [...previous, condition];
        }
    }

    return results;
}

const UNKNOWN = Object.freeze({ lo: null, hi: null });

function exact(affine) {
    return { lo: affine, hi: affine };
}

function isExact(value) {
    return value?.lo != null &&
        value.hi != null &&
        JSON.stringify(value.lo) === JSON.stringify(value.hi);
}

/**
 * Intervalo afín de una expresión en el estado del camino.
 */
function evaluate(node, state) {
    switch (node?.type) {
        case NodeTypes.BOOLEAN_LITERAL:
        case NodeTypes.LOGICAL_NOT:
            return { ...UNKNOWN, truth: truthSign(node, state) };
        case NodeTypes.NUMBER_LITERAL: {
            const value = Number(node.value);

            return Number.isFinite(value) ? exact(constant(value)) : null;
        }
        case NodeTypes.IDENTIFIER:
            return state.get(node.name) ?? exact(symbolAffine(PRE + node.name));
        case NodeTypes.GROUP_EXPRESSION:
            return evaluate(node.expression, state);
        case NodeTypes.UNARY: {
            const operand = evaluate(node.operand ?? node.argument, state);

            if (operand == null || operand.lo == null || operand.hi == null) {
                return null;
            }

            return node.operator === "-"
                ? { lo: scaleAffine(operand.hi, -1), hi: scaleAffine(operand.lo, -1) }
                : node.operator === "+" ? operand : null;
        }
        case NodeTypes.FUNCTION_CALL: {
            const name = node.identifier?.name;
            const argument = node.arguments?.[0];

            if (
                name === S.LENGTH &&
                argument?.type === NodeTypes.IDENTIFIER
            ) {
                return exact(symbolAffine(lengthSymbol(argument.name)));
            }

            if (name === S.FLOOR && node.arguments?.length === 1) {
                const value = evaluate(argument, state);

                if (value?.lo == null || value.hi == null) {
                    return null;
                }

                return {
                    lo: addAffine(value.lo, constant(-floorError(value.lo))),
                    hi: value.hi
                };
            }

            return null;
        }
        case NodeTypes.BINARY_EXPRESSION: {
            const left = evaluate(node.left, state);
            const right = evaluate(node.right, state);

            if (
                left?.lo == null || left.hi == null ||
                right?.lo == null || right.hi == null
            ) {
                return null;
            }

            switch (node.operator) {
                case "+":
                    return {
                        lo: addAffine(left.lo, right.lo),
                        hi: addAffine(left.hi, right.hi)
                    };
                case "-":
                    return {
                        lo: subtractAffine(left.lo, right.hi),
                        hi: subtractAffine(left.hi, right.lo)
                    };
                case "*":
                    if (isExact(right) && isConstant(right.lo)) {
                        return scaleInterval(left, right.lo.constant);
                    }

                    if (isExact(left) && isConstant(left.lo)) {
                        return scaleInterval(right, left.lo.constant);
                    }

                    return null;
                case "/":
                    return isExact(right) &&
                        isConstant(right.lo) &&
                        right.lo.constant !== 0
                        ? scaleInterval(left, 1 / right.lo.constant)
                        : null;
                default:
                    return null;
            }
        }
        default:
            return null;
    }
}

const ROUNDING_CALLS = new Set([S.FLOOR, "TECHO", S.ROUND]);

function isIntegral(node) {
    switch (node?.type) {
        case NodeTypes.NUMBER_LITERAL:
            return Number.isInteger(Number(node.value));
        case NodeTypes.FUNCTION_CALL:
            return ROUNDING_CALLS.has(node.identifier?.name) ||
                node.identifier?.name === S.LENGTH;
        case NodeTypes.BINARY_EXPRESSION:
            return node.operator !== "/" &&
                isIntegral(node.left) &&
                isIntegral(node.right);
        case NodeTypes.GROUP_EXPRESSION:
            return isIntegral(node.expression);
        case NodeTypes.UNARY:
            return isIntegral(node.operand ?? node.argument);
        default:
            return true;
    }
}

function scaleInterval(value, factor) {
    const lo = scaleAffine(value.lo, factor);
    const hi = scaleAffine(value.hi, factor);

    return factor >= 0 ? { lo, hi } : { lo: hi, hi: lo };
}

/**
 * `Piso(x) ≥ x - e`: si `d·x` tiene coeficientes enteros, `e = (d - 1)/d`.
 */
function floorError(affine) {
    const values = [affine.constant, ...Object.values(affine.coefficients)];

    for (let denominator = 1; denominator <= 8; denominator++) {
        if (values.every(value => Number.isInteger(Math.round(value * denominator * 1e9) / 1e9))) {
            return (denominator - 1) / denominator;
        }
    }

    return 1;
}

// El signo representa sólo la verdad de una prueba, no el valor numérico
// de un booleano. Las lecturas y escrituras opacas no conservan el signo.
function truthSign(node, state) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            return truthSign(node.expression, state);
        case NodeTypes.BOOLEAN_LITERAL:
            return constant(node.value === true || node.value === "TRUE" ? 1 : -1);
        case NodeTypes.IDENTIFIER:
            return state.has(node.name) ? state.get(node.name).truth : symbolAffine("?" + node.name);
        case NodeTypes.LOGICAL_NOT: {
            const sign = truthSign(node.operand, state);
            return sign && scaleAffine(sign, -1);
        }
        default:
            return null;
    }
}

function parityFact(expression, other, operator, state) {
    const mod = unwrapGroup(expression);
    const operand = unwrapGroup(other);
    if (mod?.type !== NodeTypes.BINARY_EXPRESSION || mod.operator !== "%" ||
        unwrapGroup(mod.right)?.type !== NodeTypes.NUMBER_LITERAL ||
        Number(unwrapGroup(mod.right)?.value) !== 2 ||
        operand?.type !== NodeTypes.NUMBER_LITERAL || Number(operand.value) !== 0) return null;
    const value = evaluate(mod.left, state);
    return isExact(value) ? { affine: value.lo, odd: operator === "!=" } : null;
}

// La bandera de una conjunción puede cortar el ciclo antes de agotar la
// distancia. Registrar por separado su valor inicial y el efecto de cada
// camino sobre el átomo completo (incluido un posible «no»).
function guardFlag(atom, paths, entryTruth) {
    let flag = unwrapGroup(atom);
    while (flag?.type === NodeTypes.LOGICAL_NOT) flag = unwrapGroup(flag.operand);
    if (flag?.type !== NodeTypes.IDENTIFIER) return null;
    return Object.freeze({
        initial: entryTruth(atom),
        after: Object.freeze(paths.map(path => {
            if (!path.state.has(flag.name)) return true; // El átomo se cumplía al entrar.
            const sign = truthSign(atom, path.state);
            return sign && isConstant(sign) ? sign.constant > 0 : null;
        }))
    });
}

// Traducir las pruebas al estado de la ruta en el punto de la comparación.
function conditionFacts(node, truth, state) {
    let current = node;

    while (current?.type === NodeTypes.GROUP_EXPRESSION) {
        current = current.expression;
    }

    if (current?.type === NodeTypes.LOGICAL_NOT) {
        return conditionFacts(current.operand, !truth, state);
    }

    const sign = truthSign(current, state);
    if (sign) return [{ affine: truth ? sign : scaleAffine(sign, -1), strict: true }];

    if (current?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const conjunctive =
            (current.operator === "&&" && truth) ||
            (current.operator === "||" && !truth);

        return conjunctive
            ? [
                ...conditionFacts(current.left, truth, state),
                ...conditionFacts(current.right, truth, state)
            ]
            : [];
    }

    if (current?.type !== NodeTypes.BINARY_EXPRESSION) {
        return [];
    }

    const operator = truth ? current.operator : NEGATED[current.operator];
    if (operator === "==" || operator === "!=") {
        const parity = parityFact(current.left, current.right, operator, state) ??
            parityFact(current.right, current.left, operator, state);
        if (parity) return [parity];
    }
    const left = evaluate(current.left, state);
    const right = evaluate(current.right, state);

    if (!isExact(left) || !isExact(right)) {
        return [];
    }

    const difference = subtractAffine(left.lo, right.lo);
    switch (operator) {
        case "!=":
            return [{ affine: difference, distinct: true }];
        case ">":
            return [{ affine: difference, strict: true }];
        case ">=":
            return [{ affine: difference, strict: false }];
        case "<":
            return [{ affine: scaleAffine(difference, -1), strict: true }];
        case "<=":
            return [{ affine: scaleAffine(difference, -1), strict: false }];
        case "==":
            return [
                { affine: difference, strict: false },
                { affine: scaleAffine(difference, -1), strict: false }
            ];
        default:
            return [];
    }
}

const NEGATED = Object.freeze({
    "<": ">=",
    "<=": ">",
    ">": "<=",
    ">=": "<",
    "==": "!=",
    "!=": "=="
});

/**
 * Valor de una medida (en valores al inicio de la vuelta) al final del
 * camino.
 */
function postValue(measure, state) {
    let lo = constant(measure.constant);
    let hi = constant(measure.constant);

    for (const [name, coefficient] of Object.entries(measure.coefficients)) {
        const value = name.startsWith(PRE)
            ? state.get(name.slice(PRE.length)) ?? exact(symbolAffine(name))
            : exact(symbolAffine(name));

        if (value.lo == null || value.hi == null) {
            return UNKNOWN;
        }

        const scaled = scaleInterval(value, coefficient);

        lo = addAffine(lo, scaled.lo);
        hi = addAffine(hi, scaled.hi);
    }

    return { lo, hi };
}

function conjunctionAtoms(condition) {
    let node = condition;

    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }

    if (
        node?.type === NodeTypes.LOGICAL_EXPRESSION &&
        node.operator === "&&"
    ) {
        return [
            ...conjunctionAtoms(node.left),
            ...conjunctionAtoms(node.right)
        ];
    }

    return node == null ? [] : [node];
}

/**
 * Arreglos cuyos elementos escribe el cuerpo o que pasa a otra función: su
 * longitud podría cambiar.
 */
function writtenArrays(node) {
    const names = new Set();
    const visit = value => {
        if (value == null || typeof value !== "object") {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }

        if (
            value.type === NodeTypes.ASSIGNMENT &&
            value.left?.type === NodeTypes.ACCESS &&
            value.left.identifier?.name != null
        ) {
            names.add(value.left.identifier.name);
        }

        if (
            value.type === NodeTypes.FUNCTION_CALL &&
            value.identifier?.name !== S.LENGTH
        ) {
            for (const argument of value.arguments ?? []) {
                if (argument?.type === NodeTypes.IDENTIFIER) {
                    names.add(argument.name);
                }
            }
        }

        for (const [key, item] of Object.entries(value)) {
            if (key !== "location") {
                visit(item);
            }
        }
    };

    visit(node);

    return names;
}

// No extender el supuesto de parámetros enteros a una entrada que el
// propio programa calculó mediante división real o con una fracción.
function integralMeasure(measure, entryValue) {
    function integral(value) {
        switch (value?.kind) {
            case "constant": return Number.isSafeInteger(value.value);
            case "symbol": return true;
            case "call": return value.name === S.LENGTH || ROUNDING_CALLS.has(value.name);
            case "sum": return value.terms.every(integral);
            case "difference": return integral(value.left) && integral(value.right);
            case "product": return value.factors.every(integral);
            case "group": return integral(value.expression);
            default: return false;
        }
    }
    return Number.isSafeInteger(measure.constant) &&
        Object.entries(measure.coefficients).every(([name, coefficient]) =>
            Number.isSafeInteger(coefficient) &&
            (!name.startsWith(PRE) || integral(entryValue(name.slice(PRE.length))))
        );
}

// Al encadenar vueltas sólo reutilizamos longitudes estables. Una
// escritura indexada puede crecer por alias; una llamada ajena puede
// esconder ese mismo efecto. Un ciclo interno tiene su propia prueba.
function composable(node, changedNames) {
    if (node == null || typeof node !== "object") return true;
    if (node.type === NodeTypes.FOR_STATEMENT ||
        node.type === NodeTypes.ASSIGNMENT && node.left?.type !== NodeTypes.IDENTIFIER) {
        return false;
    }
    if (node.type === NodeTypes.FUNCTION_CALL) {
        const name = node.identifier?.name;
        if (name !== S.FLOOR && name !== S.LENGTH) return false;
        if (name === S.LENGTH && changedNames.has(node.arguments?.[0]?.name)) return false;
    }
    return Object.entries(node).every(([key, child]) =>
        key === "location" || child?.type !== NodeTypes.WHILE_STATEMENT &&
            composable(child, changedNames)
    );
}

function constant(value) {
    return { coefficients: {}, constant: value };
}
