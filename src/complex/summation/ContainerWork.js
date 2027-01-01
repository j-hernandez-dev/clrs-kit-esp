import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { libraryCallContract } from "../LibraryCallContracts.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { removedEnd } from "../iteration/ArrayDrain.js";
import { StandardFunctionName as S, lengthSymbol } from "../../standard-library/LibraryNames.js";
import { isCostUnit } from "../algebra/CostUnit.js";

const grows = new Set([S.APPEND, S.INSERT]);
const shrinks = new Set([S.REMOVE, S.TAKE_LAST]);
const operations = new Set([...grows, ...shrinks, S.COPY, S.REVERSE]);
const size = Cost.symbol("#amortized:length");

function literal(source) {
    const node = unwrapGroup(source);
    if (node?.type === T.NUMBER_LITERAL && Number.isSafeInteger(node.value)) return node.value;
    if (node?.type === T.UNARY && node.operator === "-" && node.operand?.type === T.NUMBER_LITERAL) {
        return -node.operand.value;
    }
    return null;
}

// Una extracción de la cola cuesta una constante. En cabeza cada
// extracción desplaza los elementos restantes: suma de 0 a L₀ - 1.
export function drainWork({ size, front, name, tight }) {
    if (!size) return null;
    const high = Cost.sum([Cost.constant(1), front ? Cost.product([size, size]) : size]);
    return Object.freeze({
        kind: "amortized-work", rules: Object.freeze(["array-drain"]),
        evidence: Object.freeze([
            `Cada extracción reduce ${lengthSymbol(name)} en una unidad. ` +
            (front ? "Los desplazamientos forman una suma triangular." : "No se desplaza ningún elemento.")
        ]),
        tight, low: tight ? high : Cost.constant(1), high
    });
}

// En una pila, una inserción paga a lo sumo una extracción futura.
// No se reutiliza este argumento si se desplaza un sufijo no acotado.
export function stackWork(context) {
    const { inner, analysisOf, calls, writes, lengths, arrayWrites } = context;
    if (inner.length !== 1 || arrayWrites.size) return null;
    const drain = analysisOf(inner[0].node)?.drain;
    if (!drain || drain.front || writes.has(drain.name)) return null;
    const initial = lengths.get(drain.name)?.cost;
    if (!initial) return null;
    let additions = 0;
    for (const { call, parent } of calls) {
        if (call === drain.call || call.identifier.name === S.LENGTH) continue;
        if (parent || call.identifier.name !== S.APPEND ||
            unwrapGroup(call.arguments[0])?.name !== drain.name) return null;
        additions++;
    }
    if (!additions) return null;
    return {
        rule: "stack-potential",
        evidence: `Potencial ${lengthSymbol(drain.name)}: las extracciones no superan el saldo inicial más ${additions} inserciones por vuelta exterior.`,
        extra: initial.kind === "constant" ? null : initial,
        required: !inner[0].guards.length && drain.tight
    };
}

// Una vuelta recta modifica una única longitud. Si añade d > 0 posiciones
// netas, en la vuelta k la longitud es L₀ + d·k + O(1). Si el balance es
// cero, los borrados válidos y las inserciones se compensan. El costo de
// desplazar un sufijo se obtiene del mismo contrato que una llamada aislada.
export function containerWork(context, count) {
    const { calls, writes, arrayWrites, lengths } = context;
    if (arrayWrites.size) return null;
    let owner = null;
    let balance = 0;
    let growth = false;
    let linear = false;
    let shifted = false;
    for (const { call, statement, guards, conditional } of calls) {
        const name = call.identifier.name;
        if (name === S.LENGTH) continue;
        if (!operations.has(name) || guards.length || conditional ||
            (statement !== call && unwrapGroup(statement.right) !== call)) return null;
        const arg = unwrapGroup(call.arguments[0]);
        if (arg?.type !== T.IDENTIFIER || (owner && owner !== arg.name)) return null;
        owner = arg.name;
        if (writes.has(owner) || owner === context.outer.variable) return null;
        if (grows.has(name)) {
            balance++;
            growth = true;
        }
        if (shrinks.has(name)) {
            if (balance < 1 || !removedEnd(call, owner)) return null;
            balance--;
        }
        const cost = libraryCallContract(call, {
            length: () => size, number: literal, holdsArrays: item => context.references.holdsArrays(item)
        });
        if (!cost || cost.low !== cost.high) return null;
        if (cost.high === size) linear = true;
        else if (cost.high.kind !== "constant" &&
            !isCostUnit(cost.high)) return null;
        if (shrinks.has(name) || name === S.INSERT) shifted = true;
    }
    const start = lengths.get(owner);
    if (!growth || !start || !(linear || shifted)) return null;
    const extra = linear ? Cost.product([count, balance
        ? Cost.sum([start.cost, count]) : start.cost]) : null;
    return {
        rule: "container-series", extra, required: true,
        evidence: `Longitud de ${owner}: saldo de ${balance} posiciones por vuelta. ` +
            (linear ? "Se suman las longitudes recorridas, incluida la longitud inicial."
                : "Las operaciones sólo desplazan un sufijo acotado; el costo por vuelta es constante.")
    };
}
