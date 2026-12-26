import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { directionOf } from "../algebra/CostMonotonicity.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import {
    EventualSign,
    createUnknownOrder,
    orderKey,
    asymptoticOrderVariables
} from "../asymptotic/AsymptoticOrder.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";

/**
 * Trabajo que acota al de todos los niveles de una recursión.
 *
 * El trabajo de un nivel se expresa con sus parámetros y su orden supone que
 * crecen, pero la recursión puede pasar otra cosa. Con `F(n - 1, 0)`, un ciclo de
 * `m` a 10 que no daba vueltas da once en todos los niveles menos el primero; con
 * `F(n - 1, m - 1)` da cada vez más cuando `m` pasa de cero.
 *
 * Primero se averigua entre qué valores se mueve cada parámetro. Si el trabajo
 * cambia siempre en el mismo sentido con él, su mayor valor está en un extremo.
 *
 * @typedef {object} LevelEquation
 * @property {string} name Función.
 * @property {string[]} parameters
 * @property {object|null} measure
 * @property {{ callee: string, args: object[] }[]} calls Llamadas a las
 *   funciones de la misma recursión.
 *
 * @typedef {{ low: boolean, negative: boolean, high: boolean }} Movement Un
 *   nivel puede recibir menos que el anterior (hasta 0), menos que 0 o más.
 */

/** Parámetros que forman la medida de una recursión. */
export function measuredParameters(measure) {
    return [
        measure?.parameter, measure?.index, measure?.bound, measure?.array,
        measure?.lower, measure?.upper, ...(measure?.names ?? [])
    ].filter(name => name != null);
}

/**
 * Entre qué valores se mueve cada parámetro a lo largo de la recursión.
 *
 * Un parámetro se compara con el del mismo nombre de quien llama. Lo que se mueve
 * en una función se mueve también en las que reciben algo calculado con ello.
 *
 * @param {LevelEquation[]} equations
 * @returns {Map<string, Map<string, Movement>>} Por función y parámetro; sin
 *   entrada si todos los niveles reciben lo mismo.
 */
export function parameterMovements(equations) {
    const byName = new Map(equations.map(equation => [equation.name, equation]));
    const movements = new Map(equations.map(({ name }) => [name, new Map()]));

    for (let changed = true; changed;) {
        changed = false;

        for (const { name, calls } of equations) {
            const own = movements.get(name);

            for (const { callee, args } of calls) {
                const target = byName.get(callee);
                // La medida no pasa de su caso base.
                const measured = new Set(measuredParameters(target?.measure));

                target?.parameters.forEach((parameter, position) => {
                    const next = movementOf(args[position], parameter, own);
                    const known = movements.get(callee).get(parameter);
                    const merged = {
                        low: next.low || known?.low === true,
                        negative: next.negative && !measured.has(parameter) || known?.negative === true,
                        high: next.high || known?.high === true
                    };

                    if (Object.keys(merged).some(key => merged[key] && !known?.[key])) {
                        movements.get(callee).set(parameter, merged);
                        changed = true;
                    }
                });
            }
        }
    }

    return movements;
}

function movementOf(argument, parameter, own) {
    if (argument == null) {
        return { low: true, negative: true, high: true };
    }

    const inherited = [...expressionSymbols(argument)]
        .map(name => own.get(name))
        .filter(Boolean);
    const some = key => inherited.some(movement => movement[key]);
    const negativeNames = new Set([...own].filter(([, { negative }]) => negative).map(([name]) => name));

    return {
        low: some("low") || !isAtLeast(argument, parameter),
        negative: some("negative") && !isNonNegative(argument, negativeNames) ||
            !isNonNegative(argument, new Set()),
        high: some("high") || !isAtMost(argument, parameter)
    };
}

