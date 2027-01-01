import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { StandardFunctionName as S, lengthSymbol } from "../../standard-library/LibraryNames.js";
import { roundingOf } from "../../standard-library/Rounding.js";
import {
    addAffine,
    constantAffine,
    isConstant,
    scaleAffine,
    subtractAffine,
    symbolAffine
} from "../algebra/AffineForm.js";
import { NEGATED_COMPARISON } from "../ir/ComparisonOperators.js";

/**
 * Forma afín sin sustituir definiciones: literales, variables, `Longitud(X)`,
 * sumas, restas, negaciones y productos por constantes.
 */
export function toAffine(node, allowLengths = true) {
    switch (node?.type) {
        case NodeTypes.NUMBER_LITERAL: {
            const value = Number(node.value);

            return Number.isFinite(value) ? constantAffine(value) : null;
        }
        case NodeTypes.IDENTIFIER:
            return symbolAffine(node.name);
        case NodeTypes.GROUP_EXPRESSION:
            return toAffine(node.expression, allowLengths);
        case NodeTypes.UNARY: {
            const operand = toAffine(node.operand ?? node.argument, allowLengths);

            if (operand == null) {
                return null;
            }

            if (node.operator === "-") {
                return scaleAffine(operand, -1);
            }

            return node.operator === "+" ? operand : null;
        }
        case NodeTypes.FUNCTION_CALL: {
            const argument = node.arguments?.[0];

            return allowLengths && node.identifier?.name === S.LENGTH &&
                node.arguments?.length === 1 &&
                argument?.type === NodeTypes.IDENTIFIER
                ? symbolAffine(lengthSymbol(argument.name))
                : null;
        }
        case NodeTypes.BINARY_EXPRESSION: {
            const left = toAffine(node.left, allowLengths);
            const right = toAffine(node.right, allowLengths);

            if (left == null || right == null) {
                return null;
            }

            if (node.operator === "+") {
                return addAffine(left, right);
            }

            if (node.operator === "-") {
                return subtractAffine(left, right);
            }

            if (node.operator === "*") {
                if (isConstant(left)) {
                    return scaleAffine(right, left.constant);
                }

                if (isConstant(right)) {
                    return scaleAffine(left, right.constant);
                }
            }

            return null;
        }
        default:
            return null;
    }
}

/**
 * Lo que garantiza una condición cierta: las comparaciones afines de una
 * conjunción (y sus negaciones), como `affine >= 0` o `affine > 0`.
 *
 * @returns {{ affine: object, strict: boolean }[]}
 */
export function conditionFacts(condition) {
    const facts = [];

    collectFacts(condition, false, facts);

    return facts;
}

function collectFacts(node, negated, facts) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            collectFacts(node.expression, negated, facts);
            return;
        case NodeTypes.LOGICAL_NOT:
            collectFacts(node.operand, !negated, facts);
            return;
        case NodeTypes.LOGICAL_EXPRESSION:
            // (a y b) da ambos hechos; no (a o b) da no a y no b.
            if (
                (node.operator === "&&" && !negated) ||
                (node.operator === "||" && negated)
            ) {
                collectFacts(node.left, negated, facts);
                collectFacts(node.right, negated, facts);
            }
            return;
        case NodeTypes.BINARY_EXPRESSION: {
            const operator = negated
                ? NEGATED_COMPARISON[node.operator]
                : node.operator;
            // Cotas afines de cada lado: exactas si el lado es afín y, si
            // tiene Piso o divisiones por constantes, una cota inferior y
            // otra superior (Piso(y) está en [y - 1, y]). De `a ≤ b` se
            // deduce `cota inferior de a ≤ cota superior de b`.
            const left = affineBounds(node.left);
            const right = affineBounds(node.right);

            if (operator == null || left == null || right == null) {
                return;
            }

            // Todo hecho se expresa como `e >= 0` o `e > 0`.
            const atLeast = (high, low, strict) => {
                facts.push({ affine: subtractAffine(high, low), strict });
            };

            switch (operator) {
                case ">":
                    atLeast(left.upper, right.lower, true);
                    break;
                case ">=":
                    atLeast(left.upper, right.lower, false);
                    break;
                case "<":
                    atLeast(right.upper, left.lower, true);
                    break;
                case "<=":
                    atLeast(right.upper, left.lower, false);
                    break;
                case "==":
                    atLeast(left.upper, right.lower, false);
                    atLeast(right.upper, left.lower, false);
                    break;
                default:
                    break;
            }
            return;
        }
        default:
            return;
    }
}

/**
 * Cotas afines `{ lower, upper }` de una expresión: iguales si es afín; con
 * redondeos y divisiones por constantes positivas, una a cada lado.
 */
export function affineBounds(node) {
    const exact = toAffine(node);

    if (exact != null) {
        return { lower: exact, upper: exact };
    }

    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            return affineBounds(node.expression);
        case NodeTypes.FUNCTION_CALL: {
            const rounding = node.arguments?.length === 1 ? roundingOf(node.identifier?.name) : null;
            const inner = rounding && affineBounds(node.arguments[0]);

            return inner == null
                ? null
                : {
                    lower: addAffine(inner.lower, constantAffine(rounding.low)),
                    upper: addAffine(inner.upper, constantAffine(rounding.high))
                };
        }
        case NodeTypes.BINARY_EXPRESSION: {
            const left = affineBounds(node.left);
            const right = affineBounds(node.right);

            if (left == null || right == null) {
                return null;
            }

            switch (node.operator) {
                case "+":
                    return {
                        lower: addAffine(left.lower, right.lower),
                        upper: addAffine(left.upper, right.upper)
                    };
                case "-":
                    return {
                        lower: subtractAffine(left.lower, right.upper),
                        upper: subtractAffine(left.upper, right.lower)
                    };
                case "/":
                case "*": {
                    const constant = isConstant(right.lower) &&
                        isConstant(right.upper) &&
                        right.lower.constant === right.upper.constant
                        ? right.lower.constant
                        : null;

                    if (constant == null || constant <= 0) {
                        return null;
                    }

                    const factor = node.operator === "/" ? 1 / constant : constant;

                    return {
                        lower: scaleAffine(left.lower, factor),
                        upper: scaleAffine(left.upper, factor)
                    };
                }
                default:
                    return null;
            }
        }
        default:
            return null;
    }
}
