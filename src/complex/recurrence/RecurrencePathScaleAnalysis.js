import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    conditionAtScale,
    conditionPossibilitiesAtScale,
    definiteCondition,
    guardOf
} from "./ConditionAtScale.js";

export const RecurrencePathScale =
    Object.freeze({
        UNBOUNDED: "unbounded",
        BOUNDARY: "boundary",
        UNKNOWN: "unknown"
    });

export function classifyPathScale(
    constraints = [],
    measure = null,
    options = {}
) {
    if (measure?.affine == null) {
        return RecurrencePathScale.UNKNOWN;
    }

    if (constraints.length === 0) {
        return options.recursive === true
            ? RecurrencePathScale.UNBOUNDED
            : RecurrencePathScale.UNKNOWN;
    }

    let related = false;
    let unknownRelated = false;

    for (
        const constraint
        of effectivePathConstraints(constraints)
    ) {
        const classification =
            classifyConstraintAtScale(
                constraint,
                measure,
                options.loopScaleFacts
            );

        if (!classification.related) {
            continue;
        }

        related = true;

        if (classification.possible === false) {
            return RecurrencePathScale.BOUNDARY;
        }

        if (!classification.understood) {
            unknownRelated = true;
        }
    }

    if (unknownRelated) {
        return RecurrencePathScale.UNKNOWN;
    }

    return related
        ? RecurrencePathScale.UNBOUNDED
        : RecurrencePathScale.UNKNOWN;
}

/**
 * El camino entra en una rama o en un ciclo que sólo se alcanza con una medida
 * pequeña (`si k == 1`). Saltarse uno porque ya lo es no añade trabajo.
 */
export function worksOnlyWhenSmall(constraints, measure, loopScaleFacts) {
    return measure?.affine != null && effectivePathConstraints(constraints).some(constraint => {
        const { related, possible } = classifyConstraintAtScale(constraint, measure, loopScaleFacts);

        return related && !possible && constraint.skips !== true;
    });
}

export function hasEffectiveMeasureGuard(
    constraints = [],
    measure = null
) {
    if (measure?.affine == null) {
        return false;
    }

    return constraints.some(constraint =>
        outcomeRequiresMeasureBoundary(
            guardOf(constraint),
            Boolean(constraint?.truth),
            measure
        )
    );
}

export function classifyConstraintAtScale(
    constraint,
    measure,
    loopScaleFacts = null
) {
    const condition = loopScaleFacts?.has(
        constraint?.condition
    )
        ? definiteCondition(
            loopScaleFacts.get(
                constraint.condition
            ),
            true
        )
        : conditionPossibilitiesAtScale(
            guardOf(constraint),
            measure
        );
    const truth = Boolean(
        constraint?.truth
    );
    const possible = truth
        ? condition.canTrue
        : condition.canFalse;
    const oppositePossible = truth
        ? condition.canFalse
        : condition.canTrue;

    return {
        related: condition.related,
        possible,
        understood:
            condition.understood,
        value: !possible
            ? false
            : oppositePossible
                ? null
                : true
    };
}

function outcomeRequiresMeasureBoundary(
    node,
    truth,
    measure
) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        return outcomeRequiresMeasureBoundary(
            node.operand,
            !truth,
            measure
        );
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left =
            outcomeRequiresMeasureBoundary(
                node.left,
                truth,
                measure
            );
        const right =
            outcomeRequiresMeasureBoundary(
                node.right,
                truth,
                measure
            );

        if (node.operator === "&&") {
            return truth
                ? left || right
                : left && right;
        }

        if (node.operator === "||") {
            return truth
                ? left && right
                : left || right;
        }

        return false;
    }

    const classification = conditionAtScale(
        node,
        measure
    );

    return (
        classification.related &&
        classification.value != null &&
        classification.value === truth
    );
}

export function isBoundaryAlternative(
    constraints,
    recursiveSites,
    measure
) {
    if (measure?.affine == null) {
        return false;
    }

    return constraints.some(baseConstraint =>
        recursiveSites.some(site =>
            site.constraints.some(
                recursiveConstraint =>
                    recursiveConstraint
                        .condition ===
                        baseConstraint.condition &&
                    Boolean(
                        recursiveConstraint.truth
                    ) !==
                        Boolean(
                            baseConstraint.truth
                        ) &&
                    outcomeRequiresMeasureBoundary(
                        guardOf(recursiveConstraint),
                        Boolean(
                            recursiveConstraint
                                .truth
                        ),
                        measure
                    )
            )
        )
    );
}

/**
 * Un camino que entra a un ciclo y luego sale de él no exige que su condición
 * sea falsa desde el principio, tanto si después vuelve a llamarse como si no.
 */
function effectivePathConstraints(constraints) {
    const truths = new Map();

    for (const constraint of constraints) {
        const values = truths.get(
            constraint.condition
        ) ?? new Set();

        values.add(Boolean(constraint.truth));
        truths.set(constraint.condition, values);
    }

    return constraints.filter(constraint => {
        const values = truths.get(
            constraint.condition
        );

        return !(
            values?.size === 2 &&
            constraint.truth === false
        );
    });
}
