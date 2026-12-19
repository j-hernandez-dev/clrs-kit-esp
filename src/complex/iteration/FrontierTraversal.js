import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { costExpressionKey } from "../algebra/CostExpression.js";
import { cellTotal } from "../algebra/StructuralSize.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { isPrivateArray, unmarkedAccess } from "./CountingArgument.js";
import { arrayName, fullSize, id, isCell, length, lengthArgument, num, range, unitStep } from "./StateSpaceFacts.js";

const same = (a, b) => Boolean(a && b && costExpressionKey(a) === costExpressionKey(b));
const flag = (expr, value) => expr?.type === T.BOOLEAN_LITERAL && expr.value === value;
const one = Cost.constant(1);

function atoms(expr) {
    const node = semanticGuard(expr);
    return node?.operator === "&&" ? [...atoms(node.left), ...atoms(node.right)] : [node];
}

function startsAt(facts, name, step, loop, start) {
    const sites = facts.writes.get(name);
    return sites?.length === 2 && sites[1] === step && unitStep(step, name) &&
        facts.body.includes(sites[0]) && facts.body.indexOf(sites[0]) < facts.body.indexOf(loop) &&
        num(sites[0].right) === start;
}

function entryKey(expr) {
    return num(expr) === 0 ? 0 : id(expr);
}

// La marca y el elemento encolado deben referirse al mismo estado.
// Al arrancar hay exactamente una posición pendiente, ya marcada.
function seeded(fn, facts, loop, size, queue, marks, append, mark) {
    const links = facts.cells.get(queue);
    const flags = facts.cells.get(marks);
    if (links?.length !== 2 || links[1] !== append || flags?.length !== 3 || flags[2] !== mark ||
        !isPrivateArray(marks, fn) || !isPrivateArray(queue, fn)) return false;
    const key = entryKey(links[0].right);
    if (key == null || key === size.name || (key !== 0 && facts.ranks.get(key) !== 0) ||
        num(links[0].left.indexes[0]) !== 0 || entryKey(flags[1].left.indexes[0]) !== key ||
        !flag(flags[1].right, "TRUE") || !flag(flags[0].right, "FALSE")) return false;
    const before = facts.body.slice(0, facts.body.indexOf(loop));
    if (!before.includes(links[0]) || !before.includes(flags[1])) return false;
    return before.some(fill => {
        if (fill.type !== T.FOR_STATEMENT || !fill.body.statements.includes(flags[0])) return false;
        const init = range(fill);
        return init && before.indexOf(fill) < before.indexOf(flags[1]) &&
            isCell(flags[0].left, marks, init.index) && same(facts.size(fullSize(init), fill), size);
    });
}

// Una fila de la matriz admite una familia que satisface el predicado
// en todas las columnas. No basta que la rama sea alcanzable una vez.
function denseEdge(atom, u, v, facts) {
    if (atom?.operator !== "==") return null;
    const cell = unwrapGroup(atom.left);
    const graph = arrayName(cell);
    const value = num(atom.right);
    if (facts.ranks.get(graph) !== 2 || !isCell2(cell, graph, u, v) ||
        !Number.isSafeInteger(value)) return null;
    return { graph, value };
}

function validNeighbors(guards, v, size, facts, loop) {
    if (guards.length !== 2) return false;
    const checks = guards.map(g => comparisonFor(g, v));
    return checks.some(test => test?.operator === ">=" && num(test.bound) === 0) &&
        checks.some(test => test?.operator === "<" && same(facts.size(test.bound, loop), size));
}

function listBudget(graph, size, scan, loop, head) {
    const total = cellTotal(Cost.symbol(graph));
    const evidence = [
        "Cada estado se marca al encolarlo y se extrae como máximo una vez. " +
        "Cada fila visitada aporta su longitud, incluidas las entradas repetidas; " +
        "la suma no supera el número total de celdas."
    ];
    return {
        loop, scan, size, total, evidence, head,
        high: Cost.sum([one, size, total]),
        // Conservar V y E independientes: no se obliga a que E ≥ V−1.
        // Una fila inicial vacía o una con las E entradas (pueden repetirse)
        // alcanzan, además de la inicialización, los extremos respectivos.
        cheap: `la fila de origen de ${graph} vacía y las entradas en otra fila`,
        costly: `todas las entradas de ${graph} en la fila de origen, aun con vecinos repetidos`
    };
}

