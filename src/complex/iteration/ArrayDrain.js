import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { createIterationAnalysis } from "./IterationAnalysis.js";
import { terminatingAnalysis } from "./TerminationAnalysis.js";
import { StandardLibraryCost, getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import { StandardFunctionName as S, lengthSymbol } from "../../standard-library/LibraryNames.js";

function lengthOf(expr) {
    const node = unwrapGroup(expr);
    const arg = unwrapGroup(node?.arguments?.[0]);
    return node?.type === T.FUNCTION_CALL && node.identifier.name === S.LENGTH &&
        arg?.type === T.IDENTIFIER ? arg.name : null;
}

// Posiciones cuya extracción quita exactamente un elemento si Longitud > 0.
// El runtime usa splice: -1 designa el último, no una posición inválida.
function removalPosition(index, name) {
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

/** De qué extremo quita esta llamada un elemento de `name`: "front", "tail" o null. */
export function removedEnd(call, name) {
    return call.identifier.name === S.TAKE_LAST ? "tail"
        : call.identifier.name === S.REMOVE ? removalPosition(call.arguments[1], name) : null;
}

/** Si una instrucción del ciclo ejecuta siempre la extracción. Lo que se extrae también se puede escribir, guardar, sumar o añadir a otro. */
function alwaysRemoves(statement, call) {
    return statement === call || call.identifier.name === S.TAKE_LAST &&
        [T.WRITE_STATEMENT, T.ASSIGNMENT, T.FUNCTION_CALL].includes(statement.type) &&
        evaluatedCalls(statement).some(({ node, guards }) => node === call && guards.length === 0);
}

/** Una función de la biblioteca que cuesta siempre lo mismo no cambia la suma de las vueltas. */
const isCheap = (name, functions) => !functions.has(name) &&
    getStandardLibraryDefinition(name)?.cost === StandardLibraryCost.CONSTANT;

/** El nombre que recibe `EsVacia(nombre)`. */
function emptinessOf(source, functions) {
    const node = unwrapGroup(source);
    const array = unwrapGroup(node?.arguments?.[0]);
    return node?.type === T.FUNCTION_CALL && node.identifier.name === S.IS_EMPTY && !functions.has(S.IS_EMPTY) &&
        array?.type === T.IDENTIFIER ? array.name : null;
}

const isFalse = source => unwrapGroup(source)?.type === T.BOOLEAN_LITERAL && unwrapGroup(source).value === "FALSE";

function positiveLength(source, functions) {
    const node = semanticGuard(source);
    const notEmpty = node?.type === T.LOGICAL_NOT ? emptinessOf(node.operand, functions)
        : node?.type === T.BINARY_EXPRESSION && node.operator === "==" && isFalse(node.right) ? emptinessOf(node.left, functions) : null;
    if (notEmpty) return { name: notEmpty, atom: node };
    if (node?.type === T.LOGICAL_EXPRESSION && node.operator === "&&") {
        return positiveLength(node.left, functions) ?? positiveLength(node.right, functions);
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
export function arrayDrain(loop, entry, effects, functions, references) {
    if (loop.type !== T.WHILE_STATEMENT || functions.has(S.LENGTH)) return null;
    const control = positiveLength(loop.condition, functions);
    if (!control) return null;
    const { name, atom } = control;
    const own = effects.filter(effect => effect.names.has(name));
    if (own.length !== 1) return null;
    const { call, definite } = own[0];
    if (!definite.has(name) || call == null || functions.has(call.identifier.name)) return null;
    const position = removedEnd(call, name);
    if (!position || unwrapGroup(call.arguments[0])?.name !== name ||
        !loop.body.statements.some(statement => alwaysRemoves(statement, call))) return null;

    // Escribir en él lo puede alargar: al vaciarse, hasta la posición 0 deja de existir.
    const isElsewhere = target => target.type === T.IDENTIFIER ? target.name !== name :
        target.type === T.ACCESS && !references.receiver(target).names.has(name);
    for (const statement of loop.body.statements) {
        if (statement.type === T.FUNCTION_CALL || statement.type === T.WRITE_STATEMENT ||
            (statement.type === T.ASSIGNMENT && isElsewhere(statement.left))) continue;
        return null;
    }
    const calls = evaluatedCalls([loop.condition, ...loop.body.statements]);
    if (calls.some(item => item.node !== call && !isCheap(item.node.identifier.name, functions))) return null;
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
