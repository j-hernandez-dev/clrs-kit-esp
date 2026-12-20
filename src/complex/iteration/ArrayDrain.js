import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { createIterationAnalysis } from "./IterationAnalysis.js";
import { terminatingAnalysis } from "./TerminationAnalysis.js";
import { StandardFunctionName as S, lengthSymbol } from "../../standard-library/LibraryNames.js";

function lengthOf(expr) {
    const node = unwrapGroup(expr);
    const arg = unwrapGroup(node?.arguments?.[0]);
    return node?.type === T.FUNCTION_CALL && node.identifier.name === S.LENGTH &&
        arg?.type === T.IDENTIFIER ? arg.name : null;
}

// Posiciones cuya extracción quita exactamente un elemento si Longitud > 0.
// El runtime usa splice: -1 designa el último, no una posición inválida.
export function removalPosition(index, name) {
    const at = unwrapGroup(index);
    if (at?.type === T.NUMBER_LITERAL && at.value === 0) return "front";
    if (at?.type === T.UNARY && at.operator === "-") {
        const offset = unwrapGroup(at.operand);
        if (offset?.type === T.NUMBER_LITERAL && offset.value === 1) return "tail";
    }
    const offset = unwrapGroup(at?.right);
    return at?.type === T.BINARY_EXPRESSION && at.operator === "-" &&
        lengthOf(at.left) === name && offset?.type === T.NUMBER_LITERAL &&
        offset.value === 1 ? "tail" : null;
}

function positiveLength(source) {
    const node = semanticGuard(source);
    if (node?.type === T.LOGICAL_EXPRESSION && node.operator === "&&") {
        return positiveLength(node.left) ?? positiveLength(node.right);
    }
    if (node?.type !== T.BINARY_EXPRESSION) return null;
    const left = lengthOf(node.left);
    const name = left ?? lengthOf(node.right);
    if (!name) return null;
    const variable = { type: T.IDENTIFIER, name };
    const check = comparisonFor({ ...node, [left ? "left" : "right"]: variable }, name);
    if (check?.bound.type !== T.NUMBER_LITERAL) return null;
    return (([">", "!="].includes(check.operator) && check.bound.value === 0) ||
        (check.operator === ">=" && check.bound.value === 1)) ? { name, atom: node } : null;
}

// Sólo se consume una posición si la guarda prueba que existe y el
// borrado se ejecuta siempre. Ninguna otra mutación (ni por alias) puede
// reponerla. La longitud a la entrada de una vuelta exterior es local:
// no sustituirla por la longitud original del parámetro.
export function arrayDrain(loop, entry, effects, functions) {
    if (loop.type !== T.WHILE_STATEMENT || effects.length !== 1 ||
        functions.has(S.REMOVE) || functions.has(S.LENGTH)) return null;
    const control = positiveLength(loop.condition);
    if (!control) return null;
    const { name, atom } = control;
    const { call, definite } = effects[0];
    if (!definite.has(name) || call?.identifier.name !== S.REMOVE ||
        unwrapGroup(call.arguments[0])?.name !== name ||
        !loop.body.statements.includes(call)) return null;

    for (const statement of loop.body.statements) {
        if (statement === call || statement.type === T.WRITE_STATEMENT ||
            (statement.type === T.ASSIGNMENT && statement.left.type === T.IDENTIFIER &&
                statement.left.name !== name)) continue;
        return null;
    }
    const calls = evaluatedCalls([loop.condition, ...loop.body.statements]);
    if (calls.some(item => item.node !== call && item.node.identifier.name !== S.LENGTH)) return null;
    const position = removalPosition(call.arguments[1], name);
    if (!position) return null;
    const front = position === "front";

    const size = entry.lengths.get(name)?.cost;
    const tight = atom === semanticGuard(loop.condition);
    const evidence = [`Cada vuelta consume una posición de ${name} sin reponerla.`];
    const rank = Cost.call(S.LENGTH, [Cost.symbol(name)]);
    const termination = terminatingAnalysis({
        rankingKind: "remaining-elements", rankingFunction: rank, evidence, location: loop.location
    });
    const result = createIterationAnalysis({
        kind: size ? "symbolic" : "unknown",
        progression: "additive", variable: lengthSymbol(name),
        iterations: size ?? Cost.unknown("Longitud a la entrada del ciclo consumidor."),
        exact: Boolean(size && tight), boundKind: size && tight ? "tight" : "upper",
        termination, location: loop.location
    });
    return Object.freeze({ ...result, drain: Object.freeze({ name, front, size, tight, call }) });
}
