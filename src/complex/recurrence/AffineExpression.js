import {
    CostExpressionKind
} from "../algebra/CostExpression.js";
import { roundedConstant, roundingOf } from "../../standard-library/Rounding.js";
import { StandardFunctionName as S, lengthSymbol as libraryLengthSymbol, lengthSymbolTarget } from "../../standard-library/LibraryNames.js";
import { withoutNoise } from "../algebra/ExactNumber.js";
import { nameTable } from "../algebra/NameTable.js";

const EPSILON = 1e-9;

export function affineFromCostExpression(
    expression
) {
    if (expression == null) {
        return null;
    }

    switch (expression.kind) {
        case CostExpressionKind.CONSTANT:
            return createAffine(
                expression.value
            );
        case CostExpressionKind.SYMBOL:
            return createAffine(
                0,
                {
                    [expression.name]: 1
                }
            );
        case CostExpressionKind.GROUP:
            return affineFromCostExpression(
                expression.expression
            );
        case CostExpressionKind.SUM:
            return combineAffines(
                expression.terms,
                addAffine
            );
        case CostExpressionKind.DIFFERENCE: {
            const left =
                affineFromCostExpression(
                    expression.left
                );
            const right =
                affineFromCostExpression(
                    expression.right
                );

            return (
                left == null ||
                right == null
            )
                ? null
                : addAffine(
                    left,
                    scaleAffine(
                        right,
                        -1
                    )
                );
        }
        case CostExpressionKind.PRODUCT:
            return affineProduct(
                expression.factors
            );
        case CostExpressionKind.QUOTIENT:
            return affineQuotient(
                expression
            );
        case CostExpressionKind.CALL:
            // `Longitud(A)` es un símbolo más: la longitud de un arreglo con
            // nombre (como en los hechos, `Longitud(A)`).
            if (
                expression.name === S.LENGTH &&
                expression.args?.length === 1 &&
                expression.args[0]?.kind === CostExpressionKind.SYMBOL
            ) {
                return createAffine(
                    0,
                    {
                        [lengthSymbol(expression.args[0].name)]: 1
                    }
                );
            }

            return expression.args.length === 1
                ? roundedAffine(
                    roundingOf(expression.name),
                    affineFromCostExpression(
                        expression.args[0]
                    )
                )
                : null;
        default:
            return null;
    }
}

/**
 * Nombre del símbolo afín de la longitud de un arreglo.
 */
export function lengthSymbol(name) {
    return libraryLengthSymbol(name);
}

/**
 * Arreglo cuya longitud nombra un símbolo afín (`Longitud(A)` → `A`), o `null`.
 */
export function lengthArray(symbol) {
    const target = lengthSymbolTarget(String(symbol));

    return target == null || target === "" || /[()]/u.test(target) ? null : target;
}

/**
 * `Piso(n / 2)` se aproxima por `n / 2`. Con coeficientes enteros el redondeo es
 * exacto: `Piso(n - 0.5)` es `n - 1`, y `Redondear(n - 0.5)`, `n`.
 */
function roundedAffine(rounding, affine) {
    if (rounding == null || affine == null) {
        return null;
    }
    if (!Object.values(affine.coefficients).every(Number.isInteger)) {
        return affine;
    }

    const constant = roundedConstant(rounding, affine.constant);

    return constant == null ? null : createAffine(constant, affine.coefficients);
}

export function createAffine(
    constant = 0,
    coefficients = {}
) {
    return Object.freeze({
        constant:
            normalizeNumber(
                constant
            ),
        coefficients:
            Object.freeze(
                normalizeCoefficients(
                    coefficients
                )
            )
    });
}

export function addAffine(
    left,
    right
) {
    const coefficients = nameTable(left.coefficients);

    for (const name in right.coefficients) {
        coefficients[name] = (coefficients[name] ?? 0) + right.coefficients[name];
    }

    return createAffine(
        left.constant +
            right.constant,
        coefficients
    );
}

export function scaleAffine(
    affine,
    scale
) {
    const coefficients = nameTable();

    for (const name in affine.coefficients) {
        coefficients[name] = affine.coefficients[name] * scale;
    }

    return createAffine(affine.constant * scale, coefficients);
}

export function substituteAffine(
    measure,
    parameters,
    argumentsList
) {
    let result =
        createAffine(
            measure.constant
        );

    // `Longitud(A)` en la medida: la llamada debe pasar un arreglo con nombre,
    // cuya longitud reemplaza a la de A.
    for (
        const [name, coefficient]
        of Object.entries(measure.coefficients)
    ) {
        if (parameters.includes(name)) {
            continue;
        }

        const array = lengthArray(name);
        const argument =
            array == null
                ? null
                : argumentsList[parameters.indexOf(array)];

        if (argument?.kind !== CostExpressionKind.SYMBOL) {
            return null;
        }

        result = addAffine(
            result,
            createAffine(0, { [lengthSymbol(argument.name)]: coefficient })
        );
    }

    for (
        let index = 0;
        index < parameters.length;
        index++
    ) {
        const coefficient =
            measure.coefficients[
                parameters[index]
            ] ?? 0;

        if (coefficient === 0) {
            continue;
        }

        const argument =
            affineFromCostExpression(
                argumentsList[index]
            );

        if (argument == null) {
            return null;
        }

        result =
            addAffine(
                result,
                scaleAffine(
                    argument,
                    coefficient
                )
            );
    }

    return result;
}

