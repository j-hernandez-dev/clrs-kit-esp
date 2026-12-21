import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { formatCostExpression } from "../algebra/CostExpressionFormatter.js";
import {
    createIterationAnalysis,
    IterationAnalysisKind,
    IterationProgression
} from "./IterationAnalysis.js";
import {
    createTerminationAnalysis,
    terminatingAnalysis,
    unresolvedTermination
} from "./TerminationAnalysis.js";
import { createLoopTransition, deriveLoopInvariantAnalysis } from "./LoopProof.js";
import { createLoopTrajectory } from "./LoopTrajectory.js";
import { AbstractIntegrality, compareAbstractValues } from "../abstract-domain/index.js";
import { NonlinearLoopKind } from "./NonlinearLoopAnalysis.js";
import { approximatelyUpdateEqual } from "./LoopAffineUpdate.js";
import { numericValue, containsUnknown } from "./LoopCostValues.js";
import {
    analyzeRoundedAscent,
    analyzeRoundedDescent,
    comparisonGuard,
    IntegerLoopOutcome,
    simulateIntegerLoop
} from "./IntegerProgression.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

const POSITIVITY_ASSUMPTION =
    "Los valores inicial y límite son positivos.";

function analyzeAdditive({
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
                        "floor",
                        [quotient]
                    ),
                    1
                )
                : Cost.call(
                    "ceil",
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

function createTransition({
    node,
    variable,
    condition,
    update,
    start,
    bound,
    boundKind,
    pathAnalysis,
    relational = null,
    nonlinear = null
}) {
    return createLoopTransition({
        variable,
        condition,
        update,
        start,
        bound,
        boundKind,
        pathAnalysis,
        relational,
        nonlinear,
        location: node.location
    });
}

function enrichProgressionAnalysis(
    analysis,
    transition
) {
    const trajectory =
        createLoopTrajectory({
            transition,
            iterations:
                analysis.iterations
        });
    const invariants =
        deriveLoopInvariantAnalysis(
            transition
        );
    const termination = analysis.termination == null
        ? null
        : createTerminationAnalysis({
            ...analysis.termination,
            transition,
            invariants,
            evidence: [
                ...analysis.termination.evidence,
                ...invariants.evidence
            ]
        });

    return createIterationAnalysis({
        ...analysis,
        transition,
        trajectory,
        invariants,
        termination
    });
}

function analyzeMultiplicative({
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
                    "floor",
                    [logarithm]
                ),
                1
            )
            : Cost.call(
                "ceil",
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
function analyzeRoundedMultiplicative(context) {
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
                "floor",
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
                Cost.call("floor", [logarithm]),
                1
            )
            : Cost.call("ceil", [logarithm])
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

function analyzeAffine({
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
                    "floor",
                    [logarithm]
                ),
                1
            )
            : Cost.call(
                "ceil",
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

function rankingKindFor(progression) {
    switch (progression) {
        case IterationProgression.ADDITIVE:
            return "linear-distance";
        case IterationProgression
            .MULTIPLICATIVE:
            return "logarithmic-ratio";
        case IterationProgression.AFFINE:
            return "affine-fixed-point";
        case IterationProgression.EXPONENTIAL:
            return "iterated-logarithmic";
        default:
            return "constant-bound";
    }
}

function terminationEvidenceFor(
    progression,
    pathAnalysis,
    evidence
) {
    const result = [...evidence];
    const progressionEvidence =
        {
            [IterationProgression.ADDITIVE]:
                "Cada camino que continúa reduce una distancia lineal hacia el límite.",
            [IterationProgression.MULTIPLICATIVE]:
                "Cada camino que continúa reduce una razón geométrica hacia el límite.",
            [IterationProgression.AFFINE]:
                "Cada camino que continúa reduce la distancia transformada respecto del punto fijo.",
            [IterationProgression.EXPONENTIAL]:
                "Cada camino que continúa acelera el crecimiento de la variable de control mediante una potencia."
        }[progression];

    if (progressionEvidence != null) {
        result.push(progressionEvidence);
    }

    if (pathAnalysis?.hasEarlyExit) {
        result.push(
            "Los caminos restantes salen de la función mediante retornar."
        );
    }

    return [...new Set(result)];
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

function shiftExpression(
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
                Cost.call("floor", [quotient]),
                1
            )
            : Cost.call("ceil", [quotient]);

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

export function analyzeProgression({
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
    updates = [],
    controlUpdate = null,
    rounded = false
}) {
    if (update == null) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_UPDATE_UNSUPPORTED",
            "La actualización del ciclo no es una progresión constante reconocible.",
            variable
        );
    }

    if (
        containsUnknown(start) ||
        containsUnknown(bound)
    ) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_VALUE_UNRESOLVED",
            "No se pudieron resolver los valores inicial y límite del ciclo.",
            variable
        );
    }

    if (
        update.progression ===
        IterationProgression.ADDITIVE
    ) {
        return enrichProgressionAnalysis(
            analyzeAdditive({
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
            }),
            createTransition({
                node,
                variable,
                condition,
                update,
                start,
                bound,
                boundKind,
                pathAnalysis
            })
        );
    }

    if (
        update.progression ===
        IterationProgression.AFFINE
    ) {
        return enrichProgressionAnalysis(
            analyzeAffine({
            node,
            variable,
            condition,
            update,
            start,
            bound,
            updateExact,
            boundKind,
            pathAnalysis,
            updates,
            controlUpdate,
            rounded
            }),
            createTransition({
                node,
                variable,
                condition,
                update,
                start,
                bound,
                boundKind,
                pathAnalysis
            })
        );
    }

    return enrichProgressionAnalysis(
        analyzeMultiplicative({
        node,
        variable,
        condition,
        update,
        start,
        bound,
        updateExact,
        boundKind,
        pathAnalysis,
        updates,
        controlUpdate,
        rounded
        }),
        createTransition({
            node,
            variable,
            condition,
            update,
            start,
            bound,
            boundKind,
            pathAnalysis
        })
    );
}

