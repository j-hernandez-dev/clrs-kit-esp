import { NodeTypes } from "../../ast/core/NodeTypes.js";

/**
 * Reducción euclidiana: `(a, b) → (b, a % b)`.
 *
 * El resto es menor que el divisor en valor absoluto, así que |b| decrece
 * estrictamente hasta 0. Por el teorema de Lamé, el número de pasos es
 * O(log min(a, b)) ⊆ O(log b): cada dos pasos el divisor al menos se reduce a
 * la mitad. La cota es superior; con pares de Fibonacci se alcanza, pero el
 * análisis no lo demuestra.
 */

/**
 * La llamada recursiva pasa (b, a % b) en las posiciones de (a, b).
 */
export function isEuclideanCall(callNode, parameters, measuredParameter) {
    const divisorIndex = parameters.indexOf(measuredParameter);

    if (divisorIndex < 0) {
        return false;
    }

    const args = callNode?.arguments ?? [];

    for (let dividendIndex = 0; dividendIndex < parameters.length; dividendIndex++) {
        if (dividendIndex === divisorIndex) {
            continue;
        }

        if (
            isIdentifier(args[dividendIndex], measuredParameter) &&
            isRemainder(
                args[divisorIndex],
                parameters[dividendIndex],
                measuredParameter
            )
        ) {
            return true;
        }
    }

    return false;
}

/**
 * Un cuerpo de ciclo sin ramas que deja `(a, b) = (b, a % b)`. Devuelve el
 * nombre del divisor o `null`.
 */
export function euclideanLoopDivisor(loop) {
    const statements = loop?.body?.statements ?? [];

    if (statements.some(statement => statement?.type !== NodeTypes.ASSIGNMENT)) {
        return null;
    }

    const state = new Map();
    const valueOf = node => {
        if (node?.type === NodeTypes.IDENTIFIER) {
            return state.get(node.name) ?? { kind: "initial", name: node.name };
        }

        if (
            node?.type === NodeTypes.BINARY_EXPRESSION &&
            node.operator === "%"
        ) {
            const left = valueOf(node.left);
            const right = valueOf(node.right);

            return left?.kind === "initial" && right?.kind === "initial"
                ? { kind: "remainder", dividend: left.name, divisor: right.name }
                : null;
        }

        return null;
    };

    for (const statement of statements) {
        if (statement.left?.type !== NodeTypes.IDENTIFIER) {
            return null;
        }

        state.set(statement.left.name, valueOf(statement.right));
    }

    for (const [name, value] of state) {
        if (
            value?.kind === "remainder" &&
            value.divisor === name &&
            state.get(value.dividend)?.kind === "initial" &&
            state.get(value.dividend).name === name &&
            guardTestsNonZero(loop.condition, name)
        ) {
            return name;
        }
    }

    return null;
}

function guardTestsNonZero(condition, name) {
    let node = condition;

    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }

    if (node?.type !== NodeTypes.BINARY_EXPRESSION) {
        return false;
    }

    const zero = side =>
        side?.type === NodeTypes.NUMBER_LITERAL && Number(side.value) === 0;

    return (
        (node.operator === "!=" || node.operator === ">") &&
        isIdentifier(node.left, name) &&
        zero(node.right)
    ) || (
        (node.operator === "!=" || node.operator === "<") &&
        zero(node.left) &&
        isIdentifier(node.right, name)
    );
}

function isRemainder(node, dividend, divisor) {
    let current = node;

    while (current?.type === NodeTypes.GROUP_EXPRESSION) {
        current = current.expression;
    }

    return current?.type === NodeTypes.BINARY_EXPRESSION &&
        current.operator === "%" &&
        isIdentifier(current.left, dividend) &&
        isIdentifier(current.right, divisor);
}

function isIdentifier(node, name) {
    let current = node;

    while (current?.type === NodeTypes.GROUP_EXPRESSION) {
        current = current.expression;
    }

    return current?.type === NodeTypes.IDENTIFIER && current.name === name;
}
