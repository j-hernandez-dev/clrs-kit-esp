import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { unwrapGroup } from "./SemanticExpression.js";

// null significa que ambas verdades siguen siendo posibles. Resolver el valor
// de X y FALSO no autoriza a quitar la evaluación (ni los efectos) de X.
export function logicalValue(operator, left, evaluateRight) {
    if (operator !== "&&" && operator !== "||") return null;
    const stop = operator === "||";
    if (left === stop) return stop;
    const right = evaluateRight();
    if (right === stop) return stop;
    return left == null ? null : right;
}

function literal(node) {
    const value = unwrapGroup(node);
    if (value?.type === T.BOOLEAN_LITERAL) return value.value === true || value.value === "TRUE";
    if (value?.type === T.NUMBER_LITERAL && Number.isFinite(Number(value.value))) return Number(value.value);
    return null;
}

// Sólo literales y valores acreditados en este punto del flujo. No invocar
// funciones ni asumir que una medida es estable.
export function staticTruth(source, known) {
    const node = unwrapGroup(source);
    if (node?.type === T.IDENTIFIER) return known?.(node) ?? null;
    if (node?.type === T.LOGICAL_NOT) {
        const value = staticTruth(node.operand, known);
        return value == null ? null : !value;
    }
    if (node?.type === T.LOGICAL_EXPRESSION) {
        return logicalValue(node.operator, staticTruth(node.left, known), () => staticTruth(node.right, known))
            ?? known?.(node) ?? null;
    }
    if (node?.type === T.BINARY_EXPRESSION) {
        const a = literal(node.left);
        const b = literal(node.right);
        if (a == null || b == null) return known?.(node) ?? null;
        switch (node.operator) {
            case "==": return a === b;
            case "!=": return a !== b;
            case "<": return a < b;
            case "<=": return a <= b;
            case ">": return a > b;
            case ">=": return a >= b;
            default: return null;
        }
    }
    const value = literal(node);
    return value == null ? null : Boolean(value);
}

export function skipsRight(node) {
    return node.type === T.LOGICAL_EXPRESSION &&
        staticTruth(node.left) === (node.operator === "||");
}

// Para recorridos de efectos posibles (CFG, memoria y resúmenes). Nunca se
// modifica el AST: se conservan las identidades y las ubicaciones originales.
export function evaluatedEntries(node) {
    const entries = Object.entries(node);
    return skipsRight(node) ? entries.filter(([key]) => key !== "right") : entries;
}

// Los argumentos se evalúan de izquierda a derecha antes de su llamada.
// Una guarda sin resolver condiciona sólo el operando derecho, no el resto
// de la instrucción. Se acumulan guardas, sin enumerar combinaciones de rutas.
export function evaluatedCalls(source, known) {
    const calls = [];
    function visit(node, guards) {
        if (node == null || typeof node !== "object" || node.type === T.FUNCTION_DECLARATION) return;
        if (Array.isArray(node)) {
            for (const item of node) visit(item, guards);
            return;
        }
        if (node.type === T.LOGICAL_EXPRESSION) {
            visit(node.left, guards);
            const left = staticTruth(node.left, known);
            const truth = node.operator === "&&";
            if (left === truth) visit(node.right, guards);
            else if (left == null) visit(node.right, [...guards, { condition: node.left, truth }]);
            return;
        }
        for (const [key, child] of Object.entries(node)) {
            if (key !== "location" && key !== "identifier" && key !== "body" &&
                key !== "thenBlock" && key !== "elseBlock" && key !== "elseIfBranches") visit(child, guards);
        }
        if (node.type === T.FUNCTION_CALL) calls.push({ node, guards });
    }
    visit(source, []);
    return calls;
}

/** Visita `value` y lo que se evalúa dentro de él (ver `evaluatedEntries`). */
export function walkEvaluated(value, visit) {
    if (Array.isArray(value)) {
        value.forEach(item => walkEvaluated(item, visit));
        return;
    }

    if (value == null || typeof value !== "object") {
        return;
    }

    if (typeof value.type === "string") {
        visit(value);
    }

    for (const [key, item] of evaluatedEntries(value)) {
        if (key !== "location") {
            walkEvaluated(item, visit);
        }
    }
}
