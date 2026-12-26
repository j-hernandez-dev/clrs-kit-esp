import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { shiftExpression } from "./AdditiveProgression.js";
import {
    analyzeRoundedAscent,
    analyzeRoundedDescent,
    comparisonGuard,
    IntegerLoopOutcome,
    simulateIntegerLoop
} from "./IntegerProgression.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { createKnownIteration, createUnknownIteration } from "./IterationResults.js";
import { numericValue } from "./LoopCostValues.js";

/**
 * Vueltas de un ciclo cuya variable se multiplica o se divide por una constante
 * (`v = v * k`), también cuando el resultado se redondea.
 */

const POSITIVITY_ASSUMPTION =
    "Los valores inicial y límite son positivos.";

export function analyzeMultiplicative({
    node,
    variable,
    condition,
    update,
    start,
    bound,
    updateExact = true,
    boundKind = "tight",
    pathAnalysis = null,
    updates = [],
    controlUpdate = null,
    rounded = false
}) {
    const ascending =
        update.factor > 1;
    const descending =
        update.factor > 0 &&
        update.factor < 1;
    const validOperator =
        (
            ascending &&
            (
                condition.operator === "<" ||
                condition.operator === "<="
            )
        ) ||
        (
            descending &&
            (
                condition.operator === ">" ||
                condition.operator === ">="
            )
        );

    if (!validOperator) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_DIRECTION_MISMATCH",
            "La progresión multiplicativa no garantiza alcanzar el límite.",
            variable
        );
    }

    const numericStart =
        numericValue(start);
    const numericBound =
        numericValue(bound);
    const context = {
        node,
        variable,
        condition,
        update,
        start,
        bound,
        numericStart,
        numericBound,
        ascending,
        updateExact,
        boundKind,
        pathAnalysis,
        updates,
        controlUpdate,
        factor: update.factor
    };

    if (rounded) {
        return analyzeRoundedMultiplicative(context);
    }

    const nonPositive =
        analyzeNonPositiveMultiplicative(context);

    if (nonPositive != null) {
        return nonPositive;
    }

    if (
        numericStart != null &&
        numericBound != null
    ) {
        const iterations =
            multiplicativeIterationCount(
                numericStart,
                numericBound,
                condition.operator,
                update.factor
            ) ??
            analyticMultiplicativeCount(
                numericStart,
                numericBound,
                condition.operator,
                update.factor
            );

        if (iterations == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_TERMINATION_CONDITIONAL",
                "No se pudo calcular el número de iteraciones de la progresión multiplicativa con los valores dados.",
                variable
            );
        }

        return createKnownIteration({
            node,
            variable,
            progression:
                IterationProgression.MULTIPLICATIVE,
            iterations:
                Cost.constant(
                    iterations
                ),
            exact: updateExact,
            boundKind,
            pathAnalysis,
            updates
        });
    }

    const base =
        ascending
            ? update.factor
            : 1 / update.factor;
    const ratio =
        simplifyCostExpression(
            Cost.quotient(
                ascending
                    ? bound
                    : start,
                ascending
                    ? start
                    : bound
            )
        );
    const logarithm =
        Cost.logarithm(
            ratio,
            Cost.constant(base)
        );
    const inclusive =
        condition.operator === "<=" ||
        condition.operator === ">=";
    const iterations =
        inclusive
            ? shiftExpression(
                Cost.call(
                    InternalCall.FLOOR,
                    [logarithm]
                ),
                1
            )
            : Cost.call(
                InternalCall.CEILING,
                [logarithm]
            );

    return createKnownIteration({
        node,
        variable,
        progression:
            IterationProgression.MULTIPLICATIVE,
        iterations:
            Cost.maximum([
                Cost.constant(0),
                iterations
            ]),
        exact: false,
        boundKind,
        pathAnalysis,
        updates,
        assumptions:
            positivityAssumptions(context)
    });
}

/**
 * Progresión con Piso o Redondear: los valores son enteros y la terminación se
 * decide con aritmética exacta (`IntegerProgression.js`), para uno o varios
 * caminos que actualizan la variable de control.
 */
