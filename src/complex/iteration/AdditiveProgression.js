import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { AbstractIntegrality, compareAbstractValues } from "../abstract-domain/index.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { formatCostExpression } from "../algebra/CostExpressionFormatter.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { createKnownIteration, createUnknownIteration } from "./IterationResults.js";
import { containsUnknown, numericValue } from "./LoopCostValues.js";

/** Vueltas de un ciclo cuya variable avanza una cantidad fija (`v = v + k`). */

export function analyzeAdditive({
    node,
    variable,
    condition,
    update,
    start,
    bound,
    startValue = null,
    boundValue = null,
    updateExact = true,
    boundKind = "tight",
    pathAnalysis = null,
    updates = []
}) {
    if (update.piecewise === true) {
        return analyzePiecewiseAdditive({
            node,
            variable,
            condition,
            update,
            start,
            bound,
            startValue,
            boundValue,
            updateExact,
            boundKind,
            pathAnalysis,
            updates
        });
    }

    const ascending =
        update.amount > 0;
    if (condition.operator === "!=") {
        return analyzeEqualityAdditive({
            node,
            variable,
            update,
            start,
            bound,
            startValue,
            boundValue,
            updateExact,
            boundKind,
            pathAnalysis,
            updates
        });
    }
    const validOperator =
        ascending
            ? (
                condition.operator ===
                    "<" ||
                condition.operator ===
                    "<="
            )
            : (
                condition.operator ===
                    ">" ||
                condition.operator ===
                    ">="
            );

    if (!validOperator) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_DIRECTION_MISMATCH",
            "La actualización se aleja del límite y no garantiza la terminación.",
            variable
        );
    }

    const numericStart =
        numericValue(start);
    const numericBound =
        numericValue(bound);

    if (
        numericStart != null &&
        numericBound != null
    ) {
        return createKnownIteration({
            node,
            variable,
            progression:
                IterationProgression.ADDITIVE,
            iterations:
                Cost.constant(
                    additiveIterationCount(
                        numericStart,
                        numericBound,
                        condition.operator,
                        update.amount
                    )
                ),
            exact: updateExact,
            boundKind,
            pathAnalysis,
            updates
        });
    }

    const distance =
        simplifyCostExpression(
            ascending
                ? Cost.difference(
                    bound,
                    start
                )
                : Cost.difference(
                    start,
                    bound
                )
        );
    const step =
        Math.abs(
            update.amount
        );
    const inclusive =
        condition.operator === "<=" ||
        condition.operator === ">=";
    let iterations;

    if (step === 1) {
        iterations =
            inclusive
                ? shiftExpression(
                    distance,
                    1
                )
                : distance;
    } else {
        const quotient =
            Cost.quotient(
                distance,
                Cost.constant(step)
            );

        iterations =
            inclusive
                ? shiftExpression(
                    Cost.call(
                        InternalCall.FLOOR,
                        [quotient]
                    ),
                    1
                )
                : Cost.call(
                    InternalCall.CEILING,
                    [quotient]
                );
    }

    return createKnownIteration({
        node,
        variable,
        progression:
            IterationProgression.ADDITIVE,
        iterations:
            Cost.maximum([
                Cost.constant(0),
                simplifyCostExpression(
                    iterations
                )
            ]),
        exact: false,
        boundKind,
        pathAnalysis,
        updates,
        assumptions: [
            "La variable de control y el límite toman valores enteros."
        ]
    });
}

function analyzePiecewiseAdditive({
    node,
    variable,
    condition,
    start,
    bound,
    startValue,
    boundValue,
    updateExact,
    boundKind,
    pathAnalysis,
    updates
}) {
    const integral =
        startValue?.integral !==
            AbstractIntegrality.NO &&
        boundValue?.integral !==
            AbstractIntegrality.NO;

    if (
        condition.operator !== "!=" ||
        !integral
    ) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_DIRECTION_MISMATCH",
            "Las actualizaciones por trayectoria requieren una distancia entera y una guarda de desigualdad.",
            variable,
            { pathAnalysis }
        );
    }

    const distance =
        simplifyCostExpression(
            Cost.call(S.ABSOLUTE, [
                Cost.difference(
                    start,
                    bound
                )
            ])
        );

    return createKnownIteration({
        node,
        variable,
        progression:
            IterationProgression.ADDITIVE,
        iterations: distance,
        exact: updateExact,
        boundKind,
        pathAnalysis,
        updates,
        assumptions: [
            "Cada trayectoria de la guarda avanza una unidad hacia el mismo objetivo entero.",
            ...(
                startValue?.integral ===
                    AbstractIntegrality.YES &&
                boundValue?.integral ===
                    AbstractIntegrality.YES
                    ? []
                    : [
                        "El valor inicial y el objetivo pertenecen al dominio entero."
                    ]
            )
        ],
        terminationEvidence: [
            "Las guardas de camino seleccionan el signo del paso que reduce |control - límite|."
        ]
    });
}