/**
 * Orden del mayor trabajo entre todos los niveles.
 *
 * @param {object} toll Trabajo de un nivel.
 * @param {Map<string, Movement>} movements Los de los parámetros de la función.
 * @param {object} options
 * @param {(expression: object) => object} options.classify
 * @param {(variable: string) => string[]|null} options.parametersBehind
 *   Parámetros de los que depende una magnitud del orden.
 * @param {Iterable<string>} options.measured Parámetros de la medida: sólo
 *   cuentan si aparecen aparte de ella.
 * @param {(call: object) => object|null} [options.costOf] Costo de la llamada a
 *   un auxiliar, con sus argumentos.
 * @param {Set<string>} [options.constants] Parámetros que empiezan valiendo una
 *   constante, que `classify` ya sustituye.
 * @returns {{ order: object, above: boolean }} `above`: algún nivel puede
 *   trabajar menos.
 */
export function tollOfAllLevels(toll, movements, {
    classify, parametersBehind, measured, costOf = () => null, constants = new Set()
}) {
    const order = classify(toll);

    if (movements.size === 0 || !order.known) {
        return { order, above: false };
    }

    const dependsOn = (result, parameter) => asymptoticOrderVariables(result).some(variable =>
        variable !== MEASURE_NAME && (parametersBehind(variable) ?? [parameter]).includes(parameter)
    );
    const own = new Set(measured);
    const mentioned = expressionSymbols(toll);
    const moving = [...movements]
        .filter(([parameter]) => mentioned.has(parameter))
        .filter(([parameter]) => !own.has(parameter) || dependsOn(order, parameter))
        .map(([parameter, movement]) => ({
            parameter,
            movement,
            direction: directionWith(toll, parameter, movements, costOf)
        }));

    if (moving.length === 0) {
        return { order, above: false };
    }

    const lost = moving.find(({ direction }) => direction == null);

    if (lost != null) {
        return { order: unboundedToll(lost.parameter), above: true };
    }

    const highest = classify(atExtreme(toll, moving, 1));
    const unbounded = highest.known && moving.find(({ parameter, movement, direction }) =>
        (direction > 0 ? movement.high : movement.negative) &&
        highest.eventualSign !== EventualSign.NEGATIVE &&
        (constants.has(parameter) || dependsOn(highest, parameter))
    );

    if (unbounded) {
        return { order: unboundedToll(unbounded.parameter), above: true };
    }

    const lowest = classify(atExtreme(toll, moving, -1));

    return {
        order: highest,
        above: !lowest.known || !highest.known || orderKey(lowest) !== orderKey(highest) ||
            moving.some(({ parameter }) => dependsOn(highest, parameter))
    };
}

/** Orden desconocido porque el trabajo cambia de un modo que no se sabe acotar. */
export function unboundedToll(name) {
    return createUnknownOrder(
        "CLRS_RECURRENCE_ARGUMENT_UNSUPPORTED",
        `El trabajo de cada nivel depende de ${name}, que cambia en la llamada recursiva.`
    );
}

/** El trabajo con cada parámetro en el extremo que más (`side` 1) o menos (-1) lo encarece. */
function atExtreme(toll, moving, side) {
    return substituteCostExpression(toll, new Map(moving
        .filter(({ direction }) => direction * side < 0)
        .map(({ parameter, movement }) => [
            parameter,
            movement.negative
                ? Cost.product([Cost.constant(-1), Cost.symbol(parameter)])
                : movement.low ? Cost.constant(0) : Cost.symbol(parameter)
        ])
    ));
}

function directionWith(toll, parameter, movements, costOf) {
    const names = new Set([...movements]
        .filter(([, { negative }]) => negative)
        .map(([name]) => name));
    const magnitude = {
        directionAt(node) {
            if (node.kind === CostExpressionKind.SYMBOL) {
                return node.name === parameter ? 1 : 0;
            }

            if (!expressionSymbols(node).has(parameter)) {
                return 0;
            }

            if (node.kind !== CostExpressionKind.CALL) {
                return undefined;
            }

            if (node.name === S.LENGTH) {
                return 1;
            }

            const cost = costOf(node);

            return cost == null ? undefined : directionOf(cost, magnitude);
        },
        // Lo que no depende del parámetro son costos y vueltas de otros ciclos.
        isNonNegative: node => !expressionSymbols(node).has(parameter) || isNonNegative(node, names)
    };

    return directionOf(toll, magnitude);
}