export function analyzeRoundedMultiplicative(context) {
    const {
        node,
        variable,
        condition,
        start,
        bound,
        numericStart,
        numericBound,
        ascending,
        updateExact,
        boundKind,
        pathAnalysis,
        updates,
        controlUpdate
    } = context;
    const progression =
        context.progression ??
        IterationProgression.MULTIPLICATIVE;
    const factor = context.factor;
    const pathUpdates = controlUpdate?.updates ?? null;
    const guard = numericBound == null
        ? null
        : comparisonGuard(
            condition.operator,
            numericBound
        );

    if (pathUpdates == null) {
        return undecidedRounding(
            context,
            "La actualización redondeada no pudo describirse con exactitud; no se puede descartar un punto fijo."
        );
    }

    const branching = pathUpdates.length > 1;

    if (!ascending) {
        if (guard == null) {
            return undecidedRounding(
                context,
                "El límite de la progresión redondeada no es numérico."
            );
        }

        const descent = analyzeRoundedDescent({
            updates: pathUpdates,
            guard,
            start: numericStart
        });

        if (
            descent.outcome ===
            IntegerLoopOutcome.NON_TERMINATING
        ) {
            return nonTerminatingFixedPoint(
                context,
                descent.witness
            );
        }

        if (
            descent.outcome ===
            IntegerLoopOutcome.UNDECIDED
        ) {
            return undecidedRounding(
                context,
                branching
                    ? "Algún camino puede volver a un valor pequeño sin salir de la guarda; la terminación depende de los caminos elegidos."
                    : "Algunos valores pequeños de la variable alcanzan un punto fijo dentro de la guarda; la terminación depende del valor inicial."
            );
        }

        return createKnownIteration({
            node,
            variable,
            progression,
            iterations:
                numericStart != null
                    ? Cost.constant(descent.longestPath)
                    : roundedDescentIterations({
                        start,
                        bound,
                        numericBound,
                        operator:
                            condition.operator,
                        factor
                    }),
            exact:
                numericStart != null &&
                !branching &&
                updateExact,
            boundKind:
                branching
                    ? "upper"
                    : boundKind,
            pathAnalysis,
            updates,
            assumptions:
                numericStart != null ||
                eventuallyGrowing(start)
                    ? []
                    : [
                        "El valor inicial es positivo."
                    ],
            terminationEvidence: [
                branching
                    ? "Con aritmética entera, ninguna elección de camino puede repetir un valor dentro de la guarda."
                    : "Con aritmética entera, cada iteración dentro de la guarda reduce la variable al menos en una unidad y ningún valor pequeño queda en un punto fijo."
            ]
        });
    }

    if (numericStart == null) {
        return undecidedRounding(
            context,
            "El valor inicial de la progresión redondeada no es numérico; un valor pequeño podría quedar en un punto fijo."
        );
    }

    if (
        guard != null &&
        controlUpdate.apply != null
    ) {
        const simulation = simulateIntegerLoop({
            apply: controlUpdate.apply,
            guard,
            start: numericStart
        });

        if (
            simulation.outcome ===
            IntegerLoopOutcome.TERMINATES
        ) {
            return createKnownIteration({
                node,
                variable,
                progression,
                iterations:
                    Cost.constant(
                        simulation.iterations
                    ),
                exact: updateExact,
                boundKind,
                pathAnalysis,
                updates,
                terminationEvidence: [
                    "La simulación con aritmética entera alcanza el límite."
                ]
            });
        }

        return simulation.outcome ===
            IntegerLoopOutcome.NON_TERMINATING
            ? nonTerminatingFixedPoint(
                context,
                simulation.witness
            )
            : undecidedRounding(
                context,
                "No se pudo decidir la terminación con aritmética entera dentro del límite seguro de simulación."
            );
    }

    const ascent = analyzeRoundedAscent({
        updates: pathUpdates,
        start: numericStart
    });

    if (
        ascent.outcome ===
        IntegerLoopOutcome.NON_TERMINATING
    ) {
        return nonTerminatingFixedPoint(
            context,
            ascent.witness
        );
    }

    if (
        ascent.outcome ===
        IntegerLoopOutcome.UNDECIDED
    ) {
        return undecidedRounding(
            context,
            "No se pudo demostrar que la progresión redondeada crezca desde su valor inicial."
        );
    }

    return createKnownIteration({
        node,
        variable,
        progression,
        iterations:
            symbolicMultiplicativeIterations({
                start,
                bound,
                operator:
                    condition.operator,
                factor,
                ascending
            }),
        exact: false,
        boundKind,
        pathAnalysis,
        updates,
        assumptions:
            positivityAssumptions(context),
        terminationEvidence: [
            "Con aritmética entera, la variable supera el umbral a partir del cual crece al menos una unidad por iteración."
        ]
    });
}

/**
 * Valores no positivos con aritmética real. Sólo se afirma no terminación con
 * un testigo; el caso que únicamente terminaría por subdesbordamiento del
 * punto flotante queda como desconocido.
 */
