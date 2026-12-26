import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { collectWrittenNames } from "../iteration/LoopControlVariables.js";
import { toAffine } from "../scenario/FactContext.js";
import { isInputMeasure } from "../scenario/InputWitness.js";
import { containerWork, drainWork, stackWork } from "./ContainerWork.js";
import { StandardFunctionName as S, isLengthSymbol, lengthSymbolTarget } from "../../standard-library/LibraryNames.js";

const ONE = Cost.constant(1);
const symbol = name => ({ type: T.IDENTIFIER, name });
const constant = a => a && Object.keys(a.coefficients).length === 0 &&
    Number.isSafeInteger(a.constant) ? a.constant : null;

// La clasificación local de un ciclo no dice cuántas veces se vuelve a
// inicializar su control. Registrar también escrituras en otras ramas,
// antes y después del ciclo. No suponer que una llamada es pura.
function inspect(loop, functions) {
    const writes = new Map();
    const inner = [];
    const calls = [];
    const arrayWrites = new Set();
    function block(statements, guards, parent) {
        for (const node of statements) {
            if (node.type === T.RETURN_STATEMENT || node.type === T.READ_STATEMENT) return false;
            if (node.type === T.ASSIGNMENT) {
                if (node.left.type === T.ACCESS) {
                    arrayWrites.add(node.left.identifier.name);
                } else {
                    const name = node.left.name;
                    if (!writes.has(name)) writes.set(name, []);
                    writes.get(name).push({ node, parent, guards });
                }
            }
            for (const call of evaluatedCalls(node)) {
                if (functions.has(call.node.identifier.name)) return false;
                calls.push({ call: call.node, statement: node, parent, guards,
                    conditional: call.guards.length !== 0 });
            }
            if (node.type === T.IF_STATEMENT) {
                if (!block(node.thenBlock.statements, [...guards, node], parent)) return false;
                for (const branch of node.elseIfBranches) {
                    if (evaluatedCalls(branch.condition).length ||
                        !block(branch.block.statements, [...guards, branch], parent)) return false;
                }
                if (node.elseBlock && !block(node.elseBlock.statements,
                    [...guards, node.elseBlock], parent)) return false;
            }
            if (node.type === T.FOR_STATEMENT || node.type === T.WHILE_STATEMENT) {
                if (parent || inner.length >= 32) return false;
                inner.push({ node, guards });
                if (!block(node.body.statements, guards, node)) return false;
            }
        }
        return true;
    }
    if (!block(loop.body.statements, [], null)) return null;
    return { inner, writes, arrayWrites, calls };
}

function change(assignment, name) {
    const a = toAffine(assignment.right);
    return a && Object.keys(a.coefficients).length === 1 && a.coefficients[name] === 1 &&
        Number.isSafeInteger(a.constant) ? a.constant : null;
}

function simpleProgression(analysis) {
    const step = analysis?.transition?.update;
    return analysis?.termination?.status === "terminates" &&
        !analysis.pathAnalysis?.hasEarlyExit && !analysis.pathAnalysis?.overflow &&
        step?.progression === "additive" && Number.isSafeInteger(step.amount) &&
        step.amount !== 0 && !step.piecewise;
}

// Sólo se usa una dimensión independiente si crece como medida de entrada.
// El contador exterior tiene magnitud O(1 + vueltas) al empezar en constante.
function extent(expr, context, atEntry = false) {
    const { entry, inputs, written, lengths, outer } = context;
    const a = toAffine(expr);
    if (!a) return null;
    if (constant(a) != null) return { fixed: a.constant };
    if (Object.keys(a.coefficients).length === 1 && a.coefficients[outer.variable] === 1 &&
        Number.isSafeInteger(a.constant)) return { index: true };
    if (!atEntry && Object.keys(a.coefficients).some(name => written.has(name))) return null;
    const resolved = entry.substitute(a);
    if (constant(resolved) != null) return { fixed: resolved.constant };
    if (!Number.isSafeInteger(resolved.constant)) return null;
    const terms = Object.entries(resolved.coefficients);
    if (terms.length !== 1) return null;
    const [[name, factor]] = terms;
    if (factor !== 1 || !isInputMeasure(name, inputs)) return null;
    if (isLengthSymbol(name)) {
        const array = lengthSymbolTarget(name);
        const size = lengths.get(array);
        if (!size || size.changed || written.has(array) || context.writtenArrays().has(array)) return null;
        return { name, cost: size.cost };
    }
    return { name, cost: Cost.symbol(name) };
}

