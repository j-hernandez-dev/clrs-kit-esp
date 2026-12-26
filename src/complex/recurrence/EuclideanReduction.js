import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { semanticGuard, unwrapGroup, isIdentifier } from "../ir/SemanticExpression.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { entryNameOf, isEntryCopy } from "../ParameterEntryValues.js";

/**
 * Reducción euclidiana: `(a, b) → (b, a % b)`.
 *
 * El resto es menor que el divisor en valor absoluto, así que |b| decrece
 * estrictamente hasta 0. Por el teorema de Lamé, el número de pasos es
 * O(log min(a, b)) ⊆ O(log b): cada dos pasos el divisor al menos se reduce a
 * la mitad. El techo es universal. Para ajustarlo hacen falta dos
 * entradas libres y que la reducción se repita hasta llegar a cero.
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
    return loopReduction(loop)?.divisor ?? null;
}

function loopReduction(loop) {
    const statements = loop?.body?.statements ?? [];

    if (statements.some(statement => statement?.type !== NodeTypes.ASSIGNMENT)) {
        return null;
    }

    const state = new Map();
    const valueOf = source => {
        const node = unwrapGroup(source);
        if (node?.type === NodeTypes.IDENTIFIER) {
            return state.has(node.name) ? state.get(node.name) : { kind: "initial", name: node.name };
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
            return { dividend: value.dividend, divisor: name };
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

// Para cada b grande, a = b + ⌊b/φ⌋ aproxima (φb,b). Durante
// t ≤ log_φ(b)/3 restas, el error crece como O(φ^t) y el resto
// ideal es b/φ^t. Los restos siguen positivos y decrecientes:
// los cocientes son 1 y hay Ω(log b) reducciones. No se extrapola
// una muestra ni se exige que el tamaño sea un número de Fibonacci.
function families(dividend, divisor) {
    return Object.freeze({
        dividend, divisor,
        cheap: `${dividend} = 2·${divisor} (el primer residuo es cero)`,
        costly: `${dividend} = ${divisor} + ⌊${divisor}/φ⌋ (una cantidad logarítmica de cocientes iniciales iguales a 1)`
    });
}

export function euclideanLoopFamilies(fn, loop) {
    const reduction = loopReduction(loop);
    if (!reduction || fn.body.statements.find(statement => !isEntryCopy(statement)) !== loop ||
        evaluatedCalls(loop.body.statements).length) return null;
    // El ciclo reasigna los dos operandos: las familias fijan su valor de entrada.
    const [dividend, divisor] = [reduction.dividend, reduction.divisor].map(name => entryNameOf(fn, name));
    const inputs = fn.parameters.filter(p => !p.dimensions?.length).map(p => p.identifier.name);
    return inputs.includes(dividend) && inputs.includes(divisor) ? families(dividend, divisor) : null;
}

// El teorema no prueba que toda función que use % tenga esos extremos.
// Se exige un único paso, sin desvíos, trabajo adicional ni otra salida.
export function euclideanRecursion(fn, measure) {
    const params = fn?.parameters;
    if (params?.length !== 2 || params.some(p => p.dimensions?.length) ||
        measure?.kind !== "parameter") return null;
    const names = params.map(p => p.identifier.name);
    const b = measure.parameter;
    const a = names.find(name => name !== b);
    const [branch, tail, other] = fn.body.statements;
    if (!a || other || branch?.type !== NodeTypes.IF_STATEMENT || branch.elseIfBranches.length ||
        branch.thenBlock.statements.length !== 1 || (branch.elseBlock &&
            (tail || branch.elseBlock.statements.length !== 1))) return null;
    const guard = semanticGuard(branch.condition);
    const left = unwrapGroup(guard?.left);
    const right = unwrapGroup(guard?.right);
    const zero = x => x?.type === NodeTypes.NUMBER_LITERAL && x.value === 0;
    if (!((isIdentifier(left, b) && zero(right)) || (zero(left) && isIdentifier(right, b))) ||
        !["==", "!="].includes(guard.operator)) return null;
    const paths = [branch.thenBlock.statements[0], tail ?? branch.elseBlock?.statements[0]];
    const [base, step] = guard.operator === "==" ? paths : paths.reverse();
    if (base?.type !== NodeTypes.RETURN_STATEMENT || step?.type !== NodeTypes.RETURN_STATEMENT ||
        evaluatedCalls(base).length) return null;
    const call = unwrapGroup(step.expression);
    return call?.type === NodeTypes.FUNCTION_CALL && call.identifier.name === fn.identifier.name &&
        isEuclideanCall(call, names, b) ? families(a, b) : null;
}
