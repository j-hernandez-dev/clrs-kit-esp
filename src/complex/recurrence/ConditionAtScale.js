import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { isComparison } from "../ir/ComparisonOperators.js";
import { createFunctionIR } from "../ir/FunctionIR.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import { SymbolicValueResolver } from "../iteration/SymbolicValueResolver.js";
import { addAffine, affineFromCostExpression, scaleAffine } from "./AffineExpression.js";

/** Valor de una condición cuando la medida de la recursión es grande. */

export const EPSILON = 1e-9;

export function guardOf(constraint) {
    return constraint?.guard ?? semanticGuard(constraint?.condition);
}

export function conditionPossibilitiesAtScale(
    node,
    measure,
    resolver = null
) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        const operand =
            conditionPossibilitiesAtScale(
                node.operand,
                measure,
                resolver
            );

        return {
            related: operand.related,
            understood: operand.understood,
            canTrue: operand.canFalse,
            canFalse: operand.canTrue
        };
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left =
            conditionPossibilitiesAtScale(
                node.left,
                measure,
                resolver
            );
        const right =
            conditionPossibilitiesAtScale(
                node.right,
                measure,
                resolver
            );

        if (node.operator === "&&") {
            return {
                related:
                    left.related || right.related,
                understood:
                    left.understood &&
                    right.understood,
                canTrue:
                    left.canTrue &&
                    right.canTrue,
                canFalse:
                    left.canFalse ||
                    right.canFalse
            };
        }

        if (node.operator === "||") {
            return {
                related:
                    left.related || right.related,
                understood:
                    left.understood &&
                    right.understood,
                canTrue:
                    left.canTrue ||
                    right.canTrue,
                canFalse:
                    left.canFalse &&
                    right.canFalse
            };
        }

        return unknownCondition(
            left.related || right.related
        );
    }

    const residue = residueConditionAtScale(
        node,
        measure,
        resolver
    );

    if (residue != null) {
        return residue;
    }

    const classification = conditionAtScale(
        node,
        measure,
        resolver
    );

    if (classification.value == null) {
        return classification.related
            ? unknownCondition(true)
            : {
                related: false,
                understood: true,
                canTrue: true,
                canFalse: true
            };
    }

    return definiteCondition(
        classification.value,
        classification.related
    );
}

/**
 * `(m + b) % c == d` con c >= 2 y 0 <= d < c, enteros: tanto la igualdad como
 * su negación se cumplen para medidas m arbitrariamente grandes (cada residuo
 * se repite cada c valores). Una guarda de paridad no acota la recursión.
 */
function residueConditionAtScale(
    node,
    measure,
    resolver
) {
    if (
        node?.type !== NodeTypes.BINARY_EXPRESSION ||
        (node.operator !== "==" && node.operator !== "!=") ||
        measure?.affine == null
    ) {
        return null;
    }

    const [modulo, residue] =
        node.left?.type === NodeTypes.BINARY_EXPRESSION &&
        node.left.operator === "%"
            ? [node.left, node.right]
            : node.right?.type === NodeTypes.BINARY_EXPRESSION &&
                node.right.operator === "%"
                ? [node.right, node.left]
                : [null, null];

    if (modulo == null) {
        return null;
    }

    const dividend = affineFromAst(modulo.left, resolver);
    const divisor = constantFromAst(modulo.right, resolver);
    const value = constantFromAst(residue, resolver);
    const relation = dividend == null
        ? null
        : proportionalToMeasure(dividend, measure.affine);

    if (
        relation == null ||
        Math.abs(relation.scale - 1) >= EPSILON ||
        !Number.isInteger(normalizeZero(relation.offset)) ||
        !Number.isInteger(divisor) ||
        divisor < 2 ||
        !Number.isInteger(value) ||
        value < 0 ||
        value >= divisor
    ) {
        return null;
    }

    return {
        related: true,
        understood: true,
        canTrue: true,
        canFalse: true
    };
}

function constantFromAst(node, resolver) {
    const affine = affineFromAst(node, resolver);

    return affine != null &&
        Object.values(affine.coefficients).every(coefficient =>
            Math.abs(coefficient) < EPSILON
        )
        ? normalizeZero(affine.constant)
        : null;
}

export function definiteCondition(value, related) {
    return {
        related,
        understood: true,
        canTrue: value === true,
        canFalse: value === false
    };
}

function unknownCondition(related) {
    return {
        related,
        understood: false,
        canTrue: true,
        canFalse: true
    };
}

export function normalizeZero(value) {
    return Math.abs(value) < EPSILON ? 0 : value;
}

