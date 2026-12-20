import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { comparisonFor, unwrapGroup } from "../ir/SemanticExpression.js";
import { collectWrittenNames } from "./LoopControlVariables.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

export const id = node => unwrapGroup(node)?.type === T.IDENTIFIER ? unwrapGroup(node).name : null;
export const num = node => unwrapGroup(node)?.type === T.NUMBER_LITERAL ? unwrapGroup(node).value : null;
export const arrayName = node => unwrapGroup(node)?.type === T.ACCESS ? unwrapGroup(node).identifier.name : null;
export const isCell = (node, array, index) => Boolean(array && index && arrayName(node) === array &&
    unwrapGroup(node).indexes.length === 1 && id(unwrapGroup(node).indexes[0]) === index);
export const length = name => Cost.call(S.LENGTH, [Cost.symbol(name)]);
const empty = node => node?.type === T.ARRAY_EXPRESSION && !node.elements.length;

export function unitStep(node, variable, op = "+") {
    const rhs = unwrapGroup(node?.right);
    return node?.type === T.ASSIGNMENT && id(node.left) === variable &&
        rhs?.operator === op && id(rhs.left) === variable && num(rhs.right) === 1;
}

// Intervalos inclusivos de paso unitario. No se acepta una redefinición
// del índice, ni siquiera en una rama alternativa.
export function range(loop) {
    if (loop?.type !== T.FOR_STATEMENT) return null;
    const index = id(loop.initializer.left);
    const guard = comparisonFor(loop.condition, index);
    if (!guard || collectWrittenNames(loop.body).has(index)) return null;
    const start = unwrapGroup(loop.initializer.right);
    if (guard.operator === "<=" && unitStep(loop.increment, index)) {
        return { index, low: start, high: guard.bound };
    }
    if (guard.operator === ">=" && unitStep(loop.increment, index, "-")) {
        return { index, low: guard.bound, high: start };
    }
    return null;
}

export function fullSize(interval) {
    const end = interval?.high;
    return num(interval?.low) === 0 && end?.operator === "-" && num(end.right) === 1
        ? unwrapGroup(end.left) : null;
}

export function lengthArgument(expr) {
    const call = unwrapGroup(expr);
    return call?.type === T.FUNCTION_CALL && call.identifier.name === S.LENGTH
        ? unwrapGroup(call.arguments[0]) : null;
}

// Pruebas sobre entradas estables. Sólo una asignación directa y anterior
// al ciclo puede definir una abreviatura o un contenedor local independiente.
// Una escritura por un alias, una lectura o una llamada sin garantía de
// pureza invalida estas pruebas, no el análisis ordinario del programa.
export function stateFacts(fn, functions) {
    const body = fn.body.statements;
    const ranks = new Map(fn.parameters.map(p => [p.identifier.name, p.dimensions?.length ?? 0]));
    const writes = new Map();
    const cells = new Map();
    const owner = new Map();
    function visit(node, root) {
        if (!node || typeof node !== "object") return true;
        if (node.type === T.READ_STATEMENT || node.type === T.FUNCTION_DECLARATION) return false;
        if (node.type === T.FUNCTION_CALL &&
            (functions.has(node.identifier.name) || ![S.LENGTH, S.MINIMUM, S.MAXIMUM].includes(node.identifier.name))) return false;
        if (node.type === T.ASSIGNMENT) {
            const name = id(node.left) ?? arrayName(node.left);
            if (!name || ranks.has(name)) return false;
            const sites = id(node.left) ? writes : cells;
            if (!sites.has(name)) sites.set(name, []);
            sites.get(name).push(node);
            owner.set(node, root);
        }
        return Object.entries(node).every(([key, child]) => key === "location" || visit(child, root));
    }
    if (!body.every(root => visit(root, root))) return null;
    const position = new Map(body.map((node, i) => [node, i]));
    function initial(name, loop) {
        const sites = writes.get(name);
        return sites?.length === 1 && position.get(sites[0]) < position.get(loop)
            ? unwrapGroup(sites[0].right) : null;
    }
    for (const [name, sites] of cells) {
        const local = writes.get(name);
        if (local?.length !== 1 || !position.has(local[0]) || !empty(local[0].right)) return null;
        // T[i][j] no escribe a través de una fila de la entrada si T y
        // TODOS sus prefijos escritos se crean con literales vacíos.
        const depth = sites.reduce((max, site) => Math.max(max, site.left.indexes.length), 0);
        if (sites.some(site => position.get(owner.get(site)) < position.get(local[0]) ||
            (site.left.indexes.length < depth && !empty(site.right)))) return null;
    }
    function size(expr, loop) {
        const key = id(expr);
        if (ranks.get(key) === 0) return Cost.symbol(key);
        const array = id(lengthArgument(key ? initial(key, loop) : expr));
        return ranks.get(array) > 0 ? length(array) : null;
    }
    return { body, ranks, writes, cells, initial, size };
}
