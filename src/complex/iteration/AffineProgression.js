import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { shiftExpression } from "./AdditiveProgression.js";
import { comparisonGuard, IntegerLoopOutcome } from "./IntegerProgression.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { createKnownIteration, createUnknownIteration } from "./IterationResults.js";
import { approximatelyUpdateEqual } from "./LoopAffineUpdate.js";
import { numericValue } from "./LoopCostValues.js";
import { analyzeRoundedMultiplicative } from "./MultiplicativeProgression.js";

/** Vueltas de un ciclo con `v = a·v + b`: una progresión alrededor de su punto fijo. */

export function analyzeAffine({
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
        update.scale > 1 &&
        update.offset >= 0;
    const descending =
        update.scale > 0 &&
        update.scale < 1;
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
            "La transformación afín no garantiza avanzar hacia el límite.",
            variable
        );
    }

    const numericStart =
        numericValue(start);
    const numericBound =
        numericValue(bound);

    if (rounded) {
        return analyzeRoundedMultiplicative({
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
            progression: IterationProgression.AFFINE,
            factor: update.scale
        });
    }

    if (
        numericStart != null &&
        numericBound != null
    ) {
        const simulation =
            affineIterationCount(
                numericStart,
                numericBound,
                condition.operator,
                update.scale,
                update.offset
            );

        if (
            simulation.outcome ===
            IntegerLoopOutcome.NON_TERMINATING
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_NON_TERMINATING",
                `La transformación afín queda en el valor ${simulation.witness}, que repite la actualización sin salir de la guarda.`,
                variable,
                {
                    pathAnalysis,
                    evidence: [
                        `Testigo: ${variable} = ${simulation.witness} es un punto fijo dentro de la guarda.`
                    ]
                }
            );
        }

        if (
            simulation.outcome !==
            IntegerLoopOutcome.TERMINATES
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_TERMINATION_CONDITIONAL",
                "No se pudo decidir la terminación de la transformación afín dentro del límite seguro de simulación.",
                variable,
                { pathAnalysis }
            );
        }

        const iterations = simulation.iterations;

        return createKnownIteration({
            node,
            variable,
            progression:
                IterationProgression.AFFINE,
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

    const fixedPoint =
        update.offset /
        (1 - update.scale);
    const shiftedStart =
        shiftExpression(
            start,
            -fixedPoint
        );
    const shiftedBound =
        shiftExpression(
            bound,
            -fixedPoint
        );
    const base =
        ascending
            ? update.scale
            : 1 / update.scale;
    const ratio =
        simplifyCostExpression(
            Cost.quotient(
                ascending
                    ? shiftedBound
                    : shiftedStart,
                ascending
                    ? shiftedStart
                    : shiftedBound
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
            IterationProgression.AFFINE,
        iterations:
            Cost.maximum([
                Cost.constant(0),
                iterations
            ]),
        exact: false,
        boundKind,
        pathAnalysis,
        updates,
        assumptions: [
            "La distancia al punto fijo de la transformación afín permanece positiva."
        ]
    });
}

/**
 * Número de iteraciones con aritmética real. Distingue un punto fijo dentro de
 * la guarda (no terminación demostrada) de un límite de simulación (sin
 * conclusión).
 */
function affineIterationCount(
    start,
    bound,
    operator,
    scale,
    offset
) {
    const condition =
        comparisonGuard(operator, bound);
    let value = start;
    let iterations = 0;

    while (condition(value)) {
        const next =
            scale * value +
            offset;

        if (
            approximatelyUpdateEqual(
                next,
                value
            )
        ) {
            return {
                outcome:
                    IntegerLoopOutcome.NON_TERMINATING,
                iterations,
                witness: value
            };
        }

        if (
            !Number.isFinite(next) ||
            iterations > 100000
        ) {
            return {
                outcome:
                    IntegerLoopOutcome.UNDECIDED,
                iterations,
                witness: null
            };
        }

        value = next;
        iterations++;
    }

    return {
        outcome: IntegerLoopOutcome.TERMINATES,
        iterations,
        witness: null
    };
}