function analyzeNonPositiveMultiplicative(context) {
    const {
        node,
        variable,
        condition,
        numericStart,
        numericBound,
        ascending
    } = context;
    const guard = numericBound == null
        ? null
        : comparisonGuard(
            condition.operator,
            numericBound
        );

    if (
        guard != null &&
        numericStart != null &&
        !guard(numericStart)
    ) {
        return zeroIterations(context);
    }

    if (ascending) {
        if (
            numericStart != null &&
            numericStart <= 0
        ) {
            return nonTerminating(
                context,
                "Con un valor inicial no positivo la variable nunca crece: 0 es un punto fijo y los valores negativos se alejan del límite.",
                [
                    `El valor inicial ${numericStart} no puede superar el límite multiplicándose.`
                ]
            );
        }

        if (
            numericBound != null &&
            numericBound <= 0
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_DIRECTION_MISMATCH",
                "La progresión multiplicativa creciente tiene un límite no positivo; no se demostró que la guarda deje de cumplirse.",
                variable
            );
        }

        return null;
    }

    if (
        numericStart != null &&
        numericStart <= 0
    ) {
        if (guard == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_DIRECTION_MISMATCH",
                "La progresión multiplicativa decreciente parte de un valor no positivo y su límite no es numérico.",
                variable
            );
        }

        return nonTerminating(
            context,
            "La variable se acerca a 0 desde un valor no positivo y nunca cruza el límite.",
            [
                `Desde ${numericStart} todos los valores permanecen dentro de la guarda.`
            ]
        );
    }

    if (
        numericBound != null &&
        numericBound <= 0
    ) {
        if (
            condition.operator === ">" &&
            numericBound === 0
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_LIMIT_UNREACHABLE",
                `Sin redondeo, la variable se acerca a 0 sin alcanzarlo: con aritmética real el ciclo no termina y en el programa sólo terminaría por el límite de precisión del punto flotante. Usa ${S.FLOOR} para trabajar con enteros.`,
                variable
            );
        }

        return nonTerminating(
            context,
            "La variable converge a 0, que satisface la guarda del ciclo.",
            [
                `El valor límite 0 cumple ${variable} ${condition.operator} ${numericBound}.`
            ]
        );
    }

    return null;
}

function zeroIterations({
    node,
    variable,
    pathAnalysis,
    updates
}) {
    return createKnownIteration({
        node,
        variable,
        progression:
            IterationProgression.MULTIPLICATIVE,
        iterations: Cost.constant(0),
        exact: true,
        pathAnalysis,
        updates,
        terminationEvidence: [
            "La guarda es falsa con el valor inicial."
        ]
    });
}

function nonTerminating(
    { node, variable, pathAnalysis },
    message,
    evidence
) {
    return createUnknownIteration(
        node,
        "CLRS_ITERATION_NON_TERMINATING",
        message,
        variable,
        {
            pathAnalysis,
            evidence
        }
    );
}

function nonTerminatingFixedPoint(context, witness) {
    return nonTerminating(
        context,
        `Con aritmética entera la variable queda en el valor ${witness}, que repite la actualización sin salir de la guarda.`,
        [
            `Testigo: ${context.variable} = ${witness} es un punto fijo o ciclo dentro de la guarda.`
        ]
    );
}

function undecidedRounding(
    { node, variable, pathAnalysis },
    message
) {
    return createUnknownIteration(
        node,
        "CLRS_ITERATION_TERMINATION_CONDITIONAL",
        message,
        variable,
        { pathAnalysis }
    );
}

/**
 * Iteraciones de `v = R(k · v)` mientras `v > B` desde un inicio simbólico:
 * hasta salir del intervalo [1, B] si B >= 1, o hasta llegar a 0 si B < 1.
 */
function roundedDescentIterations({
    start,
    bound,
    numericBound,
    operator,
    factor
}) {
    if (numericBound >= 1) {
        return symbolicMultiplicativeIterations({
            start,
            bound,
            operator,
            factor,
            ascending: false
        });
    }

    return Cost.maximum([
        Cost.constant(0),
        shiftExpression(
            Cost.call(
                InternalCall.FLOOR,
                [
                    Cost.logarithm(
                        start,
                        Cost.constant(1 / factor)
                    )
                ]
            ),
            1
        )
    ]);
}