export function analyzeRelationalInterval({
    node,
    relational,
    pathAnalysis
}) {
    const condition = {
        operator: relational.operator,
        bound: Cost.symbol(relational.right)
    };
    const update = {
        progression:
            IterationProgression
                .MULTIPLICATIVE,
        factor: relational.factor,
        relational: true
    };
    const analysis = createKnownIteration({
        node,
        variable: relational.left,
        progression:
            IterationProgression
                .MULTIPLICATIVE,
        iterations: relational.iterations,
        exact: false,
        assumptions: relational.assumptions,
        updates: relational.updates,
        pathAnalysis,
        terminationEvidence:
            relational.evidence,
        relational
    });

    return enrichProgressionAnalysis(
        analysis,
        createTransition({
            node,
            variable: relational.left,
            condition,
            update,
            start: Cost.symbol(relational.left),
            bound: Cost.symbol(relational.right),
            boundKind: "tight",
            pathAnalysis,
            relational
        })
    );
}

export function analyzeNonlinearProgression({
    node,
    nonlinear,
    pathAnalysis
}) {
    const isPowerUpdate =
        nonlinear.kind ===
        NonlinearLoopKind.POWER_UPDATE;
    const progression = isPowerUpdate
        ? IterationProgression.EXPONENTIAL
        : IterationProgression.ADDITIVE;
    const update = isPowerUpdate
        ? {
            progression,
            degree: nonlinear.degree,
            nonlinear: true
        }
        : {
            progression,
            amount: nonlinear.update.amount,
            nonlinear: true
        };
    const bound = nonlinear.kind ===
        NonlinearLoopKind.POLYNOMIAL_GUARD
        ? Cost.power(
            nonlinear.bound,
            Cost.constant(
                1 / nonlinear.degree
            )
        )
        : nonlinear.bound;
    const condition = {
        operator: nonlinear.operator,
        bound
    };
    const analysis = createKnownIteration({
        node,
        variable: nonlinear.variable,
        progression,
        iterations: nonlinear.iterations,
        exact: false,
        assumptions: nonlinear.assumptions,
        updates: [update],
        pathAnalysis,
        terminationEvidence: nonlinear.evidence,
        nonlinear
    });

    return enrichProgressionAnalysis(
        analysis,
        createTransition({
            node,
            variable: nonlinear.variable,
            condition,
            update,
            start: nonlinear.start,
            bound,
            boundKind: "tight",
            pathAnalysis,
            nonlinear
        })
    );
}

export function createKnownIteration({
    node,
    variable,
    progression,
    iterations,
    exact,
    assumptions = [],
    updates = [],
    boundKind = "tight",
    pathAnalysis = null,
    terminationEvidence = [],
    relational = null,
    nonlinear = null,
    ranking = null
}) {
    const simplified =
        simplifyCostExpression(
            iterations
        );

    return createIterationAnalysis({
        kind:
            numericValue(simplified) == null
                ? (
                    [
                        IterationProgression
                            .MULTIPLICATIVE,
                        IterationProgression.AFFINE,
                        IterationProgression
                            .EXPONENTIAL
                    ].includes(progression)
                        ? IterationAnalysisKind
                            .LOGARITHMIC
                        : IterationAnalysisKind
                            .SYMBOLIC
                )
                : IterationAnalysisKind
                    .CONSTANT,
        progression,
        iterations: simplified,
        variable,
        exact,
        assumptions,
        updates,
        boundKind,
        pathAnalysis,
        transition: ranking?.composition ?? null,
        termination:
            terminatingAnalysis({
                transition: ranking?.composition ?? null,
                rankingFunction:
                    simplified,
                rankingKind:
                    rankingKindFor(
                        progression
                    ),
                pathAnalysis,
                evidence:
                    terminationEvidenceFor(
                        ranking?.composition ? IterationProgression.UNKNOWN : progression,
                        pathAnalysis,
                        terminationEvidence
                    ),
                location:
                    node.location
            }),
        relational,
        nonlinear,
        ranking,
        location: node.location
    });
}

export function createUnknownIteration(
    node,
    code,
    message,
    variable = null,
    options = {}
) {
    return createIterationAnalysis({
        kind:
            IterationAnalysisKind.UNKNOWN,
        progression:
            IterationProgression.UNKNOWN,
        iterations:
            Cost.unknown(),
        variable,
        exact: false,
        code,
        message,
        pathAnalysis:
            options.pathAnalysis ??
            null,
        termination:
            unresolvedTermination({
                code,
                message,
                pathAnalysis:
                    options
                        .pathAnalysis ??
                    null,
                evidence:
                    options.evidence ?? [],
                location:
                    node.location
            }),
        location: node.location
    });
}
