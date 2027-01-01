import { CostExpressionKind } from "../algebra/CostExpression.js";
import { IterationProgression } from "./IterationAnalysis.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import { roundedConstant, roundingOf } from "../../standard-library/Rounding.js";
import { numericValue } from "./LoopCostValues.js";
import { nameTable } from "../algebra/NameTable.js";

const UPDATE_EPSILON = 1e-10;

function combineAffineMany(
    expressions,
    variables,
    sign
) {
    let result =
        affineValue(
            variables,
            0
        );

    for (const expression of expressions) {
        result = combineAffinePair(
            result,
            affineUpdateFromExpression(
                expression,
                variables
            ),
            sign
        );

        if (result == null) {
            return null;
        }
    }

    return result;
}

function combineAffinePair(
    left,
    right,
    rightSign
) {
    if (left == null || right == null) {
        return null;
    }

    const coefficients = nameTable();

    for (const name in left.coefficients) {
        coefficients[name] = left.coefficients[name] + rightSign * right.coefficients[name];
    }

    return {
        coefficients,
        constant:
            left.constant +
            rightSign * right.constant,
        rounded:
            left.rounded || right.rounded,
        absolute:
            left.absolute || right.absolute
    };
}

function multiplyAffineMany(
    expressions,
    variables
) {
    let scalar = 1;
    let affine = null;

    for (const expression of expressions) {
        const current =
            affineUpdateFromExpression(
                expression,
                variables
            );

        if (current == null) {
            return null;
        }

        if (isAffineConstant(current)) {
            scalar *= current.constant;
        } else if (affine == null) {
            affine = current;
        } else {
            return null;
        }
    }

    return affine == null
        ? affineValue(
            variables,
            scalar
        )
        : scaleAffine(
            affine,
            scalar
        );
}

function scaleAffine(affine, scalar) {
    if (affine == null) {
        return null;
    }

    const coefficients = nameTable();

    for (const name in affine.coefficients) {
        coefficients[name] = affine.coefficients[name] * scalar;
    }

    return {
        coefficients,
        constant:
            affine.constant * scalar,
        rounded: affine.rounded,
        absolute: affine.absolute
    };
}

function unwrapAffineCall(
    expression,
    variables
) {
    if (expression.args?.length !== 1) {
        return null;
    }

    const definition =
        getStandardLibraryDefinition(
            expression.name
        );
    const effect =
        definition?.symbolicEffect
            .kind;

    if (
        effect !==
            StandardLibrarySymbolicEffect
                .ROUNDING &&
        effect !==
            StandardLibrarySymbolicEffect
                .ABSOLUTE
    ) {
        return null;
    }

    const affine =
        affineUpdateFromExpression(
            expression.args[0],
            variables
        );

    // Con coeficientes enteros el redondeo es exacto: `Piso(i - 0.5)` es `i - 1`.
    const rounding = roundingOf(expression.name);
    const isExact = rounding != null && affine != null && Object.values(affine.coefficients).every(Number.isInteger);
    const constant = isExact ? roundedConstant(rounding, affine.constant) : affine?.constant;

    return affine == null || constant == null
        ? null
        : {
            ...affine,
            constant,
            rounded:
                affine.rounded ||
                effect ===
                    StandardLibrarySymbolicEffect
                        .ROUNDING,
            absolute:
                affine.absolute ||
                effect ===
                    StandardLibrarySymbolicEffect
                        .ABSOLUTE
        };
}

function affineValue(
    variables,
    constant,
    variable = null,
    coefficient = 0
) {
    const coefficients = nameTable();

    for (const name of variables) {
        coefficients[name] = name === variable ? coefficient : 0;
    }

    return {
        coefficients,
        constant,
        rounded: false,
        absolute: false
    };
}

function isAffineConstant(affine) {
    return Object.values(
        affine.coefficients
    ).every(value =>
        approximatelyUpdateEqual(
            value,
            0
        )
    );
}

function normalizedUpdateNumber(value) {
    return approximatelyUpdateEqual(
        value,
        0
    )
        ? 0
        : approximatelyUpdateEqual(
            value,
            1
        )
            ? 1
            : value;
}

