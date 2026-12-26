import {
    CostExpressionKind,
    costExpressionKey,
    requireCostExpression
} from "./CostExpression.js";
import {
    CostExpressionFactory as Cost
} from "./CostExpressionFactory.js";
import {
    simplifySymbolicSummation
} from "../summation/SymbolicSummation.js";
import {
    normalizePolynomialExpression,
    polynomialToCostExpression
} from "./NormalizedPolynomial.js";
import { guiDataMeasureReplacement } from "../gui/GuiCostMeasures.js";
import { LENGTH_VALUE } from "../LibraryCallContracts.js";
import { memoizeByIdentity } from "./IdentityMemo.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { affineOfCost } from "./CostAffineForm.js";
import { isConstant, subtractAffine, symbolAffine } from "./AffineForm.js";
import { mapCostParts } from "./CostExpressionParts.js";
import { getRecurrenceCallMetadata, withRecurrenceCallMetadata } from "./RecurrenceCallMetadata.js";

/**
 * Simplificador deliberadamente conservador. Sólo aplica identidades
 * algebraicas válidas sin inferir todavía crecimiento asintótico.
 */
export class CostExpressionSimplifier {

    simplify = memoizeByIdentity(expression => {
        requireCostExpression(expression);

        switch (expression.kind) {
            case CostExpressionKind.SUM:
                return this.simplifySum(
                    expression.terms
                );
            case CostExpressionKind.SUMMATION:
                return simplifySymbolicSummation(
                    expression,
                    item => this.simplify(item)
                );
            case CostExpressionKind.DIFFERENCE:
                return this.simplifyDifference(
                    expression
                );
            case CostExpressionKind.PRODUCT:
                return this.simplifyProduct(
                    expression.factors
                );
            case CostExpressionKind.QUOTIENT:
                return this.simplifyQuotient(
                    expression
                );
            case CostExpressionKind.GROUP:
                return this.simplify(
                    expression.expression
                );
            case CostExpressionKind.POWER:
                return this.simplifyPower(
                    expression
                );
            case CostExpressionKind.CALL:
                return simplifyCall(
                    expression,
                    argument =>
                        this.simplify(
                            argument
                        )
                );
            case CostExpressionKind.MAXIMUM:
                return this.simplifyExtremum(
                    expression.expressions,
                    "maximum"
                );
            case CostExpressionKind.MINIMUM:
                return this.simplifyExtremum(
                    expression.expressions,
                    "minimum"
                );
            default:
                return mapCostParts(expression, this.simplify);
        }
    });

    simplifySum(terms) {
        const flattened = [];

        for (const term of terms) {
            const simplified =
                this.simplify(term);

            if (
                simplified.kind ===
                CostExpressionKind.SUM
            ) {
                flattened.push(
                    ...simplified.terms
                );
            } else {
                flattened.push(simplified);
            }
        }

        const coefficients = new Map();
        let numericConstant = 0;

        for (const term of flattened) {
            const {
                coefficient,
                base
            } = this.extractCoefficient(
                term
            );

            if (base == null) {
                numericConstant +=
                    coefficient;
                continue;
            }

            const key =
                costExpressionKey(base);
            const existing =
                coefficients.get(key);

            if (existing == null) {
                coefficients.set(
                    key,
                    {
                        base,
                        coefficient
                    }
                );
            } else {
                existing.coefficient +=
                    coefficient;
            }
        }

        if (
            flattened.some(term =>
                term.kind ===
                CostExpressionKind.DIFFERENCE
            )
        ) {
            const polynomial =
                normalizePolynomialExpression(
                    Cost.sum(flattened)
                );

            if (polynomial != null) {
                return polynomialToCostExpression(
                    polynomial
                );
            }
        }

        const simplifiedTerms = [];

        for (
            const {
                base,
                coefficient
            }
            of coefficients.values()
        ) {
            if (coefficient === 0) {
                continue;
            }

            simplifiedTerms.push(
                coefficient === 1
                    ? base
                    : this.simplifyProduct([
                        Cost.constant(
                            coefficient
                        ),
                        base
                    ])
            );
        }

        if (numericConstant !== 0) {
            simplifiedTerms.push(
                Cost.constant(
                    numericConstant
                )
            );
        }

        if (simplifiedTerms.length === 0) {
            return Cost.constant(0);
        }

        if (simplifiedTerms.length === 1) {
            return simplifiedTerms[0];
        }

        return Cost.sum(simplifiedTerms);
    }

