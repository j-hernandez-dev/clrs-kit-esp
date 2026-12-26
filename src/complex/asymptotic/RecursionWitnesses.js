import { FunctionCostScenario } from "../function-summary/index.js";
import { constantOrder, isTight, orderDominates, orderKey, sumOrders, withOrderMetadata } from "./AsymptoticOrder.js";
import { isConstantGrowthTerm } from "./GrowthTerm.js";
import { mentionsCall } from "../algebra/CostExpressionParts.js";

/**
 * Casos extremos de una recursión a partir de entradas testigo.
 *
 * El costo mínimo (`low`) y el máximo (`high`) del cuerpo con un testigo siguen
 * llamando a la función. Si todos los niveles reciben ese testigo, la recurrencia
 * `T(…) = low` acota por debajo esas ejecuciones y `T(…) = high` por arriba. Así
 * la inserción recursiva tiene mejor caso `Θ(n)` —con todos los elementos iguales
 * ningún nivel mueve nada— aunque el peor nivel mueva `n`.
 *
 * @typedef {object} LevelSolution
 * @property {object} order
 * @property {object|null} analysis Análisis de la recurrencia; `null` si con ese
 *   costo la función no vuelve a llamarse.
 *
 * @typedef {(expression: object, scenario: string, options?: { lowerBound?: boolean }) =>
 *   LevelSolution} SolveLevel Resuelve `T(…) = expression`.
 */

const CONSTANT_WITNESS = /^pool-/u;

/**
 * Testigos que llegan iguales a todos los niveles. Los ordenados y los que
 * dependen del tamaño no se reutilizan: el nivel siguiente recibe otro tamaño o
 * un arreglo que ya se modificó.
 */
function keptOracles(node) {
    const { levels, executionOracles: oracles = [] } = node;

    return levels == null ? [] : oracles.filter((oracle, index) => index === 0
        ? levels.scale
        : CONSTANT_WITNESS.test(oracle.id) && levels.keeps(oracle)
    );
}

/** Cotas inferiores del peor caso: lo que cuesta al menos cada testigo. */
export function witnessedWorstOrders(node, name, solve) {
    return keptOracles(node)
        .map(({ id }) => node.executionBounds?.[id]?.low)
        .filter(low => low != null && mentionsCall(low, name))
        .map(low => solve(low, FunctionCostScenario.WORST, { lowerBound: true }).order)
        .filter(isTight);
}

/**
 * Mejor caso: el testigo más barato y lo que cuesta al menos toda ejecución. Un
 * testigo que sale sin volver a llamarse sólo tiene que valer en el primer nivel.
 *
 * @param {object} node Nodo de costo de la función.
 * @param {string} name Nombre de costo (`TF`).
 * @param {SolveLevel} solve
 * @param {(expression: object) => object} smallLevels Lo más que cuestan los niveles
 *   de medida pequeña: ahí se cumplen condiciones que en los demás no (`si k == 1`).
 * @returns {{ order: object, lower: object|null, oracle: object, expression: object, analysis: object|null }|null}
 *   `null` si no se conoce ni el peor caso.
 */
export function bestOfLevels(node, name, solve, smallLevels) {
    const kept = keptOracles(node);
    const bounds = node.executionBounds ?? {};
    const [any] = node.executionOracles ?? [];
    const floor = kept.includes(any)
        ? solve(bounds[any.id].low, FunctionCostScenario.LOWER, { lowerBound: true }).order
        : null;
    const lower = floor != null && isTight(floor) ? floor : null;
    const worst = node.costExpression.right;
    const candidates = [
        ...(node.executionOracles ?? [])
            .filter(oracle => bounds[oracle.id] != null && (
                kept.includes(oracle) || !mentionsCall(bounds[oracle.id].high, name)
            ))
            .map(oracle => {
                const expression = bounds[oracle.id].high;
                const solved = solve(expression, FunctionCostScenario.BEST);

                return {
                    oracle, expression, ...solved,
                    order: mentionsCall(expression, name)
                        ? sumOrders([solved.order, smallLevels(expression)])
                        : solved.order
                };
            }),
        // El mejor caso nunca cuesta más que el peor.
        { oracle: any, expression: worst, ...solve(worst, FunctionCostScenario.WORST) }
    ].filter(({ order }) => order.known);
    const best = candidates.find(candidate =>
        candidates.every(other => orderDominates(other.order, candidate.order))
    ) ?? candidates[0];

    if (best == null) {
        return null;
    }

    // Toda ejecución cuesta al menos una constante.
    const reached = best.order.terms.every(isConstantGrowthTerm) ||
        lower != null && orderKey(lower) === orderKey(best.order);

    return {
        ...best,
        order: withOrderMetadata(best.order, { boundKind: reached ? "tight" : "upper" }),
        lower
    };
}

/**
 * Órdenes de la recursión cuando algunos parámetros valen una constante. Los casos
 * extremos se decidieron para parámetros que crecen; con una constante queda el
 * techo y, si ninguna condición dependía de ella, lo que cuesta al menos toda
 * ejecución.
 *
 * @param {object} node
 * @param {SolveLevel} solve Con las constantes ya sustituidas.
 * @param {boolean} floorHolds
 * @returns {{ best: object, worst: object, lower: object }}
 */
export function ordersWithConstants(node, solve, floorHolds) {
    const [any] = node.executionOracles ?? [];
    const ceiling = solve(node.costExpression.right, FunctionCostScenario.WORST).order;
    const floor = floorHolds && node.levels?.scale === true && node.executionBounds?.[any?.id] != null
        ? solve(node.executionBounds[any.id].low, FunctionCostScenario.LOWER, { lowerBound: true }).order
        : null;
    const lower = floor != null && isTight(floor) ? floor : null;
    const reached = lower != null && ceiling.known && orderKey(lower) === orderKey(ceiling);
    const order = ceiling.known
        ? withOrderMetadata(ceiling, { boundKind: reached ? "tight" : "upper" })
        : ceiling;

    return { best: order, worst: order, lower: lower ?? constantOrder() };
}
