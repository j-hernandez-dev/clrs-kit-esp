import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import {
    asCeiling,
    constantOrder,
    multiplyOrders,
    orderDominates,
    orderKey,
    sumOrders,
    withOrderMetadata
} from "../asymptotic/AsymptoticOrder.js";
import { isConstantGrowthTerm } from "../asymptotic/GrowthTerm.js";
import { splitToll } from "./RecurrenceToll.js";

/**
 * Trabajo de los niveles en que una recursión ya es pequeña.
 *
 * Una recurrencia se resuelve con el trabajo de un nivel grande. Aparte cuentan el
 * caso base y los niveles pequeños, en los que un ciclo de `k` a 5 sí da vueltas. Con
 * una llamada por nivel son un número fijo; con varias, tantos como hojas tiene el
 * árbol: `T(n) = 2T(n/2) + 1` con `T(1) = m` cuesta `Θ(n·m)`.
 */

/**
 * Lo menos que vale cada parámetro de la medida a lo largo de la recursión: el que
 * se reduce llega a 0, el índice que avanza empieza ahí y `r` llega hasta `p`.
 *
 * @param {object|null} measure
 * @returns {Map<string, object>}
 */
export function lowestLevels(measure) {
    const falling = [measure?.parameter, measure?.index, measure?.lower, ...(measure?.names ?? [])];

    return new Map([
        ...falling.filter(name => name != null).map(name => [name, Cost.constant(0)]),
        ...(measure?.upper == null ? [] : [[measure.upper, Cost.symbol(measure.lower)]])
    ]);
}

/**
 * Finales del árbol de llamadas, del orden de todas ellas si alguna alternativa hace
 * más de una.
 *
 * @param {{ total: number|null, solve: (toll: object) => object }[]} alternatives
 *   Llamadas que hace cada una (`null` si varía) y su solución con un trabajo dado.
 */
export function numberOfEnds(alternatives) {
    const branching = alternatives.filter(({ total }) => total == null || total > 1);

    return branching.length === 0
        ? constantOrder()
        : sumOrders(branching.map(({ solve }) => solve(constantOrder())));
}

/**
 * Costo de los casos base, contando todos los finales. Si no cuestan todos lo mismo,
 * a cuál se llega puede depender de la paridad de la medida: sólo es una cota superior.
 *
 * @param {object[]} orders Orden de cada caso base, con la medida como variable.
 * @param {object} ends
 * @param {object} options
 * @param {boolean} options.onlySmall Sólo ocurren con una medida pequeña. Si no, uno
 *   puede darse en el primer nivel, con toda la entrada.
 * @param {boolean} [options.isFloor] Se busca lo que cuestan al menos.
 * @returns {object[]}
 */
export function costOfBases(orders, ends, { onlySmall, isFloor = false }) {
    const costs = orders.map(order => costOfBase(order, ends, onlySmall));

    if (new Set(costs.map(orderKey)).size <= 1) {
        return costs;
    }

    return costs.map(isFloor ? constantOrder : asCeiling);
}

function costOfBase(order, ends, onlySmall) {
    if (!order.known || order.terms.every(isConstantGrowthTerm)) {
        return order;
    }

    const parts = splitToll(order);

    if (!ends.known || parts == null) {
        return ends.known ? asCeiling(multiplyOrders([order, ends])) : ends;
    }

    return sumOrders(parts.flatMap(({ factor, work }) => [
        ...(onlySmall ? [] : [multiplyOrders([factor, work])]),
        multiplyOrders([withOrderMetadata(factor, { boundKind: work.boundKind }), ends])
    ]));
}

/**
 * Lo que cuestan a lo más los niveles pequeños, tomen la rama que tomen.
 *
 * @param {object} small Trabajo de un nivel cualquiera, contando los pequeños.
 * @param {object} ends
 */
export function costOfAnySmallLevel(small, ends) {
    const factors = small.known ? splitToll(small)?.map(({ factor }) => factor) : null;

    return asCeiling(multiplyOrders([factors == null ? small : sumOrders(factors), ends]));
}

/**
 * Lo que añaden los niveles pequeños a los grandes, como cota superior.
 *
 * @param {object} large Trabajo de un nivel grande.
 * @param {object} small El de uno cualquiera, contando los pequeños.
 * @param {object} ends
 * @returns {object|null} `null` si no trabajan en nada que no recorran los demás.
 */
export function costOfSmallLevels(large, small, ends) {
    if (!small.known) {
        return small;
    }

    const known = splitToll(large);
    const factors = splitToll(small)?.map(({ factor }) => factor);

    if (known == null || factors == null) {
        return orderDominates(large, small) ? null : asCeiling(multiplyOrders([small, ends]));
    }

    const added = factors.filter(factor =>
        !known.some(part => orderDominates(part.factor, factor))
    );

    return added.length === 0
        ? null
        : asCeiling(multiplyOrders([sumOrders(added), ends]));
}