function amortizeCounter(site, context) {
    const { node, guards } = site;
    const { outer, writes, analysisOf, inner } = context;
    const analysis = analysisOf(node);
    if (node.type !== T.WHILE_STATEMENT || !simpleProgression(analysis)) return null;
    const { variable, update } = analysis.transition;
    if (variable === outer.variable || inner.some(other =>
        other.node.initializer?.left?.name === variable)) return null;
    const condition = comparisonFor(analysis.guard?.controlAtom ?? node.condition, variable);
    const increasing = update.amount > 0;
    if (!condition || !(increasing ? ["<", "<="] : [">", ">="]).includes(condition.operator)) {
        return null;
    }
    const changes = writes.get(variable) ?? [];
    const debit = changes.filter(item => item.parent === node);
    if (debit.length !== 1 || !node.body.statements.includes(debit[0].node) ||
        change(debit[0].node, variable) !== update.amount) return null;
    // Sólo las escrituras externas al ciclo consumidor pueden crear
    // crédito. Cada una se ejecuta a lo sumo una vez por vuelta exterior.
    let credits = 0;
    for (const item of changes) {
        if (item.parent === node) continue;
        const amount = change(item.node, variable);
        if (item.parent || amount == null) return null;
        credits += Math.max(0, increasing ? -amount : amount);
    }
    const initial = extent(symbol(variable), context, true);
    const limit = extent(condition.bound, context);
    if (!initial || !limit || initial.index) return null;
    const origin = increasing ? initial : limit;
    const target = increasing ? limit : initial;
    if (origin.fixed == null && !origin.index) return null;
    const required = guards.length === 0 && analysis.tight && !analysis.guard;
    const extra = target.cost && target.name !== context.dimension ? target.cost : null;
    const rule = credits ? "potential" : "aggregate";
    const evidence = credits
        ? `Potencial de ${variable}: cada vuelta exterior aporta a lo sumo ${credits} unidades; cada paso interior consume ${Math.abs(update.amount)}. El saldo inicial se carga una sola vez.`
        : `Recorrido acumulado de ${variable}: el índice avanza sin reiniciarse a pasos de ${Math.abs(update.amount)}. La distancia se cobra una vez, más las pruebas de la guarda.`;
    return { rule, evidence, extra, required };
}

