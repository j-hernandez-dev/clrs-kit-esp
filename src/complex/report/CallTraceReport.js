import { functionOfCost } from "../algebra/CostName.js";
import { formatCostExpression } from "../algebra/CostExpressionFormatter.js";
import { presentedFunctionName, withoutInternalMark } from "../algebra/InternalNameMark.js";
import { formatOrder } from "../asymptotic/AsymptoticOrder.js";
import { formatCostExpressionLatex } from "./CostExpressionLatexFormatter.js";

/**
 * La propagación del costo entre funciones, para el informe de una de ellas:
 * cada paso es una llamada, con los argumentos que recibe y el orden que resulta.
 * El primero es la propia función.
 *
 * @returns {object|null} `null` si la función no llama a otra.
 */
export function describeCallTrace(model, costName, scenario) {
    const traces = (costName == null ? [] : model?.traceFor(costName, scenario) ?? [])
        .filter(({ children }) => children.length > 0);

    return traces.length === 0 ? null : {
        title: "Propagación entre funciones",
        summary: "Cada paso conserva la llamada, la sustitución de parámetros y el orden que pudo justificarse.",
        traces: traces.map(describeStep)
    };
}

function describeStep(step) {
    const isCall = step.caller != null;

    return {
        id: step.id,
        functionName: presentedFunctionName(functionOfCost(step.callee)),
        caller: isCall ? presentedFunctionName(functionOfCost(step.caller)) : null,
        location: step.location,
        result: { status: step.status, notation: step.notation },
        // La función analizada recibe sus propios parámetros.
        bindings: isCall ? step.bindings.map(describeBinding) : [],
        replacements: step.transferReplacements
            .map(({ name, order }) => ({
                variable: withoutInternalMark(name), notation: order == null ? "O(?)" : formatOrder(order)
            }))
            .filter(({ variable, notation }) => isCall || notation !== `O(${variable})`),
        missing: step.missing.filter(parameter => !step.ignoredMissing.includes(parameter)),
        ignoredMissing: step.ignoredMissing,
        hasExtraArguments: step.extraArguments.length > 0,
        cut: step.cut,
        children: step.children.map(describeStep)
    };
}

function describeBinding({ name, expression }) {
    return {
        parameter: name,
        argument: { text: formatCostExpression(expression), latex: formatCostExpressionLatex(expression) }
    };
}