export function conditionAtScale(
    node,
    measure,
    resolver = null
) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        const operand = conditionAtScale(
            node.operand,
            measure,
            resolver
        );

        return {
            related: operand.related,
            value:
                operand.value == null
                    ? null
                    : !operand.value
        };
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left = conditionAtScale(
            node.left,
            measure,
            resolver
        );
        const right = conditionAtScale(
            node.right,
            measure,
            resolver
        );

        return {
            related:
                left.related || right.related,
            value: logicalValue(
                node.operator,
                left.value,
                right.value
            )
        };
    }

    if (
        node?.type !==
            NodeTypes.BINARY_EXPRESSION ||
        !isComparison(node.operator)
    ) {
        return {
            related: false,
            value: null
        };
    }

    const left = affineFromAst(
        node.left,
        resolver
    );
    const right = affineFromAst(
        node.right,
        resolver
    );

    if (left == null || right == null) {
        return {
            related:
                mentionsOnlyMeasure(
                    node,
                    measure
                ),
            value: null
        };
    }

    const difference = addAffine(
        left,
        scaleAffine(right, -1)
    );
    const relation = proportionalToMeasure(
        difference,
        measure.affine
    );

    if (relation == null) {
        return {
            related:
                mentionsOnlyMeasure(
                    node,
                    measure
                ),
            value: null
        };
    }

    const sign = Math.sign(relation.scale);

    return {
        related: true,
        value: comparisonAtInfinity(
            node.operator,
            sign
        )
    };
}

export function affineFromAst(node, resolver = null) {
    if (node == null) {
        return null;
    }

    const activeResolver =
        resolver ??
        new SymbolicValueResolver();
    const expression =
        activeResolver.resolve(node);

    return affineFromCostExpression(
        expression
    );
}

export function collectLoopScaleFacts(functionNode, measure, ir = createFunctionIR(functionNode)) {
    const facts = new WeakMap();
    if (measure?.affine == null) {
        return facts;
    }
    for (const { source, guard, counting } of ir.loops) {
        if (counting == null) {
            continue;
        }
        const resolver = new SymbolicValueResolver();
        resolver.assign(counting.variable, counting.initializer.right);
        const condition = conditionAtScale(guard, measure, resolver);
        if (condition.related && condition.value != null) {
            facts.set(source.condition, condition.value);
        }
    }
    return facts;
}

export function proportionalToMeasure(
    expression,
    measure
) {
    const names = new Set([
        ...Object.keys(expression.coefficients),
        ...Object.keys(measure.coefficients)
    ]);
    let scale = null;

    for (const name of names) {
        const current =
            measure.coefficients[name] ?? 0;
        const candidate =
            expression.coefficients[name] ?? 0;

        if (Math.abs(current) < EPSILON) {
            if (Math.abs(candidate) >= EPSILON) {
                return null;
            }

            continue;
        }

        const next = candidate / current;

        if (
            scale != null &&
            Math.abs(scale - next) >= EPSILON
        ) {
            return null;
        }

        scale = next;
    }

    if (scale == null || Math.abs(scale) < EPSILON) {
        return null;
    }

    return {
        scale,
        offset:
            expression.constant -
            scale * measure.constant
    };
}

function comparisonAtInfinity(operator, sign) {
    switch (operator) {
        case ">":
        case ">=":
            return sign > 0;
        case "<":
        case "<=":
            return sign < 0;
        case "==":
            return false;
        case "!=":
            return true;
        default:
            return null;
    }
}

export function logicalValue(operator, left, right) {
    if (operator === "&&") {
        if (left === false || right === false) {
            return false;
        }

        return left === true && right === true
            ? true
            : null;
    }

    if (operator === "||") {
        if (left === true || right === true) {
            return true;
        }

        return left === false && right === false
            ? false
            : null;
    }

    return null;
}

function mentionsOnlyMeasure(node, measure) {
    const names = new Set(
        Object.keys(
            measure?.affine
                ?.coefficients ?? {}
        )
    );

    const identifiers = collectIdentifiers(node);

    return (
        identifiers.length > 0 &&
        identifiers.every(name =>
            names.has(name)
        )
    );
}

function collectIdentifiers(node, result = []) {
    if (node == null || typeof node !== "object") {
        return result;
    }

    if (node.type === NodeTypes.IDENTIFIER) {
        result.push(node.name);
        return result;
    }

    // `A[i]` es un dato: su valor no depende de la medida aunque el índice
    // sí (`A[i] != A[j]` puede valer o no con cualquier tamaño).
    if (node.type === NodeTypes.ACCESS) {
        result.push(`${node.identifier?.name ?? "?"}[]`);
        return result;
    }

    for (const [key, value] of Object.entries(node)) {
        if (key === "location" || key === "identifier") {
            continue;
        }

        if (Array.isArray(value)) {
            value.forEach(item =>
                collectIdentifiers(item, result)
            );
        } else {
            collectIdentifiers(value, result);
        }
    }

    return result;
}