// Aunque el índice se reinicie, una posición activa sólo puede consumirse
// una vez hasta que alguien la vuelva a activar. Se cobran TODAS las
// escrituras externas por vuelta (también por alias). En el consumidor
// no se permite ninguna otra escritura capaz de reponer una marca.
function consumeMarks({ node, guards }, context) {
    const { inner, analysisOf, writes, loop } = context;
    if (inner.length !== 1 || guards.length || node.type !== T.WHILE_STATEMENT) return null;
    const analysis = analysisOf(node);
    if (!simpleProgression(analysis) || analysis.transition.update.amount !== 1) return null;
    const index = analysis.transition.variable;
    const changes = writes.get(index);
    const statements = loop.body.statements;
    const reset = changes?.[0]?.node;
    if (changes?.length !== 2 || changes[0].parent || changes[0].guards.length ||
        statements.indexOf(reset) >= statements.indexOf(node) ||
        constant(toAffine(reset.right)) !== 0) return null;
    const [clear, advance, other] = node.body.statements;
    if (other || clear?.type !== T.ASSIGNMENT || advance !== changes[1].node ||
        change(advance, index) !== 1) return null;
    const guard = semanticGuard(node.condition);
    if (guard?.type !== T.LOGICAL_EXPRESSION || guard.operator !== "&&") return null;
    const range = comparisonFor(guard.left, index);
    const mark = unwrapGroup(guard.right);
    if (range?.operator !== "<" || mark?.operator !== "==") return null;
    const read = unwrapGroup(mark.left);
    const name = read?.identifier?.name;
    const sameCell = expr => expr?.type === T.ACCESS && expr.identifier.name === name &&
        expr.indexes.length === 1 && unwrapGroup(expr.indexes[0]).name === index;
    if (!name || writes.has(name) || name === context.outer.variable ||
        !sameCell(read) || !sameCell(clear.left)) return null;
    const on = unwrapGroup(mark.right);
    const off = unwrapGroup(clear.right);
    if (!(on?.type === T.NUMBER_LITERAL && on.value === 1 && off?.type === on.type && off.value === 0) &&
        !(on?.type === T.BOOLEAN_LITERAL && on.value === "TRUE" && off?.type === on.type &&
            off.value === "FALSE")) return null;
    const limit = extent(range.bound, context);
    if (!limit) return null;
    return {
        rule: "consumed-marks",
        extra: limit.name !== context.dimension ? limit.cost : null, required: false,
        evidence: `Potencial de ${name}: cada paso consume una marca activa. Sólo las escrituras fuera del ciclo interior pueden reponerlas, en cantidad acotada por vuelta.`
    };
}

// Una reconstrucción de costo proporcional a la capacidad se paga con
// la suma de capacidades anteriores, no con la capacidad final por N.
function rebuildWork({ node, guards }, context) {
    const { entry, outer, writes, analysisOf } = context;
    if (guards.length !== 1 || node.type !== T.FOR_STATEMENT) return null;
    const branch = guards[0];
    if (branch.type !== T.IF_STATEMENT || !branch.thenBlock.statements.includes(node)) return null;
    const inner = analysisOf(node);
    if (!simpleProgression(inner) || !inner.tight || inner.transition.start.kind !== "constant" ||
        inner.transition.update.amount < 1 || constant(toAffine(node.initializer.right)) == null) return null;
    const condition = semanticGuard(branch.condition);
    // La igualdad no es una guarda de progreso para un ciclo, pero sí
    // puede disparar una reconstrucción cuando se alcanza la capacidad.
    const trigger = condition?.operator === "=="
        ? { operator: "==", bound: [condition.left, condition.right].map(unwrapGroup)
            .find((_, i, operands) => operands[1 - i]?.name === outer.variable) }
        : comparisonFor(condition, outer.variable);
    const capacity = trigger?.bound?.type === T.IDENTIFIER ? trigger.bound.name : null;
    if (!capacity || ![">", ">=", "=="].includes(trigger.operator) ||
        outer.variable === capacity || inner.variable === capacity ||
        context.inner.some(site => site.node.initializer?.left?.name === capacity)) return null;
    const start = constant(entry.affineOf(symbol(capacity)));
    const guard = comparisonFor(node.condition, inner.variable);
    const size = toAffine(guard?.bound);
    if (!(start > 0) || !size || !["<", "<="].includes(guard.operator) ||
        Object.keys(size.coefficients).length !== 1 || size.coefficients[capacity] !== 1) return null;
    const changes = writes.get(capacity);
    const update = changes?.[0]?.node;
    if (changes?.length !== 1 || !branch.thenBlock.statements.includes(update)) return null;
    const a = toAffine(update.right);
    const ratio = a?.coefficients[capacity];
    // Con un incremento fijo y una guarda de umbral (no de igualdad)
    // hay Θ(N) ampliaciones: o se amplía en cada una de las últimas N/2
    // vueltas o la capacidad ya alcanzó Θ(N). Su suma es triangular.
    if (ratio === 1 && change(update, capacity) > 0 && trigger.operator !== "==" &&
        context.loop.type === T.FOR_STATEMENT) {
        return {
            rule: "additive-rebuild",
            extra: Cost.product([context.count, context.count]), required: true,
            evidence: `${capacity} se amplía en una cantidad fija. Las reconstrucciones recorren una progresión aritmética de longitudes cuyo total es cuadrático.`
        };
    }
    if (!Number.isSafeInteger(ratio) || ratio < 2 || a.constant !== 0 ||
        Object.keys(a.coefficients).length !== 1) return null;
    return {
        rule: "geometric-rebuild",
        evidence: `${capacity} crece por un factor ${ratio} sólo al alcanzar su umbral. La suma de las capacidades copiadas es geométrica y está acotada por un múltiplo del recorrido exterior.`
    };
}

