import { CostExpressionKind } from "../algebra/CostExpression.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { FunctionCostScenario } from "../function-summary/index.js";
import { constantOrder, createUnknownOrder, withOrderMetadata } from "./AsymptoticOrder.js";
import { isMeasureInContext } from "./IndexRange.js";

/**
 * El orden de una función describe parámetros que crecen, y sus casos extremos
 * se deciden con esa hipótesis. Quedan fuera un argumento que puede ser negativo
 * (`G(5 - n)`) y uno constante: un ciclo de `k` a 10, que no da vueltas para `k`
 * grande, da ocho con `G(3, n)`, y `si k > 5` no se cumple.
 *
 * @param {object} definition Función llamada.
 * @param {(name: string) => object|null} argumentOf Argumento de un parámetro.
 * @param {object} context Contexto de quien llama.
 * @param {(expression: object, context: object) => object} classify
 * @returns {{ constants: Map<string, object>, decided: boolean, unbounded: boolean }}
 *   Parámetros del costo que reciben una constante; si alguna constante llega a
 *   un parámetro que se supuso grande; si algún argumento puede ser negativo.
 */
export function argumentsOutsideDomain(definition, argumentOf, context, classify) {
    const { summary, node } = definition;
    const mentioned = expressionSymbols(summary.worst.right ?? summary.worst);
    const decided = node.scaleDecided ?? new Set();
    const given = summary.parameters
        .map(name => ({ name, argument: argumentOf(name) }))
        .filter(({ name, argument }) => argument != null && (mentioned.has(name) || decided.has(name)));
    const constants = new Map(given
        .map(({ name, argument }) => [name, simplifyCostExpression(argument)])
        .filter(([, { kind }]) => kind === CostExpressionKind.CONSTANT));

    return {
        constants,
        decided: [...constants.keys()].some(name => decided.has(name)),
        unbounded: given.some(({ argument }) => !isMeasureInContext(argument, context, classify))
    };
}

/**
 * Orden de una recursión que recibe algo fuera de ese dominio. Un argumento que
 * puede ser negativo no se puede acotar; con una constante sólo queda el techo,
 * que no supone nada de las condiciones.
 *
 * @param {object} order Orden ya sustituido.
 * @param {string} scenario
 * @param {{ constant: boolean, unbounded: boolean }} outside
 * @param {() => object} worst Orden del peor caso con los mismos argumentos.
 */
export function recursionOutsideDomain(order, scenario, outside, worst) {
    if (!outside.constant && !outside.unbounded) {
        return order;
    }

    if (scenario === FunctionCostScenario.LOWER) {
        return constantOrder();
    }

    if (outside.unbounded) {
        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_UNKNOWN_COST",
            "La recursión recibe un argumento que puede ser negativo: su costo se demostró para parámetros que crecen."
        );
    }

    const ceiling = scenario === FunctionCostScenario.WORST ? order : worst();

    return ceiling.known ? withOrderMetadata(ceiling, { boundKind: "upper" }) : ceiling;
}
