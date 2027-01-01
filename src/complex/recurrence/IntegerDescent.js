import { CostExpressionKind } from "../algebra/CostExpression.js";
import { withoutNoise } from "../algebra/ExactNumber.js";
import { costParts } from "../algebra/CostExpressionParts.js";
import { getStandardLibraryDefinition, StandardLibrarySymbolicEffect } from "../../standard-library/StandardLibraryCatalog.js";
import { roundingOf } from "../../standard-library/Rounding.js";

/**
 * Los valores enteros por los que pasa una recursión que redondea.
 *
 * `F(Techo(n / 2))` reduce `n` a la mitad mientras es grande, pero `Techo(1 / 2)` vuelve a ser 1: si el caso base no lo
 * detiene, no termina nunca. La aproximación real `n / 2` no lo ve. Aquí se calcula cada llamada con sus redondeos: desde un
 * umbral todas restan al menos una unidad, y por debajo hay pocos valores, que se recorren uno a uno.
 */

/** Hasta dónde se buscan el umbral y los valores que siguen a los pequeños. */
const REGION_LIMIT = 4096;

/** Los denominadores que se reconocen en una división. */
const DENOMINATOR_LIMIT = 12;

/** Dónde puede empezar un intervalo, para saber si lo que mide la mitad depende de ello. */
const ORIGINS = Object.freeze(Array.from({ length: 2 * DENOMINATOR_LIMIT + 1 }, (_, index) => index - DENOMINATOR_LIMIT));

/**
 * Cómo cambia la medida en una llamada, calculada con los redondeos de sus argumentos.
 *
 * @param {{ from: any, to: any, parameters: string[], args: any[], node?: object | null }} call `from` es la medida de la función
 *   que llama y `to`, la de la llamada.
 * @returns {Readonly<{ node: object | null, next: (size: number) => number[] }> | null} Nada, si la medida no es un parámetro ni un
 *   intervalo. `next` da los valores posibles, o ninguno si dependen de otra cosa.
 */
export function integerStep({ from, to, parameters, args, node = null }) {
    const measured = measuredArguments(to, parameters, args);

    if (measured == null || from?.kind !== "parameter" && from?.kind !== "interval") {
        return null;
    }

    return Object.freeze({
        node,
        next(size) {
            const values = new Set(statesOf(from, size).map(state => measureOf(to, measured, state)));

            return [...values].some(value => !Number.isFinite(value)) ? [] : [...values];
        }
    });
}

/**
 * Si toda recursión que empieza con un valor grande llega a un caso base. Desde el umbral cada vuelta disminuye, así que basta con
 * recorrer los valores que quedan por debajo: ninguno puede volver a sí mismo ni seguir bajando sin fin.
 *
 * @param {{
 *   calls: Array<{ from: string, to: string, transition: any }>,
 *   isStopped: (name: string, size: number, node: object | null) => boolean
 * }} recursion `from` y `to` son funciones, que pueden ser la misma. `isStopped` dice si con ese valor no se llega a esa llamada.
 */
export function reachesBase({ calls, isStopped }) {
    const steps = calls.flatMap(({ from, to, transition }) =>
        (transition?.steps ?? [null]).map(step => step && { from, to, ...step }));
    const threshold = Math.max(...calls.map(({ transition }) => descentThreshold(transition)));

    if (steps.includes(null) || !(threshold <= REGION_LIMIT)) {
        return false;
    }

    const start = lowestEntry(calls, threshold);

    if (start == null) {
        return false;
    }

    /** Lo que sigue a cada valor, o null si alguna llamada no se puede calcular. */
    const following = ({ name, size }) => {
        const reached = steps.filter(({ from, node }) => from === name && !isStopped(name, size, node));
        const values = reached.map(({ to, next }) => next(size).map(value => ({ name: to, size: value })));

        return values.every(items => items.length > 0 && items.every(item => Number.isSafeInteger(item.size)))
            ? values.flat()
            : null;
    };
    const names = new Set(calls.map(({ from }) => from));
    const entries = [...names].flatMap(name =>
        Array.from({ length: threshold - start }, (_, index) => ({ name, size: start + index })));

    return isAcyclic(entries, following, threshold);
}

/** Si ningún camino vuelve a pasar por un valor. Un camino que no deja de bajar no se acepta. */
function isAcyclic(entries, following, threshold) {
    const OPEN = 1;
    const DONE = 2;
    const marks = new Map();
    const keyOf = ({ name, size }) => `${size} ${name}`;

    for (const entry of entries) {
        const path = [{ state: entry, rest: null }];

        while (path.length > 0) {
            const top = path.at(-1);
            const key = keyOf(top.state);

            if (top.rest == null) {
                if (marks.get(key) === OPEN || top.state.size < -REGION_LIMIT) {
                    return false;
                }
                // Desde el umbral toda vuelta disminuye y acaba en uno de los valores que ya se recorren.
                top.rest = marks.get(key) === DONE || top.state.size >= threshold ? [] : following(top.state);
                if (top.rest == null) {
                    return false;
                }
                if (marks.get(key) !== DONE) { marks.set(key, OPEN); }
            }

            const state = top.rest.pop();

            if (state == null) {
                marks.set(key, DONE);
                path.pop();
            } else {
                path.push({ state, rest: null });
            }
        }
    }

    return true;
}

