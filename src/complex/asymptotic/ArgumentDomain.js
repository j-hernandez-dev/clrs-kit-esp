import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { COST_UNIT_NAME } from "../algebra/CostUnit.js";
import { FunctionCostScenario } from "../function-summary/index.js";
import {
    asCeiling,
    constantOrder,
    createUnknownOrder,
    EventualSign,
    isNonNegativeOrder
} from "./AsymptoticOrder.js";
import { isConstantGrowthTerm } from "./GrowthTerm.js";
import { isMeasureInContext } from "./IndexRange.js";
import { segmentsOf } from "./SegmentMeasures.js";

const COST_SYMBOLS = new Set([COST_UNIT_NAME]);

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
 * @returns {{ constants: Map<string, object>, bounded: boolean, decided: boolean, unbounded: boolean, disordered: boolean }}
 *   Parámetros del costo que reciben una constante; si alguno recibe otra cosa que
 *   no crece, como `Minimo(n, 4)`; si algo de eso llega a un parámetro que se supuso
 *   grande; si algún argumento puede ser negativo; si puede quedar vacío un
 *   segmento (`para j = a hasta b` con `G(n, n - 1)`).
 */
export function argumentsOutsideDomain(definition, argumentOf, context, classify) {
    const { summary, node } = definition;
    const mentioned = expressionSymbols(summary.worst.right ?? summary.worst);
    const decided = node.scaleDecided ?? new Set();
    const given = summary.parameters
        .map(name => ({ name, argument: argumentOf(name) }))
        .filter(({ name, argument }) => argument != null && (mentioned.has(name) || decided.has(name)));
    // `Absoluto(n - n)` también es una constante.
    const valueOf = argument => classify(argument, context).eventualSign === EventualSign.ZERO
        ? Cost.constant(0)
        : simplifyCostExpression(argument);
    const constants = new Map(given
        .map(({ name, argument }) => [name, valueOf(argument)])
        .filter(([, { kind }]) => kind === CostExpressionKind.CONSTANT));
    const bounded = given
        .filter(({ name, argument }) => !constants.has(name) && isBounded(classify(argument, context)))
        .map(({ name }) => name);
    // El orden de un segmento sólo vale si no está vacío: donde multiplica, absorbe
    // sumandos que sin él vuelven a contar.
    const isEmpty = ({ high, low }) => {
        const [end, start] = [argumentOf(high), argumentOf(low)];

        if (end == null || start == null) {
            return false;
        }

        const length = Cost.difference(end, start);
        const order = classify(length, context);

        // Uno desconocido se resuelve al sustituirlo.
        return order.known && (
            order.eventualSign === EventualSign.ZERO ||
            !isNonNegativeOrder(order) && !isMeasureInContext(length, context, classify)
        );
    };

    return {
        constants,
        bounded: bounded.length > 0,
        decided: [...constants.keys(), ...bounded].some(name => decided.has(name)),
        unbounded: given.some(({ argument }) => !isMeasureInContext(argument, context, classify)),
        disordered: segmentsOf(summary.worst, COST_SYMBOLS, name => summary.parameters.includes(name)).some(isEmpty)
    };
}

/** Un valor que no crece con la entrada. */
function isBounded(order) {
    return order.known && order.terms.every(isConstantGrowthTerm);
}

/**
 * Parámetros que no siempre son grandes, con lo menos que pueden valer: los que
 * reciben algo que no crece o calculado con un valor pequeño de quien llama, como el
 * índice de un ciclo, y aquéllos de cuyo valor no se sabe nada (`A[0]`).
 *
 * @param {{ name: string, expression: object }[]} bindings
 * @param {{ lowestValues?: Map<string, object>|null }|null} caller Su contexto.
 * @param {(expression: object, context: object) => object} classify
 * @returns {Map<string, object>}
 */
export function smallParameters(bindings, caller, classify) {
    const lowest = caller?.lowestValues ?? new Map();

    return new Map(bindings.flatMap(({ name, expression }) => {
        if (caller == null || expression == null) {
            return [];
        }

        const order = classify(expression, caller);

        if (!order.known) {
            return [[name, Cost.unknown()]];
        }

        return isBounded(order) || [...expressionSymbols(expression)].some(symbol => lowest.has(symbol))
            ? [[name, Cost.constant(0)]]
            : [];
    }));
}

/** Distingue esos parámetros en una caché, y si se sabe algo de lo que valen. */
export function keyOfSmall(small) {
    return [...small].map(([name, { kind }]) => `${name}=${kind}`).join(",");
}

/**
 * Al suponer que esos parámetros crecen, los casos extremos de la función dejaron
 * fuera una rama (`si k < 5`) o un ciclo (de `k` a 5) que sí cuestan si valen poco.
 *
 * @param {object} definition
 * @param {Map<string, object>} small Ver `smallParameters`.
 */
export function losesWork({ node }, small) {
    return [...small.keys()].some(name => node.losesWorkWithSmall?.has(name));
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

    return asCeiling(ceiling);
}