export function affineUpdateFromExpression(
    expression,
    variables
) {
    switch (expression.kind) {
        case CostExpressionKind.CONSTANT:
            return affineValue(
                variables,
                expression.value
            );
        case CostExpressionKind.SYMBOL:
            return variables.includes(
                expression.name
            )
                ? affineValue(
                    variables,
                    0,
                    expression.name,
                    1
                )
                : null;
        case CostExpressionKind.GROUP:
            return affineUpdateFromExpression(
                expression.expression,
                variables
            );
        case CostExpressionKind.SUM:
            return combineAffineMany(
                expression.terms,
                variables,
                1
            );
        case CostExpressionKind.DIFFERENCE:
            return combineAffinePair(
                affineUpdateFromExpression(
                    expression.left,
                    variables
                ),
                affineUpdateFromExpression(
                    expression.right,
                    variables
                ),
                -1
            );
        case CostExpressionKind.PRODUCT:
            return multiplyAffineMany(
                expression.factors,
                variables
            );
        case CostExpressionKind.QUOTIENT: {
            const denominator =
                numericValue(
                    expression.denominator
                );

            return denominator == null ||
                denominator === 0
                ? null
                : scaleAffine(
                    affineUpdateFromExpression(
                        expression.numerator,
                        variables
                    ),
                    1 / denominator
                );
        }
        case CostExpressionKind.CALL:
            return unwrapAffineCall(
                expression,
                variables
            );
        default:
            return null;
    }
}

export function affineForVariable(
    affine,
    variable,
    variables
) {
    if (
        variables.some(name =>
            name !== variable &&
            !approximatelyUpdateEqual(
                affine.coefficients[name],
                0
            )
        )
    ) {
        return null;
    }

    return {
        scale:
            normalizedUpdateNumber(
                affine.coefficients[
                    variable
                ]
            ),
        offset:
            normalizedUpdateNumber(
                affine.constant
            ),
        rounded: affine.rounded,
        absolute: affine.absolute
    };
}

export function classifyAffineUpdate(update) {
    if (
        approximatelyUpdateEqual(
            update.scale,
            1
        )
    ) {
        return additiveUpdate(
            update.offset
        );
    }

    if (
        approximatelyUpdateEqual(
            update.offset,
            0
        )
    ) {
        return multiplicativeUpdate(
            update.scale
        );
    }

    if (
        update.scale > 0 &&
        Number.isFinite(update.scale) &&
        Number.isFinite(update.offset)
    ) {
        return {
            progression:
                IterationProgression.AFFINE,
            scale: update.scale,
            offset: update.offset
        };
    }

    return null;
}

export function describeAffineUpdate(update) {
    const classified =
        classifyAffineUpdate(update);

    return {
        progression:
            classified?.progression ??
            IterationProgression.UNKNOWN,
        amount:
            classified?.amount ?? null,
        factor:
            classified?.factor ?? null,
        scale: update.scale,
        offset: update.offset,
        rounded: update.rounded,
        absolute: update.absolute
    };
}

export function equivalentAffineUpdate(
    left,
    right
) {
    return (
        approximatelyUpdateEqual(
            left.scale,
            right.scale
        ) &&
        approximatelyUpdateEqual(
            left.offset,
            right.offset
        ) &&
        left.absolute === right.absolute
    );
}

export function approximatelyUpdateEqual(
    left,
    right
) {
    return Math.abs(left - right) <
        UPDATE_EPSILON;
}

export function additiveUpdate(amount) {
    if (
        amount === 0 ||
        !Number.isFinite(amount)
    ) {
        return null;
    }

    return {
        progression:
            IterationProgression.ADDITIVE,
        amount
    };
}

export function multiplicativeUpdate(factor) {
    if (
        factor <= 0 ||
        factor === 1 ||
        !Number.isFinite(factor)
    ) {
        return null;
    }

    return {
        progression:
            IterationProgression
                .MULTIPLICATIVE,
        factor
    };
}
