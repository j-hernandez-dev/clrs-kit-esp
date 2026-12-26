import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { analyzeAdditive } from "./AdditiveProgression.js";
import { analyzeAffine } from "./AffineProgression.js";
import { IterationProgression } from "./IterationAnalysis.js";
import {
    createKnownIteration,
    createTransition,
    createUnknownIteration,
    enrichProgressionAnalysis
} from "./IterationResults.js";
import { containsUnknown } from "./LoopCostValues.js";
import { analyzeMultiplicative } from "./MultiplicativeProgression.js";
import { NonlinearLoopKind } from "./NonlinearLoopAnalysis.js";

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