function symbolicMultiplicativeIterations({
    start,
    bound,
    operator,
    factor,
    ascending
}) {
    const base =
        ascending
            ? factor
            : 1 / factor;
    const ratio =
        simplifyCostExpression(
            Cost.quotient(
                ascending ? bound : start,
                ascending ? start : bound
            )
        );
    const logarithm =
        Cost.logarithm(
            ratio,
            Cost.constant(base)
        );
    const inclusive =
        operator === "<=" ||
        operator === ">=";

    return Cost.maximum([
        Cost.constant(0),
        inclusive
            ? shiftExpression(
                Cost.call(InternalCall.FLOOR, [logarithm]),
                1
            )
            : Cost.call(InternalCall.CEILING, [logarithm])
    ]);
}

/**
 * La suposición de positividad sólo es necesaria cuando el lado simbólico de
 * la progresión podría ser no positivo para entradas grandes. Si el lado fijo
 * es un número positivo y el simbólico crece con las entradas, la fórmula vale
 * para todo tamaño suficientemente grande.
 */
function positivityAssumptions({
    ascending,
    start,
    bound,
    numericStart,
    numericBound
}) {
    const fixedSidePositive = ascending
        ? numericStart != null && numericStart > 0
        : numericBound != null && numericBound > 0;
    const symbolicSide = ascending ? bound : start;

    return fixedSidePositive &&
        eventuallyGrowing(symbolicSide)
        ? []
        : [POSITIVITY_ASSUMPTION];
}

/**
 * Indica si una expresión simbólica tiende a +∞ cuando crecen las medidas de
 * entrada: parámetros, longitudes de arreglos y combinaciones con
 * coeficientes positivos.
 */
function eventuallyGrowing(expression) {
    return growthOf(expression) === "growing";
}

function growthOf(expression) {
    switch (expression?.kind) {
        case CostExpressionKind.SYMBOL:
            return "growing";
        case CostExpressionKind.CONSTANT:
            return expression.value > 0
                ? "positive"
                : "constant";
        case CostExpressionKind.GROUP:
            return growthOf(expression.expression);
        case CostExpressionKind.SUM: {
            const kinds = expression.terms.map(growthOf);

            return kinds.includes("growing") &&
                kinds.every(kind =>
                    kind === "growing" ||
                    kind === "positive" ||
                    kind === "constant"
                )
                ? "growing"
                : null;
        }
        case CostExpressionKind.DIFFERENCE: {
            const right = growthOf(expression.right);

            return growthOf(expression.left) === "growing" &&
                (right === "positive" || right === "constant")
                ? "growing"
                : null;
        }
        case CostExpressionKind.PRODUCT: {
            const kinds = expression.factors.map(growthOf);

            return kinds.includes("growing") &&
                kinds.every(kind =>
                    kind === "growing" ||
                    kind === "positive"
                )
                ? "growing"
                : null;
        }
        case CostExpressionKind.QUOTIENT:
            return growthOf(expression.numerator) === "growing" &&
                growthOf(expression.denominator) === "positive"
                ? "growing"
                : null;
        case CostExpressionKind.CALL: {
            const effect =
                getStandardLibraryDefinition(expression.name)
                    ?.symbolicEffect.kind;

            if (effect === StandardLibrarySymbolicEffect.SIZE) {
                return "growing";
            }

            return effect === StandardLibrarySymbolicEffect.ROUNDING &&
                expression.args?.length === 1
                ? growthOf(expression.args[0])
                : null;
        }
        default:
            return null;
    }
}

function multiplicativeIterationCount(
    start,
    bound,
    operator,
    factor
) {
    if (
        start <= 0 ||
        bound <= 0
    ) {
        return null;
    }

    const condition = value => {
        switch (operator) {
            case "<":
                return value < bound;
            case "<=":
                return value <= bound;
            case ">":
                return value > bound;
            case ">=":
                return value >= bound;
            default:
                return false;
        }
    };
    let value = start;
    let iterations = 0;

    while (condition(value)) {
        value *= factor;
        iterations++;

        if (
            iterations > 100000 ||
            value === start ||
            !Number.isFinite(value)
        ) {
            return null;
        }
    }

    return iterations;
}

/**
 * Número de iteraciones de `v · k` entre valores positivos sin simularlas,
 * para recorridos demasiado largos.
 */
function analyticMultiplicativeCount(
    start,
    bound,
    operator,
    factor
) {
    if (
        !(start > 0) ||
        !(bound > 0) ||
        !(factor > 0) ||
        factor === 1
    ) {
        return null;
    }

    const steps =
        Math.log(bound / start) /
        Math.log(factor);
    const inclusive =
        operator === "<=" ||
        operator === ">=";
    const count = inclusive
        ? Math.floor(steps) + 1
        : Math.ceil(steps);

    return Number.isFinite(count)
        ? Math.max(0, count)
        : null;
}
