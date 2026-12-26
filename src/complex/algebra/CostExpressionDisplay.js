import {
    CostExpressionKind,
    costExpressionKey
} from "./CostExpression.js";
import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";
import { formatCostExpression } from "./CostExpressionFormatter.js";
import { COST_UNIT_NAME } from "./CostUnit.js";

/**
 * Forma en línea de un costo: la misma estructura que el código (no se
 * distribuye ni se expande), sin ruido algebraico.
 *
 * - Los grupos desaparecen: el formateador ya pone paréntesis donde la
 *   precedencia los exige, así que `(c)` y `c + (c + c)` sobran.
 * - Sumas y productos anidados se aplanan.
 * - Los términos semejantes se agrupan: `c + c + c` es `3c` y
 *   `max(0, n)·2c + 8c·max(0, n)` es `10c max(0, n)`.
 * - En un producto, primero el coeficiente numérico, después las constantes
 *   de costo y luego el resto en su orden original: `c(n + 1)`.
 * - `max`/`min` con alternativas iguales se reduce a una sola, y con
 *   múltiplos del mismo término (`max(2c, 3c)`) al mayor o al menor.
 *
 * El resultado es determinista: la misma expresión da siempre el mismo texto.
 */
export function displayCostExpression(expression) {
    return normalize(expression);
}

export function formatInlineCost(expression) {
    return formatCostExpression(displayCostExpression(expression));
}

/**
 * Clave de comparación de la forma en línea: estructural, salvo que el orden
 * de los factores de un producto y de los términos de una suma no importa.
 * No usa el canonicalizador para que la presentación no dependa del álgebra
 * del análisis.
 */
export function displayKey(expression) {
    switch (expression.kind) {
        case CostExpressionKind.SUM:
            return `sum(${expression.terms.map(displayKey).sort().join(",")})`;
        case CostExpressionKind.PRODUCT:
            return `product(${expression.factors.map(displayKey).sort().join(",")})`;
        case CostExpressionKind.GROUP:
            return displayKey(expression.expression);
        default:
            return costExpressionKey(expression);
    }
}

const COST_CONSTANTS = new Set([COST_UNIT_NAME]);

function normalize(node) {
    switch (node.kind) {
        case CostExpressionKind.GROUP:
            return normalize(node.expression);
        case CostExpressionKind.SUM:
            return normalizeSum(node.terms.map(normalize));
        case CostExpressionKind.PRODUCT:
            return normalizeProduct(node.factors.map(normalize));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(normalize(node.left), normalize(node.right));
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(
                normalize(node.numerator),
                normalize(node.denominator)
            );
        case CostExpressionKind.POWER:
            return Cost.power(normalize(node.base), normalize(node.exponent));
        case CostExpressionKind.LOGARITHM:
            return Cost.logarithm(
                normalize(node.argument),
                node.base == null ? null : normalize(node.base)
            );
        case CostExpressionKind.FACTORIAL:
            return Cost.factorial(normalize(node.argument));
        case CostExpressionKind.CALL:
            return returnedValue(node) ??
                Cost.call(node.name, node.args.map(normalize));
        case CostExpressionKind.MAXIMUM:
            return normalizeExtremum(node.expressions.map(normalize), 1);
        case CostExpressionKind.MINIMUM:
            return normalizeExtremum(node.expressions.map(normalize), -1);
        case CostExpressionKind.SUMMATION:
            return Cost.summation(
                node.index,
                normalize(node.lower),
                normalize(node.upper),
                normalize(node.term),
                node.step
            );
        case CostExpressionKind.EQUATION:
            return Cost.equation(normalize(node.left), normalize(node.right));
        case CostExpressionKind.RECURRENCE:
            return Cost.recurrence(normalize(node.left), normalize(node.right));
        default:
            return node;
    }
}

const RETURNED_VALUE = /^(.+)@\d+:\d+$/u;

/**
 * `salida(F@línea:columna, desde, hasta)` es el valor que devolvió la llamada
 * a `F` en esa posición (ver `ReturnRange.js`). En línea se escribe `⟨F⟩`:
 * el identificador interno no dice nada al leer el código.
 */
function returnedValue(node) {
    const id = node.args?.[0];
    const match =
        node.name === "salida" &&
        node.args.length === 3 &&
        id?.kind === CostExpressionKind.SYMBOL
            ? RETURNED_VALUE.exec(id.name)
            : null;

    return match == null
        ? null
        : Cost.symbol(`⟨${match[1]}⟩`);
}

/**
 * Valores devueltos por llamadas que aparecen en el costo, con su rango:
 * `{ name: "PARTICION", line: 16, low, high }`.
 */