/** No es negativa si no lo son los parámetros, salvo los de `negative`. */
function isNonNegative(expression, negative) {
    const node = simplifyCostExpression(expression);
    const every = nodes => nodes.every(item => isNonNegative(item, negative));

    switch (node.kind) {
        case CostExpressionKind.SYMBOL:
            return !negative.has(node.name);
        case CostExpressionKind.CONSTANT:
            return node.value >= 0;
        case CostExpressionKind.GROUP:
            return isNonNegative(node.expression, negative);
        case CostExpressionKind.SUM:
            return every(node.terms);
        case CostExpressionKind.PRODUCT:
            return every(node.factors);
        case CostExpressionKind.QUOTIENT:
            return every([node.numerator, node.denominator]);
        case CostExpressionKind.POWER:
            return isNonNegative(node.base, negative);
        case CostExpressionKind.MAXIMUM:
            return node.expressions.some(item => isNonNegative(item, negative));
        case CostExpressionKind.MINIMUM:
            return every(node.expressions);
        case CostExpressionKind.SUMMATION:
            return isNonNegative(node.term, negative);
        case CostExpressionKind.CALL: {
            const definition = getStandardLibraryDefinition(node.name);

            // El costo de otra función del programa.
            return definition == null || definition.symbolicEffect != null && every(node.args);
        }
        default:
            return false;
    }
}

/** `expression ≤ parameter` para entradas grandes, por su forma. */
function isAtMost(expression, parameter) {
    const node = simplifyCostExpression(expression);

    switch (node.kind) {
        case CostExpressionKind.SYMBOL:
            return node.name === parameter;
        case CostExpressionKind.CONSTANT:
            return true;
        case CostExpressionKind.GROUP:
            return isAtMost(node.expression, parameter);
        case CostExpressionKind.SUM: {
            const { rest, shift } = splitConstants(node.terms, 0, (total, value) => total + value);

            return shift <= 0 && rest.length === 1 && isAtMost(rest[0], parameter);
        }
        case CostExpressionKind.DIFFERENCE:
            return isNonNegative(node.right, new Set()) && isAtMost(node.left, parameter);
        case CostExpressionKind.PRODUCT: {
            const { rest, shift: scale } = splitConstants(node.factors, 1, (total, value) => total * value);

            return scale >= 0 && scale <= 1 && rest.length === 1 && isAtMost(rest[0], parameter);
        }
        case CostExpressionKind.QUOTIENT:
            return node.denominator.kind === CostExpressionKind.CONSTANT && node.denominator.value >= 1 &&
                isAtMost(node.numerator, parameter);
        case CostExpressionKind.MINIMUM:
            return node.expressions.some(item => isAtMost(item, parameter));
        case CostExpressionKind.CALL: {
            const effect = getStandardLibraryDefinition(node.name)?.symbolicEffect;

            return effect?.kind === StandardLibrarySymbolicEffect.ROUNDING &&
                effect.direction === "floor" &&
                isAtMost(node.args[0], parameter);
        }
        default:
            return false;
    }
}

/** `expression ≥ parameter`, por su forma. */
function isAtLeast(expression, parameter) {
    const node = simplifyCostExpression(expression);

    switch (node.kind) {
        case CostExpressionKind.SYMBOL:
            return node.name === parameter;
        case CostExpressionKind.GROUP:
            return isAtLeast(node.expression, parameter);
        case CostExpressionKind.SUM: {
            const main = node.terms.find(term => isAtLeast(term, parameter));

            return main != null && node.terms.every(term => term === main || isNonNegative(term, new Set()));
        }
        case CostExpressionKind.PRODUCT: {
            const { rest, shift: scale } = splitConstants(node.factors, 1, (total, value) => total * value);

            return scale >= 1 && rest.length === 1 && isAtLeast(rest[0], parameter);
        }
        case CostExpressionKind.MAXIMUM:
            return node.expressions.some(item => isAtLeast(item, parameter));
        default:
            return false;
    }
}

function splitConstants(nodes, initial, merge) {
    const isConstant = node => node.kind === CostExpressionKind.CONSTANT;

    return {
        rest: nodes.filter(node => !isConstant(node)),
        shift: nodes.filter(isConstant).reduce((total, { value }) => merge(total, value), initial)
    };
}
