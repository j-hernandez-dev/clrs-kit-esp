import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { additiveUpdate, multiplicativeUpdate } from "./LoopAffineUpdate.js";
import { identifierName, unwrapGroup } from "./LoopControlVariables.js";
import { numericValue } from "./LoopCostValues.js";

/** Progresión que describe una asignación a la variable de control. */

function unwrapStandardUpdate(node) {
    let expression =
        unwrapGroup(node);
    let absolute = false;

    while (
        expression?.type ===
            NodeTypes.FUNCTION_CALL &&
        expression.arguments?.length === 1
    ) {
        const definition =
            getStandardLibraryDefinition(
                expression.identifier
                    ?.name
            );
        const effect =
            definition
                ?.symbolicEffect.kind;

        if (
            effect !==
                StandardLibrarySymbolicEffect
                    .ROUNDING &&
            effect !==
                StandardLibrarySymbolicEffect
                    .ABSOLUTE
        ) {
            break;
        }

        absolute =
            absolute ||
            effect ===
                StandardLibrarySymbolicEffect
                    .ABSOLUTE;
        expression =
            unwrapGroup(
                expression.arguments[0]
            );
    }

    return {
        expression,
        absolute
    };
}

export function absoluteUpdateIsSafe(
    update,
    condition,
    resolver
) {
    if (
        condition == null ||
        (
            condition.operator !== ">" &&
            condition.operator !== ">="
        )
    ) {
        return false;
    }

    const bound =
        numericValue(
            resolver.resolve(
                condition.bound
            )
        );

    if (
        bound == null ||
        bound < 0
    ) {
        return false;
    }

    if (
        update.progression ===
        IterationProgression
            .MULTIPLICATIVE
    ) {
        return (
            update.factor > 0 &&
            update.factor < 1
        );
    }

    return (
        update.progression ===
            IterationProgression
                .ADDITIVE &&
        update.amount < 0 &&
        bound >=
            Math.abs(
                update.amount
            )
    );
}

export function parseUpdate(
    expression,
    variable,
    resolver,
    condition = null
) {
    const normalized =
        unwrapStandardUpdate(
            expression
        );
    const update =
        normalized.expression;

    if (
        update?.type !==
        NodeTypes.BINARY_EXPRESSION
    ) {
        return null;
    }

    const leftIsControl =
        identifierName(
            unwrapGroup(
                update.left
            )
        ) === variable;
    const rightIsControl =
        identifierName(
            unwrapGroup(
                update.right
            )
        ) === variable;

    if (
        leftIsControl ===
        rightIsControl
    ) {
        return null;
    }

    const operandNode =
        leftIsControl
            ? update.right
            : update.left;
    const operand =
        numericValue(
            resolver.resolve(
                operandNode
            )
        );

    if (
        operand == null ||
        !Number.isFinite(operand)
    ) {
        return null;
    }

    let parsed = null;

    if (update.operator === "+") {
        parsed = additiveUpdate(
            operand
        );
    }

    if (
        parsed == null &&
        update.operator === "-" &&
        leftIsControl
    ) {
        parsed = additiveUpdate(
            -operand
        );
    }

    if (update.operator === "*") {
        parsed = multiplicativeUpdate(
            operand
        );
    }

    if (
        parsed == null &&
        update.operator === "/" &&
        leftIsControl &&
        operand !== 0
    ) {
        parsed = multiplicativeUpdate(
            1 / operand
        );
    }

    if (
        parsed == null ||
        (
            normalized.absolute &&
            !absoluteUpdateIsSafe(
                parsed,
                condition,
                resolver
            )
        )
    ) {
        return null;
    }

    return parsed;
}
