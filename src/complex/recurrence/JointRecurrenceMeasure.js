import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import { subtractAffine } from "../algebra/AffineForm.js";
import { toAffine } from "../scenario/AffineReading.js";

// Una guarda afín sobre una sola coordenada separa los tamaños enteros
// en agotados y activos. Una segunda frontera distinta requiere otro dominio.
function predicate(source, dimensions, parameters) {
    const node = semanticGuard(source);
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        const inner = predicate(node.operand, dimensions, parameters);
        return inner && (active => !inner(active));
    }
    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const a = predicate(node.left, dimensions, parameters);
        const b = predicate(node.right, dimensions, parameters);
        if (!a || !b) return null;
        return node.operator === "&&"
            ? active => a(active) && b(active)
            : active => a(active) || b(active);
    }
    if (node?.type !== NodeTypes.BINARY_EXPRESSION ||
        !["<", "<=", ">", ">="].includes(node.operator)) return null;
    const left = toAffine(node.left);
    const right = toAffine(node.right);
    if (!left || !right) return null;
    const delta = node.operator.startsWith("<")
        ? subtractAffine(left, right) : subtractAffine(right, left);
    const entries = Object.entries(delta.coefficients).filter(([, v]) => v !== 0);
    if (entries.length !== 1 || !Number.isSafeInteger(delta.constant)) return null;
    const [[name, sign]] = entries;
    if (!parameters.includes(name) || Math.abs(sign) !== 1) return null;
    const edge = -delta.constant - (node.operator.length === 1 ? 1 : 0);
    const threshold = sign === 1 ? edge : -edge - 1;
    if (!Number.isSafeInteger(threshold) || threshold < 0 ||
        (dimensions.has(name) && dimensions.get(name) !== threshold)) return null;
    dimensions.set(name, threshold);
    return active => active.has(name) === (sign === -1);
}

function decreasingCoordinates(call, parameters) {
    if (call.arguments.length !== parameters.length) return null;
    const decreased = new Set();
    for (const [i, name] of parameters.entries()) {
        const arg = toAffine(call.arguments[i]);
        if (!arg || arg.coefficients[name] !== 1 ||
            Object.keys(arg.coefficients).length !== 1 ||
            !Number.isSafeInteger(arg.constant) || arg.constant > 0) return null;
        if (arg.constant < 0) decreased.add(name);
    }
    return decreased;
}

function scalarReturn(node, sites) {
    if (!node || sites.has(node) || toAffine(node)) return true;
    if (node.type === NodeTypes.GROUP_EXPRESSION) return scalarReturn(node.expression, sites);
    return node.type === NodeTypes.BINARY_EXPRESSION && ["+", "-", "*"].includes(node.operator) &&
        scalarReturn(node.left, sites) && scalarReturn(node.right, sites);
}

function simpleReturns(block, sites) {
    return block.statements.every(statement => {
        if (statement.type === NodeTypes.IF_STATEMENT) {
            return simpleReturns(statement.thenBlock, sites) &&
                statement.elseIfBranches.every(branch => simpleReturns(branch.block, sites)) &&
                (!statement.elseBlock || simpleReturns(statement.elseBlock, sites));
        }
        return statement.type === NodeTypes.RETURN_STATEMENT &&
            scalarReturn(statement.expression, sites);
    });
}

// Cada máscara representa una región entera de entradas, no una muestra.
// min: cada coordenada baja hasta que una se agota. sum: al menos una
// coordenada activa baja hasta que no queda ninguna. El progreso por paso
// está acotado arriba y abajo por constantes positivas en ambas medidas.
export function jointMeasure({ name, parameters, arrays, flow }) {
    if (!flow || parameters.length < 2 || arrays.length ||
        !flow.callSites.length || flow.callSites.some(site => site.name !== name) ||
        !simpleReturns(flow.node.body, new Set(flow.callSites.map(site => site.node)))) return null;
    const dimensions = new Map();
    const tests = new Map();
    for (const path of [...flow.exits, ...flow.callSites]) {
        const checks = path.constraints.map(c => ({
            test: predicate(c.condition, dimensions, parameters), truth: c.truth
        }));
        if (checks.some(check => !check.test)) return null;
        tests.set(path, active => checks.every(c => c.test(active) === c.truth));
    }
    if (dimensions.size < 2 || dimensions.size > 6) return null;
    const names = [...dimensions.keys()];
    const steps = flow.callSites.map(site => decreasingCoordinates(site.node, parameters));
    if (steps.some(step => !step || !step.size || [...step].some(n => !dimensions.has(n)))) return null;
    let parallel = true;
    let exhaustive = true;
    for (let mask = 0; mask < 2 ** names.length; mask++) {
        const active = new Set(names.filter((_, i) => mask & (1 << i)));
        const exits = flow.exits.filter(path => tests.get(path)(active));
        if (!exits.length || exits.some(path => path.kind !== "return")) return null;
        const taken = flow.callSites.flatMap((site, i) => tests.get(site)(active) ? [steps[i]] : []);
        if (taken.length > 1 || exits.some(path => path.calls.length !== taken.length)) return null;
        const [step] = taken;
        if (step && ![...active].some(n => step.has(n))) return null;
        parallel &&= Boolean(step) === (active.size === dimensions.size) &&
            (!step || step.size === dimensions.size);
        exhaustive &&= Boolean(step) === (active.size !== 0);
        if (!parallel && !exhaustive) return null;
    }
    return Object.freeze({
        kind: "joint",
        aggregation: parallel ? "min" : "sum",
        names: Object.freeze(names),
        thresholds: Object.freeze(Object.fromEntries(dimensions))
    });
}