// Frontera de estados con dos cursores y un único sitio de descubrimiento.
// Se verifican las dependencias de los índices, no nombres de funciones.
export function frontier(fn, loop, facts) {
    const condition = semanticGuard(loop.condition);
    const head = id(condition?.left);
    const tail = id(condition?.right);
    const [take, advance, scan, extra] = loop.body.statements;
    const interval = range(scan);
    const extent = fullSize(interval);
    if (!extent || condition.operator !== "<" || !head || !tail || extra ||
        !startsAt(facts, head, advance, loop, 0)) return null;
    const queue = arrayName(take.right);
    const u = id(take.left);
    if (!u || !isCell(take.right, queue, head)) return null;
    const row = lengthArgument(extent);
    const list = arrayName(row);
    const [first, second, more] = scan.body.statements;
    const branch = list ? second : first;
    if (more || (!list && second) || branch?.type !== T.IF_STATEMENT ||
        branch.elseBlock || branch.elseIfBranches.length) return null;
    const index = interval.index;
    const v = list ? id(first.left) : index;
    if (!v || new Set([head, tail, u, v]).size !== 4 || u === index ||
        (list && index === v)) return null;
    const guards = atoms(branch.condition);
    const test = guards.find(g => unmarkedAccess(g)?.index === v);
    const marks = unmarkedAccess(test)?.array;
    if (!marks || marks === queue) return null;
    const writes = branch.thenBlock.statements;
    const mark = writes.find(s => isCell(s.left, marks, v) && flag(s.right, "TRUE"));
    const append = writes.find(s => isCell(s.left, queue, tail) && id(s.right) === v);
    const update = writes.find(s => unitStep(s, tail));
    if (!mark || !append || writes.indexOf(update) < writes.indexOf(append) ||
        !startsAt(facts, tail, update, loop, 1)) return null;
    // Se pueden anotar distancia, padre, etc. en tablas independientes.
    // Ninguna instrucción adicional puede cambiar un cursor ni la frontera.
    for (const write of writes) {
        if (write === mark || write === append || write === update) continue;
        const target = arrayName(write.left);
        if (write.type !== T.ASSIGNMENT || !target || target === marks || target === queue) return null;
    }
    const others = guards.filter(g => g !== test);
    if (list) {
        const size = length(list);
        if (facts.ranks.get(list) !== 2 || !isCell(row, list, u) ||
            !isCell2(first.right, list, u, index) ||
            !seeded(fn, facts, loop, size, queue, marks, append, mark)) return null;
        // Una igualdad explícita con FALSO sólo admite posiciones
        // inicializadas. Para la negación hace falta acreditar el rango.
        if (!(others.length === 0 && test.operator === "==") &&
            !validNeighbors(others, v, size, facts, loop)) return null;
        return listBudget(list, size, scan, loop, head);
    }
    const edge = denseEdge(others[0], u, v, facts);
    const size = facts.size(extent, loop);
    if (!edge || others.length !== 1 || !size ||
        !seeded(fn, facts, loop, size, queue, marks, append, mark)) return null;
    return {
        loop, scan, size,
        cheap: `ninguna celda de ${edge.graph} igual a ${edge.value}`,
        costly: `todas las celdas de ${edge.graph} iguales a ${edge.value}: la primera fila descubre todos los estados restantes`
    };
}

function isCell2(expr, name, row, col) {
    const cell = unwrapGroup(expr);
    return arrayName(cell) === name && cell.indexes.length === 2 &&
        id(cell.indexes[0]) === row && id(cell.indexes[1]) === col;
}
