import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { evaluatedEntries } from "../ir/ExpressionEvaluation.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { calledFunctionName } from "../algebra/InternalNameMark.js";

// Conservar la longitud no basta para conservar una matriz: A[0] = B
// no alarga A pero puede cambiar el ancho de una fila. Exigir que no
// haya escrituras indirectas, tampoco en las funciones auxiliares.
function readDependencies(node, calls) {
    if (!node || typeof node !== "object") return true;
    if (node.type === T.READ_STATEMENT ||
        (node.type === T.ASSIGNMENT && node.left.type === T.ACCESS)) return false;
    if (node.type === T.FUNCTION_CALL) calls.add(node.identifier.name);
    return evaluatedEntries(node).every(([key, item]) =>
        key === "location" || readDependencies(item, calls));
}

// La forma no identifica objetos: Copiar y el parámetro comparten medida,
// pero la memoria abstracta sigue distinguiendo una copia de un alias.
function forwarded(expr, parameters, known) {
    if (!expr) return -1;
    if (expr.kind === "group") return forwarded(expr.expression, parameters, known);
    if (expr.kind === "symbol") return parameters.indexOf(expr.name);
    if (expr.kind !== "call") return -1;
    const name = calledFunctionName(expr.name);
    const source = name === S.COPY ? 0 : known.get(name)?.source;
    if (source == null || known.get(name)?.index != null) return -1;
    return forwarded(expr.args[source], parameters, known);
}

function projection(node, summary, known) {
    if (!summary?.transparent) return null;
    const { parameters, returns } = summary;
    const body = node.body.statements;
    const only = body.length === 1 && body[0].type === T.RETURN_STATEMENT
        ? unwrapGroup(body[0].expression) : null;
    if (only?.type === T.ACCESS && only.indexes.length === 1) {
        const source = parameters.indexOf(only.identifier.name);
        const at = unwrapGroup(only.indexes[0]);
        const index = at.type === T.IDENTIFIER ? parameters.indexOf(at.name) : -1;
        return node.parameters[source]?.dimensions?.length === 2 && index >= 0 ? { source, index } : null;
    }
    const sources = returns.map(item => forwarded(item.expression, parameters, known));
    const source = sources[0];
    return node.parameters[source]?.dimensions?.length && sources.every(i => i === source)
        ? { source } : null;
}

// Punto fijo creciente: una llamada opaca o un ciclo de dependencias no
// se certifican por ausencia de información. El orden del archivo no importa.
export function shapeContracts(ast, builtins, summaries) {
    let readOnly = new Set(builtins);
    const shapes = new Map();
    const pending = [];
    for (const node of ast.statements) {
        if (node.type !== T.FUNCTION_DECLARATION) continue;
        const calls = new Set();
        if (readDependencies(node.body, calls)) pending.push({ node, calls: [...calls] });
    }
    for (let round = 0; round < 16; round++) {
        const ready = pending.filter(({ node, calls }) => !readOnly.has(node.identifier.name) &&
            calls.every(name => readOnly.has(name)));
        if (!ready.length) break;
        for (const { node } of ready) {
            const shape = projection(node, summaries?.get(node), shapes);
            if (shape) shapes.set(node.identifier.name, shape);
        }
        readOnly = new Set([...readOnly, ...ready.map(item => item.node.identifier.name)]);
    }
    return { readOnly, shapes };
}