// Produce cotas de orden, no sustituye la cuenta exacta de instrucciones.
// Las vueltas del ciclo exterior son a la vez costo obligatorio y presupuesto.
export function amortizedLoopWork({ loop, analysis, entry, lengths, inputs, functions, references, analysisOf, writtenArrays }) {
    if (analysis?.drain) return drainWork(analysis.drain);
    const outer = analysis?.transition;
    if (!simpleProgression(analysis) || !analysis.tight || analysis.guard ||
        outer.start.kind !== "constant" || !Number.isSafeInteger(outer.start.value) ||
        !entry || entry.unreachable || !lengths ||
        evaluatedCalls(loop).some(({ node }) => node.identifier.name !== S.LENGTH ||
            functions.has(node.identifier.name))) return null;
    const sites = inspect(loop, functions);
    if (!sites || (!sites.inner.length && !sites.calls.length)) return null;
    const context = { ...sites, loop, outer, entry, lengths, inputs, references, analysisOf, writtenArrays,
        count: analysis.iterations,
        written: collectWrittenNames(loop.body) };
    const updates = sites.writes.get(outer.variable) ?? [];
    if (loop.type === T.FOR_STATEMENT ? updates.length !== 0 :
        updates.length !== 1 || !loop.body.statements.includes(updates[0].node) ||
            change(updates[0].node, outer.variable) !== outer.update.amount) return null;
    if (sites.inner.some(site => site.node.initializer?.left?.name === outer.variable)) return null;
    const guard = comparisonFor(loop.condition, outer.variable);
    if (!guard || !["<", "<="].includes(guard.operator) || outer.update.amount <= 0) return null;
    const dimension = extent(guard.bound, context)?.name;
    if (!dimension) return null;
    context.dimension = dimension;
    const count = analysis.iterations;
    const base = Cost.sum([ONE, count]);
    let proofs;
    if (!sites.inner.length) {
        const work = containerWork(context, count);
        if (!work) return null;
        proofs = [work];
    } else if (sites.calls.some(item => item.call.identifier.name !== S.LENGTH)) {
        const stack = stackWork(context);
        if (!stack) return null;
        proofs = [stack];
    } else {
        proofs = sites.inner.map(site => rebuildWork(site, context) ??
            amortizeCounter(site, context) ?? consumeMarks(site, context));
        if (proofs.some(proof => !proof)) return null;
    }
    // Al instanciar una llamada, el ciclo puede no empezar. No cobrar
    // entonces una dimensión independiente (p. ej., F(0, m)).
    const threshold = entry.affineOf(guard.bound);
    const enters = Object.freeze({
        operator: guard.operator === "<" ? ">" : ">=",
        difference: Object.freeze({
            coefficients: Object.freeze({ ...threshold.coefficients }),
            constant: threshold.constant - outer.start.value
        })
    });
    const charges = proofs.filter(proof => proof.extra);
    const guaranteed = charges.filter(proof => proof.required);
    const combine = items => !items.length ? base : Cost.sum([base, ...items.map(p => p.extra)]);
    return Object.freeze({
        kind: "amortized-work", enters,
        rules: Object.freeze([...new Set(proofs.map(proof => proof.rule))]),
        evidence: Object.freeze(proofs.map(proof => proof.evidence)),
        tight: guaranteed.length === charges.length,
        low: combine(guaranteed),
        high: combine(charges)
    });
}
