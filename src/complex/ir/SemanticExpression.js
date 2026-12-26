import { NodeTypes } from "../../ast/core/NodeTypes.js";

export const COMPARISON_INVERSE = Object.freeze({
    "<": ">",
    "<=": ">=",
    ">": "<",
    ">=": "<=",
    "!=": "!="
});

// Las proyecciones devuelven nodos del AST, no expresiones que deban ejecutarse.
export function unwrapGroup(node) {
    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }
    return node;
}

/** El nodo, quitados los paréntesis, es la variable `name`. */
export function isIdentifier(node, name) {
    const value = unwrapGroup(node);

    return value?.type === NodeTypes.IDENTIFIER && value.name === name;
}

/** Condiciones que deben cumplirse todas: las partes de `a y b y c`. */
export function conjunctionAtoms(condition) {
    const node = unwrapGroup(condition);

    return node?.type === NodeTypes.LOGICAL_EXPRESSION && node.operator === "&&"
        ? [...conjunctionAtoms(node.left), ...conjunctionAtoms(node.right)]
        : node == null ? [] : [node];
}

/**
 * Sólo en posición de guarda: el operando restante siempre se evalúa una vez
 * y decide la misma rama. No se descartan llamadas ni operandos absorbentes.
 */
export function semanticGuard(source) {
    let node = unwrapGroup(source);
    while (node?.type === NodeTypes.LOGICAL_EXPRESSION || node?.type === NodeTypes.LOGICAL_NOT) {
        if (node.type === NodeTypes.LOGICAL_NOT) {
            const inner = unwrapGroup(node.operand);
            if (inner?.type !== NodeTypes.LOGICAL_NOT) {
                break;
            }
            node = unwrapGroup(inner.operand);
            continue;
        }
        const left = unwrapGroup(node.left);
        const right = unwrapGroup(node.right);
        if (isNeutral(left, node.operator)) {
            node = right;
        } else if (isNeutral(right, node.operator)) {
            node = left;
        } else {
            break;
        }
    }
    return node;
}

function isNeutral(node, operator) {
    return node?.type === NodeTypes.BOOLEAN_LITERAL && (
        operator === "&&" && node.value === "TRUE" ||
        operator === "||" && node.value === "FALSE"
    );
}

// Orientar una relación matemática no reordena la evaluación de sus operandos.
export function comparisonFor(source, variable) {
    const guard = semanticGuard(source);
    if (
        guard?.type !== NodeTypes.BINARY_EXPRESSION ||
        !Object.hasOwn(COMPARISON_INVERSE, guard.operator)
    ) {
        return null;
    }
    const left = unwrapGroup(guard.left);
    const right = unwrapGroup(guard.right);
    const direct = left?.type === NodeTypes.IDENTIFIER && left.name === variable;
    const reverse = right?.type === NodeTypes.IDENTIFIER && right.name === variable;
    if (direct === reverse) {
        return null;
    }
    return {
        operator: direct ? guard.operator : COMPARISON_INVERSE[guard.operator],
        bound: direct ? right : left
    };
}
