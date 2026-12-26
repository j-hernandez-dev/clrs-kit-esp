import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { bindArguments, instantiate, constraintFacts } from "../function-semantics/CallBindings.js";
import { logicalValue } from "../ir/ExpressionEvaluation.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { FactContext } from "../scenario/FactContext.js";
import { ExecutionExit, sequencePaths } from "../scenario/ExecutionBounds.js";
import { COST_UNIT } from "../algebra/CostUnit.js";
import { subtractAffine } from "../algebra/AffineForm.js";
import { toAffine } from "../scenario/AffineReading.js";
import { getRecurrenceCallMetadata } from "../algebra/RecurrenceCallMetadata.js";

const MAX_DEPTH = 12;
const comparisons = new Set(["<", ">", "<=", ">=", "==", "!="]);

function decide(guard, bindings, facts) {
    const node = unwrapGroup(guard);
    if (node.type === T.IDENTIFIER) {
        const value = bindings.get(node.name);
        return value && Object.keys(value.coefficients).length === 0 &&
            (value.constant === 0 || value.constant === 1) ? value.constant === 1 : null;
    }
    if (node.type === T.BOOLEAN_LITERAL) return node.value === "TRUE" || node.value === true;
    if (node.type === T.LOGICAL_NOT) {
        const result = decide(node.operand, bindings, facts);
        return result == null ? null : !result;
    }
    if (node.type === T.LOGICAL_EXPRESSION) {
        return logicalValue(node.operator, decide(node.left, bindings, facts), () => decide(node.right, bindings, facts));
    }
    if (node.type !== T.BINARY_EXPRESSION || !comparisons.has(node.operator)) return null;
    const left = instantiate(toAffine(node.left), bindings);
    const right = instantiate(toAffine(node.right), bindings);
    if (!left || !right) return null;
    return facts.decide(node.operator, subtractAffine(left, right));
}

// Se reutilizan prefijos, salidas y costos del visitante, incluidos los
// argumentos evaluados antes de la llamada. No se vuelve a visitar el AST.
function pathOf(nodes, bindings, facts, prefix = null) {
    const parts = prefix ? [prefix] : [];
    for (const node of nodes) {
        let path = node.executionBounds?.none;
        const enters = node.amortized?.enters;
        if (enters) {
            const difference = instantiate(enters.difference, bindings);
            if (difference && facts.decide(enters.operator, difference) === false) {
                path = { low: COST_UNIT, high: COST_UNIT, exit: ExecutionExit.NEVER };
            }
        }
        if (node.callBranches) {
            path = null;
            for (const branch of node.callBranches) {
                const taken = branch.condition == null ? true : decide(branch.condition, bindings, facts);
                if (taken == null) return null;
                if (!taken) continue;
                path = pathOf(branch.instructions, bindings, facts, branch.prefix);
                break;
            }
        }
        if (!path) return null;
        parts.push(path);
        if (path.exit === ExecutionExit.ALWAYS) break;
    }
    return sequencePaths(parts);
}

// Sólo después de demostrar que el selector sobrevive a todos los
// niveles se puede fijar una familia completa desde el sitio de llamada.
export function selectsLinearDescent(definition, args, caller) {
    if (definition.recurrenceScenario?.descent !== "stable-selector") return null;
    const recurrence = definition.recurrenceDefinition;
    const linear = recurrence.calls.find(call => call.recursive && call.relation?.kind === "decrement");
    const guard = recurrence.flow.callSites.find(site => site.node === linear?.node)?.constraints.at(-1);
    if (!guard) return null;
    const bindings = bindArguments(definition.summary.parameters, args, caller?.callProfile?.bindings);
    const truth = decide(guard.condition, bindings, FactContext.empty());
    return truth == null ? null : truth === guard.truth;
}

// Los parámetros que cambian en el cuerpo no denotan su valor de entrada.
// Un nombre local nunca se resuelve contra un homónimo de la función exterior.
export function callProfile(definition, args, caller, call) {
    const { node, summary } = definition;
    const depth = (caller?.callProfile?.depth ?? 0) + 1;
    if (depth > MAX_DEPTH || !node.entrySymbols?.size || args.length < summary.parameters.length) return null;
    const bindings = bindArguments(summary.parameters, args, caller?.callProfile?.bindings);
    for (const key of bindings.keys()) if (!node.entrySymbols.has(key)) bindings.delete(key);
    if (!bindings.size) return null;

    const metadata = getRecurrenceCallMetadata(call);
    const constraints = metadata?.relationalContext?.getConstraints() ?? [];
    const inequalities = [
        ...(caller?.callProfile?.inequalities ?? []),
        ...constraints.flatMap(item => constraintFacts(item, caller?.callProfile?.bindings))
    ].slice(0, 32);
    let equation = null;
    if (node.instructions.some(item => item.callBranches || item.amortized?.enters)) {
        const facts = FactContext.empty().withInequalities(inequalities);
        const path = pathOf(node.instructions, bindings, facts);
        if (path && canonicalCostExpressionKey(path.low) === canonicalCostExpressionKey(path.high)) {
            equation = Cost.equation(summary.worst.left, path.high);
        }
    }

    // Sólo propagar si quedan llamadas internas. El resumen general se
    // comparte cuando los datos reales no participan en ninguna decisión.
    if (!equation && !node.hasUserCalls) return null;
    return { bindings, depth, equation, inequalities, key: JSON.stringify([depth, ...bindings, inequalities]) };
}
