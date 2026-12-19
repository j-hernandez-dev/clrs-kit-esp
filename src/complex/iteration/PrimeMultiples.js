import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { isPrivateArray } from "./CountingArgument.js";
import { arrayName, id, isCell, num, range } from "./StateSpaceFacts.js";

function bit(expr) {
    const node = unwrapGroup(expr);
    if (node?.type === T.BOOLEAN_LITERAL) return node.value === "TRUE" ? 1 : 0;
    return num(node);
}

function selected(condition, name, index, initial) {
    const active = bit(initial);
    const guard = semanticGuard(condition);
    if (guard?.type === T.LOGICAL_NOT) return isCell(guard.operand, name, index) && active === 0;
    if (isCell(guard, name, index)) return active === 1;
    if (guard?.operator !== "==") return false;
    const matches = node => unwrapGroup(node).type === initial.type && bit(node) === active;
    return (isCell(guard.left, name, index) && matches(guard.right)) ||
        (isCell(guard.right, name, index) && matches(guard.left));
}

function firstMultiple(expr, index) {
    const start = unwrapGroup(expr);
    if (start?.operator === "^") return id(start.left) === index && num(start.right) === 2;
    if (start?.operator === "+") return id(start.left) === index && id(start.right) === index;
    return start?.operator === "*" && (
        (id(start.left) === index && (id(start.right) === index || num(start.right) === 2)) ||
        (id(start.right) === index && num(start.left) === 2));
}

// La criba se deduce de las definiciones que llegan a la guarda, no
// del nombre de la función ni de una muestra de elementos del arreglo.
export function primeMultiples(fn, loop, facts) {
    const sweep = range(loop);
    const bound = id(sweep?.high);
    if (num(sweep?.low) !== 2 || facts.ranks.get(bound) !== 0 ||
        loop.increment.right.operator !== "+") return null;
    const p = sweep.index;
    const [branch, other] = loop.body.statements;
    if (other || branch?.type !== T.IF_STATEMENT || branch.elseBlock || branch.elseIfBranches.length) return null;
    const [init, inner, extra] = branch.thenBlock.statements;
    const j = id(init?.left);
    if (extra || !j || j === p || init.type !== T.ASSIGNMENT || !firstMultiple(init.right, p) ||
        inner?.type !== T.WHILE_STATEMENT) return null;
    const limit = comparisonFor(inner.condition, j);
    if (limit?.operator !== "<=" || id(limit.bound) !== bound) return null;
    const [mark, step, more] = inner.body.statements;
    const name = arrayName(mark?.left);
    const add = unwrapGroup(step?.right);
    if (more || !name || !isCell(mark.left, name, j) || id(step?.left) !== j ||
        add?.operator !== "+" || !((id(add.left) === j && id(add.right) === p) ||
            (id(add.right) === j && id(add.left) === p))) return null;

    const writes = facts.cells.get(name);
    if (writes?.length !== 2 || writes[1] !== mark || !isPrivateArray(name, fn)) return null;
    const fill = facts.body.find(s => s.type === T.FOR_STATEMENT && s.body.statements.includes(writes[0]));
    const span = range(fill);
    const initial = unwrapGroup(writes[0].right);
    const active = bit(initial);
    if (!span || facts.body.indexOf(fill) >= facts.body.indexOf(loop) ||
        ![0, 1, 2].includes(num(span.low)) || id(span.high) !== bound ||
        !isCell(writes[0].left, name, span.index) || ![0, 1].includes(active) ||
        initial.type !== unwrapGroup(mark.right).type || bit(mark.right) !== 1 - active ||
        !selected(branch.condition, name, p, initial)) return null;

    const n = Cost.symbol(bound);
    const logarithms = Cost.logarithm(Cost.logarithm(Cost.sum([n, Cost.constant(4)])));
    const order = Cost.sum([Cost.constant(1), n, Cost.product([n, logarithms])]);
    return Object.freeze({
        kind: "amortized-work", rules: Object.freeze(["prime-multiples"]),
        tight: true, low: order, high: order,
        evidence: Object.freeze([
            "Todo compuesto fue marcado por su menor factor primo; ningún primo es múltiplo de un índice anterior.",
            "Se suman los múltiplos de cada primo. Los primos hasta la raíz cuarta ya aportan el orden completo por el segundo teorema de Mertens."
        ])
    });
}
