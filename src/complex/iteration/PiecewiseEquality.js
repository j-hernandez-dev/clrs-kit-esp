import { areCostExpressionsEquivalent } from "../algebra/CostExpressionCanonicalizer.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { FLIPPED_COMPARISON, NEGATED_COMPARISON } from "../ir/ComparisonOperators.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { classifyAffineUpdate } from "./LoopAffineUpdate.js";

/** Ciclos `mientras v != k` que se acercan a `k` por un lado o por el otro según el camino. */

export function collapsePiecewiseEquality({
    pathTransitions,
    variable,
    condition,
    resolver
}) {
    if (
        condition.operator !== "!=" ||
        !Array.isArray(pathTransitions) ||
        pathTransitions.length === 0
    ) {
        return null;
    }

    const bound = resolver.resolve(
        condition.bound
    );
    const variableExpression =
        Cost.symbol(variable);
    const classified = [];

    for (const item of pathTransitions) {
        const affine =
            item.transform?.[variable];
        const update =
            classifyAffineUpdate(affine);

        if (
            update?.progression !==
                IterationProgression.ADDITIVE ||
            Math.abs(update.amount) !== 1
        ) {
            return null;
        }

        const direction = update.amount > 0
            ? "below"
            : "above";

        if (
            !pathProvesRelativeDirection(
                item.path,
                variableExpression,
                bound,
                direction
            )
        ) {
            return null;
        }

        classified.push(update);
    }

    return {
        ok: true,
        update: {
            progression:
                IterationProgression.ADDITIVE,
            amount: 1,
            piecewise: true,
            directions: Object.freeze([
                ...new Set(
                    classified.map(update =>
                        update.amount
                    )
                )
            ])
        },
        exact: true,
        boundKind: "tight",
        updates:
            pathTransitions.flatMap(item =>
                item.path.transitions ?? []
            )
    };
}

function pathProvesRelativeDirection(
    path,
    variable,
    bound,
    direction
) {
    const relations = (path.guards ?? [])
        .map(guard =>
            normalizedGuardRelation(
                guard,
                variable,
                bound
            )
        )
        .filter(Boolean);
    const excludesEquality =
        relations.includes("!=");

    if (direction === "below") {
        return relations.includes("<") ||
            (
                relations.includes("<=") &&
                excludesEquality
            );
    }

    return relations.includes(">") ||
        (
            relations.includes(">=") &&
            excludesEquality
        );
}

function normalizedGuardRelation(
    guard,
    variable,
    bound
) {
    const leftControl =
        areCostExpressionsEquivalent(
            guard.left,
            variable
        );
    const rightControl =
        areCostExpressionsEquivalent(
            guard.right,
            variable
        );
    const leftBound =
        areCostExpressionsEquivalent(
            guard.left,
            bound
        );
    const rightBound =
        areCostExpressionsEquivalent(
            guard.right,
            bound
        );

    if (
        leftControl &&
        rightBound
    ) {
        return guard.truth
            ? guard.operator
            : NEGATED_COMPARISON[guard.operator];
    }

    if (
        rightControl &&
        leftBound
    ) {
        const inverted =
            FLIPPED_COMPARISON[
                guard.operator
            ];

        return guard.truth
            ? inverted
            : NEGATED_COMPARISON[inverted];
    }

    return null;
}
