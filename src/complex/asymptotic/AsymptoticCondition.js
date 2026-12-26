import { costExpressionKey, requireCostExpression } from "../algebra/CostExpression.js";
import { canonicalizeCostExpression } from "../algebra/CostExpressionCanonicalizer.js";
import { formatCostExpression } from "../algebra/CostExpressionFormatter.js";

/**
 * Hechos que una transformación asintótica necesita que sean verdaderos a
 * partir de algún tamaño de entrada. No son precondiciones de ejecución: son
 * el dominio en el que una igualdad u orden asintótico queda demostrado.
 */
export const AsymptoticConditionKind =
    Object.freeze({
        POSITIVE: "positive",
        NON_NEGATIVE: "non-negative",
        NON_ZERO: "non-zero",
        GREATER_THAN_ONE: "greater-than-one",
        INTEGRAL: "integral"
    });

const CONDITION_DETAILS =
    Object.freeze({
        [AsymptoticConditionKind.POSITIVE]: {
            operator: ">",
            value: 0
        },
        [AsymptoticConditionKind.NON_NEGATIVE]: {
            operator: ">=",
            value: 0
        },
        [AsymptoticConditionKind.NON_ZERO]: {
            operator: "!=",
            value: 0
        },
        [AsymptoticConditionKind.GREATER_THAN_ONE]: {
            operator: ">",
            value: 1
        },
        [AsymptoticConditionKind.INTEGRAL]: {
            operator: "integer",
            value: null
        }
    });

/**
 * Crea una condición inmutable con una clave canónica. La clave permite que
 * expresiones equivalentes no dupliquen el mismo supuesto en un informe.
 */
export function createAsymptoticCondition(
    kind,
    expression,
    reason = null
) {
    if (!Object.hasOwn(CONDITION_DETAILS, kind)) {
        throw new TypeError(
            "An asymptotic condition requires a supported kind."
        );
    }

    requireCostExpression(
        expression,
        "asymptotic condition expression"
    );

    const normalized =
        canonicalizeCostExpression(
            expression
        );
    const details =
        CONDITION_DETAILS[kind];

    return Object.freeze({
        kind: "asymptotic-condition",
        condition: kind,
        expression: normalized,
        operator: details.operator,
        value: details.value,
        reason,
        key: [
            kind,
            costExpressionKey(normalized)
        ].join(":"),
        text: formatConditionText(
            kind,
            normalized
        )
    });
}

export function requireAsymptoticCondition(
    condition
) {
    if (condition?.kind !== "asymptotic-condition") {
        throw new TypeError(
            "A valid asymptotic condition is required."
        );
    }
}

function formatConditionText(kind, expression) {
    const text =
        formatCostExpression(expression);
    const details =
        CONDITION_DETAILS[kind];

    return kind === AsymptoticConditionKind.INTEGRAL
        ? `${text} es entero`
        : `${text} ${details.operator} ${details.value}`;
}