function analyzeEqualityAdditive({
    node,
    variable,
    update,
    start,
    bound,
    startValue,
    boundValue,
    updateExact,
    boundKind,
    pathAnalysis,
    updates
}) {
    const ascending = update.amount > 0;
    const orientation = ascending
        ? "<="
        : ">=";
    const reachesTarget =
        Math.abs(update.amount) === 1 &&
        startValue?.integral ===
            AbstractIntegrality.YES &&
        boundValue?.integral ===
            AbstractIntegrality.YES &&
        compareAbstractValues(
            startValue,
            boundValue,
            orientation
        ) === true;

    if (!reachesTarget) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_DIRECTION_MISMATCH",
            "La igualdad del ciclo sólo es terminante si un paso unitario entero avanza hacia el objetivo sin sobrepasarlo.",
            variable
        );
    }

    const distance = simplifyCostExpression(
        ascending
            ? Cost.difference(bound, start)
            : Cost.difference(start, bound)
    );

    return createKnownIteration({
        node,
        variable,
        progression:
            IterationProgression.ADDITIVE,
        iterations: Cost.maximum([
            Cost.constant(0),
            distance
        ]),
        exact: updateExact,
        boundKind,
        pathAnalysis,
        updates,
        assumptions: [
            "La igualdad se alcanza con un paso unitario sobre valores enteros y en la dirección del objetivo."
        ],
        terminationEvidence: [
            "La transición preserva la integridad y reduce exactamente una unidad de distancia al objetivo."
        ]
    });
}

function additiveIterationCount(
    start,
    bound,
    operator,
    amount
) {
    const distance =
        amount > 0
            ? bound - start
            : start - bound;
    const step =
        Math.abs(amount);
    const inclusive =
        operator === "<=" ||
        operator === ">=";

    return Math.max(
        0,
        inclusive
            ? Math.floor(
                distance / step
            ) + 1
            : Math.ceil(
                distance / step
            )
    );
}

export function shiftExpression(
    expression,
    amount
) {
    const simplified =
        simplifyCostExpression(
            expression
        );

    if (
        simplified.kind ===
        CostExpressionKind.CONSTANT
    ) {
        return Cost.constant(
            simplified.value +
            amount
        );
    }

    if (
        simplified.kind ===
            CostExpressionKind.DIFFERENCE &&
        simplified.right.kind ===
            CostExpressionKind.CONSTANT
    ) {
        const remainder =
            simplified.right.value -
            amount;

        if (remainder === 0) {
            return simplified.left;
        }

        if (remainder > 0) {
            return Cost.difference(
                simplified.left,
                Cost.constant(
                    remainder
                )
            );
        }

        return Cost.sum([
            simplified.left,
            Cost.constant(
                -remainder
            )
        ]);
    }

    return simplifyCostExpression(
        Cost.sum([
            simplified,
            Cost.constant(amount)
        ])
    );
}

/**
 * `para v = a hasta b paso k` o `para v = a bajahasta b paso k` con un paso
 * `k` que el ciclo no cambia pero que no es una constante numérica.
 *
 * Como en CLRS (`by`), el lenguaje garantiza que el paso es mayor que cero
 * en cada vuelta: un literal inválido es un error semántico y un valor
 * calculado inválido detiene el programa. Con esa garantía, el ciclo da
 * ⌊(b − a)/k⌋ + 1 vueltas (o 0 si el rango está vacío), la misma forma que
 * un paso constante.
 */
export function analyzeSymbolicStep({
    node,
    variable,
    condition,
    step,
    descending,
    start,
    bound,
    boundKind = "tight",
    pathAnalysis = null
}) {
    if (
        containsUnknown(start) ||
        containsUnknown(bound) ||
        containsUnknown(step)
    ) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_VALUE_UNRESOLVED",
            "No se pudieron resolver los valores inicial, límite o paso del ciclo.",
            variable
        );
    }

    const distance =
        simplifyCostExpression(
            descending
                ? Cost.difference(start, bound)
                : Cost.difference(bound, start)
        );
    const quotient =
        Cost.quotient(distance, step);
    const inclusive =
        condition.operator === "<=" ||
        condition.operator === ">=";
    const iterations =
        inclusive
            ? shiftExpression(
                Cost.call(InternalCall.FLOOR, [quotient]),
                1
            )
            : Cost.call(InternalCall.CEILING, [quotient]);

    const amount = describeStep(step);

    return createKnownIteration({
        node,
        variable,
        progression:
            IterationProgression.ADDITIVE,
        iterations:
            Cost.maximum([
                Cost.constant(0),
                simplifyCostExpression(iterations)
            ]),
        exact: false,
        boundKind,
        pathAnalysis,
        assumptions: [
            "La variable de control y el límite toman valores enteros.",
            `El paso ${amount} es mayor que cero en cada vuelta, como garantiza el lenguaje: el índice avanza de ${amount} en ${amount} ${descending ? "hacia abajo" : "hacia arriba"}.`
        ],
        terminationEvidence: [
            `El índice se acerca al límite en ${amount} > 0 por vuelta.`
        ]
    });
}

function describeStep(step) {
    const text = formatCostExpression(simplifyCostExpression(step));

    return step?.kind === CostExpressionKind.SYMBOL ||
        step?.kind === CostExpressionKind.CONSTANT
        ? text
        : `(${text})`;
}