export function compareAffineReduction(
    current,
    next
) {
    if (
        current == null ||
        next == null
    ) {
        return null;
    }

    const names =
        new Set([
            ...Object.keys(
                current.coefficients
            ),
            ...Object.keys(
                next.coefficients
            )
        ]);
    let ratio = null;

    for (const name of names) {
        const currentValue =
            current.coefficients[
                name
            ] ?? 0;
        const nextValue =
            next.coefficients[
                name
            ] ?? 0;

        if (nearZero(currentValue)) {
            if (!nearZero(nextValue)) {
                return null;
            }

            continue;
        }

        const candidate =
            nextValue /
            currentValue;

        if (
            ratio != null &&
            !approximatelyEqual(
                ratio,
                candidate
            )
        ) {
            return null;
        }

        ratio = candidate;
    }

    if (
        ratio == null ||
        ratio <= 0 ||
        ratio >
            1 + EPSILON
    ) {
        return null;
    }

    const offset =
        next.constant -
        ratio *
            current.constant;

    if (ratio < 1 - EPSILON) {
        return Object.freeze({
            kind: "division",
            ratio:
                normalizeNumber(
                    ratio
                ),
            factor:
                normalizeNumber(
                    1 / ratio
                ),
            offset:
                normalizeNumber(
                    offset
                )
        });
    }

    if (offset < -EPSILON) {
        return Object.freeze({
            kind: "decrement",
            amount:
                normalizeNumber(
                    -offset
                )
        });
    }

    return null;
}

export function affineMatchesMeasure(
    expression,
    measure
) {
    const affine =
        affineFromCostExpression(
            expression
        );

    if (
        affine == null ||
        measure?.affine == null
    ) {
        return false;
    }

    const relation =
        proportionalRelation(
            measure.affine,
            affine
        );

    return (
        relation != null &&
        relation.scale > 0
    );
}

function proportionalRelation(
    current,
    candidate
) {
    const names =
        new Set([
            ...Object.keys(
                current.coefficients
            ),
            ...Object.keys(
                candidate.coefficients
            )
        ]);
    let scale = null;

    for (const name of names) {
        const currentValue =
            current.coefficients[
                name
            ] ?? 0;
        const candidateValue =
            candidate.coefficients[
                name
            ] ?? 0;

        if (nearZero(currentValue)) {
            if (!nearZero(candidateValue)) {
                return null;
            }

            continue;
        }

        const nextScale =
            candidateValue /
            currentValue;

        if (
            scale != null &&
            !approximatelyEqual(
                scale,
                nextScale
            )
        ) {
            return null;
        }

        scale = nextScale;
    }

    return scale == null
        ? null
        : {
            scale,
            offset:
                candidate.constant -
                scale *
                    current.constant
        };
}

function combineAffines(
    expressions,
    combine
) {
    let result =
        createAffine();

    for (const expression of expressions) {
        const affine =
            affineFromCostExpression(
                expression
            );

        if (affine == null) {
            return null;
        }

        result =
            combine(
                result,
                affine
            );
    }

    return result;
}

function affineProduct(factors) {
    let constant = 1;
    let nonConstant = null;

    for (const factor of factors) {
        const affine =
            affineFromCostExpression(
                factor
            );

        if (affine == null) {
            return null;
        }

        if (
            Object.keys(
                affine.coefficients
            ).length === 0
        ) {
            constant *=
                affine.constant;
            continue;
        }

        if (nonConstant != null) {
            return null;
        }

        nonConstant = affine;
    }

    return nonConstant == null
        ? createAffine(constant)
        : scaleAffine(
            nonConstant,
            constant
        );
}

function affineQuotient(expression) {
    const numerator =
        affineFromCostExpression(
            expression.numerator
        );
    const denominator =
        affineFromCostExpression(
            expression.denominator
        );

    if (
        numerator == null ||
        denominator == null ||
        Object.keys(
            denominator.coefficients
        ).length > 0 ||
        nearZero(
            denominator.constant
        )
    ) {
        return null;
    }

    return scaleAffine(
        numerator,
        1 / denominator.constant
    );
}

function normalizeCoefficients(
    coefficients
) {
    const normalized = nameTable();

    for (const name of Object.keys(coefficients).sort((left, right) => left.localeCompare(right))) {
        if (!nearZero(coefficients[name])) {
            normalized[name] = normalizeNumber(coefficients[name]);
        }
    }

    return normalized;
}

function normalizeNumber(value) {
    if (nearZero(value)) {
        return 0;
    }

    const rounded =
        Math.round(value);

    return approximatelyEqual(
        value,
        rounded
    )
        ? rounded
        : withoutNoise(value);
}

function nearZero(value) {
    return Math.abs(value) <
        EPSILON;
}

function approximatelyEqual(
    left,
    right
) {
    return Math.abs(
        left - right
    ) < EPSILON;
}