    simplifyDifference(expression) {
        const left =
            this.simplify(
                expression.left
            );
        const right =
            this.simplify(
                expression.right
            );

        if (
            left.kind ===
                CostExpressionKind.CONSTANT &&
            right.kind ===
                CostExpressionKind.CONSTANT
        ) {
            return Cost.constant(
                left.value -
                right.value
            );
        }

        if (
            right.kind ===
                CostExpressionKind.CONSTANT &&
            right.value === 0
        ) {
            return left;
        }

        if (
            costExpressionKey(left) ===
            costExpressionKey(right)
        ) {
            return Cost.constant(0);
        }

        const polynomial =
            normalizePolynomialExpression(
                Cost.difference(
                    left,
                    right
                )
            );

        if (polynomial != null) {
            return polynomialToCostExpression(
                polynomial
            );
        }

        const affineConstant =
            constantDifference(
                left,
                right
            );

        if (affineConstant != null) {
            return Cost.constant(
                affineConstant
            );
        }

        return Cost.difference(
            left,
            right
        );
    }

    simplifyProduct(factors) {
        const flattened = [];
        let numericConstant = 1;

        for (const factor of factors) {
            const simplified =
                this.simplify(factor);

            if (
                simplified.kind ===
                CostExpressionKind.CONSTANT
            ) {
                numericConstant *=
                    simplified.value;
                continue;
            }

            if (
                simplified.kind ===
                CostExpressionKind.PRODUCT
            ) {
                flattened.push(
                    ...simplified.factors
                );
            } else {
                flattened.push(simplified);
            }
        }

        if (numericConstant === 0) {
            return Cost.constant(0);
        }

        // No hay potencias que combinar con menos de dos factores
        // simbólicos. Evitar la clave JSON de un subárbol completo.
        if (flattened.length === 0) return Cost.constant(numericConstant);
        if (flattened.length === 1) {
            return numericConstant === 1 ? flattened[0] :
                Cost.product([Cost.constant(numericConstant), flattened[0]]);
        }

        const powers = new Map();

        for (const factor of flattened) {
            const key =
                costExpressionKey(factor);
            const existing =
                powers.get(key);

            if (existing == null) {
                powers.set(
                    key,
                    {
                        factor,
                        exponent: 1
                    }
                );
            } else {
                existing.exponent += 1;
            }
        }

        const simplifiedFactors = [];

        if (numericConstant !== 1) {
            simplifiedFactors.push(
                Cost.constant(
                    numericConstant
                )
            );
        }

        for (
            const {
                factor,
                exponent
            }
            of powers.values()
        ) {
            simplifiedFactors.push(
                exponent === 1
                    ? factor
                    : Cost.power(
                        factor,
                        Cost.constant(
                            exponent
                        )
                    )
            );
        }

        if (simplifiedFactors.length === 0) {
            return Cost.constant(1);
        }

        if (simplifiedFactors.length === 1) {
            return simplifiedFactors[0];
        }

        return Cost.product(
            simplifiedFactors
        );
    }