/** Los valores de los parámetros con los que la medida vale `size`. */
function statesOf(measure, size) {
    return measure.kind === "parameter"
        ? [new Map([[measure.parameter, size]])]
        : ORIGINS.map(origin => new Map([[measure.lower, origin], [measure.upper, origin + size - 1]]));
}

function measuredArguments(measure, parameters, args) {
    const names = measure?.kind === "parameter"
        ? [measure.parameter]
        : measure?.kind === "interval" ? [measure.lower, measure.upper] : null;

    return names?.map(name => args[parameters.indexOf(name)]) ?? null;
}

function measureOf(measure, measured, state) {
    const [first, second] = measured.map(argument => valueOf(argument, state));

    return measure.kind === "parameter" ? first : second - first + 1;
}

/** El valor de una expresión, o NaN si depende de algo que no se conoce. */
function valueOf(expression, state) {
    const value = part => valueOf(part, state);

    switch (expression?.kind) {
        case CostExpressionKind.CONSTANT:
            return expression.value;
        case CostExpressionKind.SYMBOL:
            return state.get(expression.name) ?? Number.NaN;
        case CostExpressionKind.GROUP:
            return value(expression.expression);
        case CostExpressionKind.SUM:
            return expression.terms.reduce((total, term) => total + value(term), 0);
        case CostExpressionKind.DIFFERENCE:
            return value(expression.left) - value(expression.right);
        case CostExpressionKind.PRODUCT:
            return expression.factors.reduce((total, factor) => total * value(factor), 1);
        case CostExpressionKind.QUOTIENT:
            return value(expression.numerator) / value(expression.denominator);
        case CostExpressionKind.POWER:
            return value(expression.base) ** value(expression.exponent);
        case CostExpressionKind.CALL: {
            const effect = getStandardLibraryDefinition(expression.name)?.symbolicEffect;
            const rounding = roundingOf(expression.name);

            if (expression.args.length !== 1) {
                return Number.NaN;
            }
            if (rounding != null) {
                return rounding.round(withoutNoise(value(expression.args[0])));
            }

            return effect?.kind === StandardLibrarySymbolicEffect.ROOT
                ? value(expression.args[0]) ** effect.exponent
                : Number.NaN;
        }
        default:
            return Number.NaN;
    }
}

/** Si algún argumento del que depende la medida se redondea. */
export function roundsMeasure({ affine }, parameters, args) {
    return args.some((argument, index) => affine.coefficients[parameters[index]] && containsRounding(argument));
}

function containsRounding(expression) {
    return expression != null && (
        expression.kind === CostExpressionKind.CALL && roundingOf(expression.name) != null ||
        costParts(expression).some(containsRounding));
}

/**
 * Lo más que se aparta una llamada de su valor aproximado: un redondeo lo cambia en menos de uno, y a veces también su
 * constante. Basta con no quedarse corto, porque sólo decide desde dónde se recorren los valores.
 */
const SPREAD = 4;

/** Desde qué valor una llamada resta al menos una unidad. */
function descentThreshold({ kind, ratio, offset = 0, exponent }) {
    switch (kind) {
        case "decrement":
            return 1;
        case "division":
            return hasKnownDenominator(ratio) ? Math.ceil((Math.abs(offset) + SPREAD + 1) / (1 - ratio)) : Infinity;
        case "power":
            return firstSize(1, size => size ** exponent + SPREAD <= size - 1);
        default:
            return Infinity;
    }
}

function hasKnownDenominator(ratio) {
    return Array.from({ length: DENOMINATOR_LIMIT }, (_, index) => ratio * (index + 1))
        .some(value => Math.abs(value - Math.round(value)) < 1e-9);
}

/** El menor valor al que lleva una llamada desde el umbral o desde más arriba. Nada, si no se conoce o no es entero. */
function lowestEntry(calls, threshold) {
    return calls.reduce((lowest, { transition: { kind, ratio, offset = 0, exponent, steps } }) => {
        const estimate = size => kind === "division" ? ratio * size + offset : kind === "power" ? size ** exponent : size;
        // Más allá, ninguna puede dar un valor tan pequeño como desde el umbral.
        const last = firstSize(threshold, size => estimate(size) > estimate(threshold) + 2 * SPREAD);

        if (last > REGION_LIMIT) {
            return null;
        }
        for (let size = threshold; size <= last && lowest != null; size += 1) {
            const values = steps.flatMap(({ next }) => next(size));

            lowest = values.length > 0 && values.every(Number.isSafeInteger) ? Math.min(lowest, ...values) : null;
        }

        return lowest;
    }, threshold);
}

function firstSize(start, accepts) {
    let size = start;

    while (size <= REGION_LIMIT && !accepts(size)) { size += 1; }

    return size <= REGION_LIMIT ? size : Infinity;
}
