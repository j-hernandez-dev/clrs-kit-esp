import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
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
            Cost.call("ABS", [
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
    updates = []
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

    if (
        (
            numericStart != null &&
            numericStart <= 0
        ) ||
        (
            numericBound != null &&
            numericBound <= 0
        )
    ) {
        return createUnknownIteration(
            node,
            "CLRS_ITERATION_NON_TERMINATING",
            "Una progresión multiplicativa requiere valores inicial y límite positivos.",
            variable
        );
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
            );

        if (iterations == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_NON_TERMINATING",
                "Los valores del ciclo no garantizan una progresión multiplicativa finita.",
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
        assumptions: [
            "Los valores inicial y límite son positivos."
        ]
    });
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
    updates = []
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

    if (
        numericStart != null &&
        numericBound != null
    ) {
        const iterations =
            affineIterationCount(
                numericStart,
                numericBound,
                condition.operator,
                update.scale,
                update.offset
            );

        if (iterations == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_NON_TERMINATING",
                "Los valores del ciclo no garantizan una transformación afín finita.",
                variable
            );
        }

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

function affineIterationCount(
    start,
    bound,
    operator,
    scale,
    offset
) {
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
        const next =
            scale * value +
            offset;

        if (
            !Number.isFinite(next) ||
            approximatelyUpdateEqual(
                next,
                value
            ) ||
            iterations > 100000
        ) {
            return null;
        }

        value = next;
        iterations++;
    }

    return iterations;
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
    updates = []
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
    nonlinear = null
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
        termination:
            terminatingAnalysis({
                rankingFunction:
                    simplified,
                rankingKind:
                    rankingKindFor(
                        progression
                    ),
                pathAnalysis,
                evidence:
                    terminationEvidenceFor(
                        progression,
                        pathAnalysis,
                        terminationEvidence
                    ),
                location:
                    node.location
            }),
        relational,
        nonlinear,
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
                location:
                    node.location
            }),
        location: node.location
    });
}