    simplifyQuotient(expression) {
        const numerator =
            this.simplify(
                expression.numerator
            );
        const denominator =
            this.simplify(
                expression.denominator
            );

        if (
            numerator.kind ===
                CostExpressionKind.CONSTANT &&
            numerator.value === 0
        ) {
            return Cost.constant(0);
        }

        if (
            denominator.kind ===
                CostExpressionKind.CONSTANT &&
            denominator.value === 1
        ) {
            return numerator;
        }

        if (
            numerator.kind ===
                CostExpressionKind.CONSTANT &&
            denominator.kind ===
                CostExpressionKind.CONSTANT &&
            denominator.value !== 0
        ) {
            return Cost.constant(
                numerator.value /
                denominator.value
            );
        }

        if (
            costExpressionKey(numerator) ===
            costExpressionKey(denominator)
        ) {
            return Cost.constant(1);
        }

        return Cost.quotient(
            numerator,
            denominator
        );
    }

    simplifyPower(expression) {
        const base =
            this.simplify(
                expression.base
            );
        const exponent =
            this.simplify(
                expression.exponent
            );

        if (
            exponent.kind ===
            CostExpressionKind.CONSTANT
        ) {
            if (exponent.value === 0) {
                return Cost.constant(1);
            }

            if (exponent.value === 1) {
                return base;
            }

            if (
                base.kind ===
                CostExpressionKind.CONSTANT
            ) {
                return Cost.constant(
                    base.value **
                    exponent.value
                );
            }
        }

        return Cost.power(
            base,
            exponent
        );
    }

    simplifyExtremum(
        expressions,
        operation
    ) {
        const unique = new Map();

        for (const expression of expressions) {
            const simplified =
                this.simplify(expression);

            unique.set(
                costExpressionKey(
                    simplified
                ),
                simplified
            );
        }

        const items = [
            ...unique.values()
        ];

        if (
            items.every(item =>
                item.kind ===
                CostExpressionKind.CONSTANT
            )
        ) {
            return Cost.constant(
                Math[
                    operation === "minimum"
                        ? "min"
                        : "max"
                ](
                    ...items.map(
                        item =>
                            item.value
                    )
                )
            );
        }

        return items.length === 1
            ? items[0]
            : operation === "minimum"
                ? Cost.minimum(items)
                : Cost.maximum(items);
    }

    extractCoefficient(expression) {
        if (
            expression.kind ===
            CostExpressionKind.CONSTANT
        ) {
            return {
                coefficient:
                    expression.value,
                base: null
            };
        }

        if (
            expression.kind !==
                CostExpressionKind.PRODUCT
        ) {
            return {
                coefficient: 1,
                base: expression
            };
        }

        let coefficient = 1;
        const factors = [];

        for (
            const factor
            of expression.factors
        ) {
            if (
                factor.kind ===
                CostExpressionKind.CONSTANT
            ) {
                coefficient *=
                    factor.value;
            } else {
                factors.push(factor);
            }
        }

        if (factors.length === 0) {
            return {
                coefficient,
                base: null
            };
        }

        return {
            coefficient,
            base:
                factors.length === 1
                    ? factors[0]
                    : Cost.product(
                        factors
                    )
        };
    }
}

/** `left - right` si es una constante. */
function constantDifference(left, right) {
    const leftForm = linearForm(left);
    const rightForm = linearForm(right);

    if (leftForm == null || rightForm == null) {
        return null;
    }

    const difference = subtractAffine(leftForm, rightForm);

    return isConstant(difference) ? difference.constant : null;
}

function linearForm(expression) {
    return affineOfCost(expression, part =>
        part.kind === CostExpressionKind.SYMBOL ? symbolAffine(part.name) : null
    );
}

const costExpressionSimplifier =
    new CostExpressionSimplifier();

export function simplifyCostExpression(
    expression
) {
    return costExpressionSimplifier
        .simplify(expression);
}

function simplifyCall(
    expression,
    simplify
) {
    const call =
        Cost.call(
            expression.name,
            expression.args.map(
                simplify
            )
        );
    const guiMeasure = guiDataMeasureReplacement(call);
    if (guiMeasure) { return guiMeasure; }
    if (call.name === S.LENGTH && call.args[0]?.kind === "call" && call.args[0].name === LENGTH_VALUE) {
        return call.args[0].args[0];
    }

    return withRecurrenceCallMetadata(call, getRecurrenceCallMetadata(expression));
}
