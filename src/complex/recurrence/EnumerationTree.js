import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { id, num, range } from "../iteration/StateSpaceFacts.js";
import { constantOrder, createUnknownOrder, exponentialOrder, factorialOrder,
    multiplyOrders, variableOrder } from "../asymptotic/AsymptoticOrder.js";

const scalar = (fn, name) => fn.parameters.some(p => p.identifier.name === name && !p.dimensions?.length);
const plain = node => (node.type === T.ASSIGNMENT || node.type === T.WRITE_STATEMENT) &&
    !evaluatedCalls(node).length;
const offset = (expr, name, sign) => expr?.operator === sign &&
    id(expr.left) === name && num(expr.right) === 1;

function boundary(condition, changing, end) {
    const check = semanticGuard(condition);
    const base = x => end ? id(x) === end : num(x) === 0;
    const direct = id(check.left) === changing && base(check.right);
    const reverse = id(check.right) === changing && base(check.left);
    const stop = direct === Boolean(end) ? ">=" : "<=";
    return (direct || reverse) && (check.operator === "==" || check.operator === stop);
}

// La hoja hace trabajo constante o recorre un parámetro que todas las
// llamadas dejan intacto. No reemplazar el tamaño original por el restante.
function leafWork(statements, fn, changing) {
    if (statements.length === 1 && statements[0].type === T.RETURN_STATEMENT &&
        !evaluatedCalls(statements[0]).length) return {};
    if (statements.every(plain)) return {};
    const [loop, extra] = statements;
    const span = range(loop);
    if (!span || extra || !loop.body.statements.every(plain)) return null;
    const length = num(span.low) === 1 ? id(span.high) :
        num(span.low) === 0 && span.high.operator === "-" && num(span.high.right) === 1
            ? id(span.high.left) : null;
    if (span.index === length || loop.body.statements.some(s =>
        s.type === T.ASSIGNMENT && id(s.left) === length)) return null;
    return length && length !== changing && scalar(fn, length) ? { length } : null;
}

function transition(call, fn, changing, end) {
    if (call.type !== T.FUNCTION_CALL || call.identifier.name !== fn.identifier.name ||
        call.arguments.length !== fn.parameters.length) return false;
    return fn.parameters.every(({ identifier: { name } }, index) => {
        const arg = unwrapGroup(call.arguments[index]);
        return name === changing ? offset(arg, name, end ? "+" : "-") : id(arg) === name;
    });
}

// Una rama por posición pendiente, o un número fijo de opciones por
// nivel. El coste del camino de ida y vuelta es constante por arista.
function branching(loop, fn, changing, end) {
    const span = range(loop);
    if (!span || scalar(fn, span.index)) return null;
    const body = loop.body.statements;
    const calls = body.filter(node => !plain(node));
    if (calls.length !== 1 || !transition(calls[0], fn, changing, end)) return null;
    if (body.some(node => node.type === T.ASSIGNMENT && scalar(fn, id(node.left)))) return null;
    if (end ? id(span.low) === changing && offset(span.high, end, "-") :
        (num(span.low) === 1 && id(span.high) === changing) ||
        (num(span.low) === 0 && offset(span.high, changing, "-"))) return "factorial";
    const low = num(span.low);
    const high = num(span.high);
    return Number.isSafeInteger(low) && Number.isSafeInteger(high) && high > low &&
        Number.isSafeInteger(high - low + 1) ? high - low + 1 : null;
}

export function enumerationTree(fn, measure) {
    if (!fn || !["interval", "parameter"].includes(measure?.kind)) return null;
    const end = measure.upper;
    const changing = end ? measure.lower : measure.parameter;
    if (!scalar(fn, changing) || (end && !scalar(fn, end))) return null;
    const [branch, next, other] = fn.body.statements;
    if (other || branch?.type !== T.IF_STATEMENT || branch.elseIfBranches.length ||
        !boundary(branch.condition, changing, end)) return null;
    const base = branch.thenBlock.statements;
    const leaf = leafWork(base, fn, changing);
    if (!leaf) return null;
    const steps = branch.elseBlock?.statements ?? [next];
    if (branch.elseBlock ? next || steps.length !== 1 : base[0]?.type !== T.RETURN_STATEMENT) return null;
    const fan = branching(steps[0], fn, changing, end);
    if (!fan) return null;
    return Object.freeze({ changing, end, fan, length: leaf.length });
}

// No componer un factorial a través de una mera equivalencia de orden:
// (n + 1)! y n! no son Θ entre sí. Conservar la diferencia exacta.
export function enumerationOrder(tree, bindings = null) {
    const argument = name => bindings
        ? bindings.find(item => item.name === name)?.expression
        : { kind: "symbol", name };
    const high = argument(tree.end ?? tree.changing);
    const low = tree.end ? argument(tree.changing) : { kind: "constant", value: 0 };
    const unsupported = () => createUnknownOrder("CLRS_RECURRENCE_VARIABLE_BRANCHING",
        "No se conserva la profundidad exacta del árbol al sustituir los argumentos.");
    const leaf = tree.length && argument(tree.length);
    if (tree.length && !["symbol", "constant"].includes(leaf?.kind)) return unsupported();
    const work = leaf?.kind === "symbol" ? variableOrder(leaf.name) : constantOrder();
    if (high?.kind === "constant" && low?.kind === "constant" && high.value >= low.value) return work;
    if (high?.kind !== "symbol") return unsupported();
    if (low?.kind === "symbol" && high.name === low.name) return work;
    const depth = low?.kind === "constant" && low.value === 0 ? high.name :
        low?.kind === "symbol" ? high.name + " - " + low.name : null;
    if (!depth) return unsupported();
    const leaves = tree.fan === "factorial" ? factorialOrder(depth) : exponentialOrder(tree.fan, depth);
    return multiplyOrders([work, leaves]);
}