export function returnedValues(expression) {
    const found = new Map();
    const visit = node => {
        if (node == null || typeof node !== "object") {
            return;
        }

        if (node.kind === CostExpressionKind.CALL && returnedValue(node) != null) {
            const id = node.args[0].name;

            if (!found.has(id)) {
                found.set(id, {
                    name: RETURNED_VALUE.exec(id)[1],
                    line: Number(id.split("@")[1].split(":")[0]),
                    low: node.args[1],
                    high: node.args[2]
                });
            }
        }

        for (const value of Object.values(node)) {
            if (Array.isArray(value)) {
                value.forEach(visit);
            } else if (value?.kind != null) {
                visit(value);
            }
        }
    };

    visit(expression);

    return [...found.values()];
}

function normalizeSum(items) {
    const terms = items.flatMap(item =>
        item.kind === CostExpressionKind.SUM ? item.terms : [item]
    );
    const groups = new Map();

    for (const term of terms) {
        const { coefficient, rest } = splitCoefficient(term);
        const key = rest == null ? "" : displayKey(rest);
        const group = groups.get(key);

        if (group == null) {
            groups.set(key, { coefficient, rest });
        } else {
            group.coefficient += coefficient;
        }
    }

    const combined = [...groups.values()]
        .filter(group => Math.abs(group.coefficient) > 1e-12)
        .map(group => withCoefficient(group.coefficient, group.rest));

    if (combined.length === 0) {
        return Cost.constant(0);
    }

    return combined.length === 1 ? combined[0] : Cost.sum(combined);
}

function normalizeProduct(items) {
    const factors = items.flatMap(item =>
        item.kind === CostExpressionKind.PRODUCT ? item.factors : [item]
    );
    let coefficient = 1;
    const constants = [];
    const others = [];

    for (const factor of factors) {
        if (factor.kind === CostExpressionKind.CONSTANT) {
            coefficient *= factor.value;
        } else if (
            factor.kind === CostExpressionKind.SYMBOL &&
            COST_CONSTANTS.has(factor.name)
        ) {
            constants.push(factor);
        } else {
            others.push(factor);
        }
    }

    if (coefficient === 0) {
        return Cost.constant(0);
    }

    return withCoefficient(
        coefficient,
        productOf([...constants, ...others])
    );
}

/**
 * `max` y `min` de alternativas: se quitan las repetidas y, si todas son
 * múltiplos positivos de un mismo término, queda la de mayor (o menor)
 * coeficiente.
 */
function normalizeExtremum(items, direction) {
    const flattened = items.flatMap(item =>
        item.kind === (direction > 0
            ? CostExpressionKind.MAXIMUM
            : CostExpressionKind.MINIMUM)
            ? item.expressions
            : [item]
    );
    const unique = new Map();

    for (const item of flattened) {
        unique.set(displayKey(item), item);
    }

    const alternatives = [...unique.values()];

    if (alternatives.length === 1) {
        return alternatives[0];
    }

    const split = alternatives.map(splitCoefficient);
    const restKeys = new Set(split.map(item =>
        item.rest == null ? "" : displayKey(item.rest)
    ));

    if (
        restKeys.size === 1 &&
        split.every(item => item.coefficient > 0)
    ) {
        const chosen = split.reduce((best, item) =>
            (item.coefficient - best.coefficient) * direction > 0
                ? item
                : best
        );

        return withCoefficient(chosen.coefficient, chosen.rest);
    }

    return direction > 0
        ? Cost.maximum(alternatives)
        : Cost.minimum(alternatives);
}

/**
 * Separa el coeficiente numérico: `3c·n` es (3, c·n), `5` es (5, null).
 */
function splitCoefficient(term) {
    if (term.kind === CostExpressionKind.CONSTANT) {
        return { coefficient: term.value, rest: null };
    }

    if (term.kind === CostExpressionKind.PRODUCT) {
        let coefficient = 1;
        const factors = [];

        for (const factor of term.factors) {
            if (factor.kind === CostExpressionKind.CONSTANT) {
                coefficient *= factor.value;
            } else {
                factors.push(factor);
            }
        }

        return { coefficient, rest: productOf(factors) };
    }

    return { coefficient: 1, rest: term };
}

function withCoefficient(coefficient, rest) {
    if (rest == null) {
        return Cost.constant(roundCoefficient(coefficient));
    }

    if (coefficient === 1) {
        return rest;
    }

    const factors = rest.kind === CostExpressionKind.PRODUCT
        ? rest.factors
        : [rest];

    return Cost.product([
        Cost.constant(roundCoefficient(coefficient)),
        ...factors
    ]);
}

function productOf(factors) {
    if (factors.length === 0) {
        return null;
    }

    return factors.length === 1 ? factors[0] : Cost.product(factors);
}

function roundCoefficient(value) {
    const rounded = Math.round(value * 1e9) / 1e9;

    return Object.is(rounded, -0) ? 0 : rounded;
}
