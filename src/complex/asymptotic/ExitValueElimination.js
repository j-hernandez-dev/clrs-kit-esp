import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { directionOf } from "../algebra/CostMonotonicity.js";
import { isConstantGrowthTerm } from "./GrowthTerm.js";
import {
    createUnknownOrder,
    orderKey,
    sumOrders,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { isCostUnit } from "../algebra/CostUnit.js";

/**
 * Eliminación de valores de salida de ciclos.
 *
 * Un ciclo con contador exacto expresa sus vueltas con los valores que sus
 * variables tienen al salir: `salida(id, desde, hasta)`. Los ciclos
 * siguientes los usan como valor inicial. Un costo con esos valores es una
 * función de varias variables acotadas en una caja.
 *
 * Si el costo es multilineal en ellas (sumas, productos con a lo más un
 * factor que las contiene y `max(0, L)` con `L` lineal y no negativo en toda
 * la caja), sus extremos están en las esquinas. Entonces:
 *
 * - si todas las esquinas tienen el mismo orden, el costo tiene ese orden
 *   (Θ si las esquinas lo tienen): es el caso de la mezcla, donde las vueltas
 *   del primer ciclo y los restos de los otros dos suman siempre n + m;
 * - si no, la suma de los órdenes de las esquinas es una cota superior.
 *
 * Los extremos también están en las esquinas si el costo no cambia de sentido
 * en cada valor: dos ciclos anidados hasta la posición de una búsqueda cuestan
 * más cuanto más lejos esté.
 *
 * Cualquier otra forma no se elimina y el orden queda desconocido.
 */
export const EXIT_VALUE_CALL = "salida";

const MAX_EXIT_VALUES = 4;

export function eliminateExitValues(expression, { classify, resolveSymbol }) {
    const exits = new Map();

    collectExitValues(expression, exits);

    if (exits.size === 0) {
        return null;
    }

    if (exits.size > MAX_EXIT_VALUES) {
        return unresolved();
    }

    const resolved = simplifyCostExpression(
        resolveLocalSymbols(expression, resolveSymbol, new Set())
    );
    const corners = cornerAssignments([...exits.entries()]);
    const safe = isMultilinear(resolved, corners) ||
        [...exits.keys()].every(id => directionIn(resolved, id, corners) != null);
    const values = corners.map(corner =>
        simplifyCostExpression(substituteExits(resolved, corner))
    );
    const orders = values.map(classify);
    const unknown = orders.find(order => order?.known !== true);

    if (unknown != null) {
        return unknown;
    }

    if (!safe) {
        return unresolved();
    }

    const keys = new Set(orders.map(orderKey));

    if (keys.size === 1 && cornersBoundedBelow(orders, values)) {
        return orders[0];
    }

    // Una cota superior: el máximo está en alguna esquina.
    return withOrderMetadata(sumOrders(orders), { boundKind: "upper" });
}

/**
 * Todas las esquinas tienen el mismo orden, pero el mínimo del costo sólo
 * queda acotado por abajo si cada esquina lo está: un orden ajustado con
 * signo no negativo. Para el orden constante eso no basta (el clasificador
 * da Θ(1) también al 0), así que cada esquina debe ser una constante
 * positiva: entre TECHO y Piso de n/2 la diferencia puede ser 0.
 */
function cornersBoundedBelow(orders, values) {
    if (
        !orders.every(order =>
            (order.boundKind ?? "tight") === "tight" &&
            ["positive", "non-negative"].includes(order.eventualSign ?? "non-negative")
        )
    ) {
        return false;
    }

    return !orders[0].terms.every(isConstantGrowthTerm) ||
        values.every(isPositiveConstant);
}

function isPositiveConstant(node) {
    switch (node.kind) {
        case CostExpressionKind.CONSTANT:
            return node.value > 0;
        case CostExpressionKind.SYMBOL:
            // Constantes de costo (c): positivas por definición.
            return isCostUnit(node);
        case CostExpressionKind.GROUP:
            return isPositiveConstant(node.expression);
        case CostExpressionKind.SUM:
            return node.terms.every(isPositiveConstant);
        case CostExpressionKind.PRODUCT:
            return node.factors.every(isPositiveConstant);
        default:
            return false;
    }
}

/**
 * Redondear cambia un valor en menos de una unidad: Piso(x) ∈ [x - 1, x] y
 * Redondear(x) ∈ [x - 1/2, x + 1/2]. Con esas cajas, las cancelaciones entre
 * un valor y su redondeo (n - Piso(n/2) = TECHO(n/2)) se deciden en las
 * esquinas como los valores de salida. Llamadas iguales comparten la caja.
 */
const ROUNDING_BOXES = Object.freeze({
    [S.FLOOR]: [-1, 0],
    [S.ROUND]: [-0.5, 0.5]
});

export function eliminateRoundingBoxes(expression, options) {
    const boxes = new Map();
    const boxed = transform(expression, node => {
        if (
            node.kind !== CostExpressionKind.CALL ||
            !Object.hasOwn(ROUNDING_BOXES, node.name) ||
            node.args?.length !== 1 ||
            containsExit(node)
        ) {
            return null;
        }

        const key = canonicalCostExpressionKey(node);

        if (!boxes.has(key)) {
            boxes.set(key, `__redondeo${boxes.size}`);
        }

        const [low, high] = ROUNDING_BOXES[node.name];
        const argument = node.args[0];

        return Cost.call(EXIT_VALUE_CALL, [
            Cost.symbol(boxes.get(key)),
            shiftBy(argument, low),
            shiftBy(argument, high)
        ]);
    });

    return boxes.size === 0
        ? null
        : eliminateExitValues(boxed, options);
}

function shiftBy(expression, amount) {
    return amount === 0
        ? expression
        : Cost.sum([expression, Cost.constant(amount)]);
}

function unresolved() {
    return createUnknownOrder(
        "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
        "El costo depende del valor de una variable al salir de un ciclo y no se pudo acotar."
    );
}

function collectExitValues(expression, exits) {
    visit(expression, node => {
        if (isExitValue(node)) {
            const id = node.args[0].name;

            if (!exits.has(id)) {
                exits.set(id, {
                    low: node.args[1],
                    high: node.args[2]
                });
            }
        }
    });
}

function isExitValue(node) {
    return node?.kind === CostExpressionKind.CALL &&
        node.name === EXIT_VALUE_CALL &&
        node.args?.length === 3 &&
        node.args[0]?.kind === CostExpressionKind.SYMBOL;
}

function containsExit(node) {
    let found = false;

    visit(node, current => {
        if (isExitValue(current)) {
            found = true;
        }
    });

    return found;
}

function cornerAssignments(entries) {
    let corners = [new Map()];

    for (const [id, bounds] of entries) {
        corners = corners.flatMap(corner => [
            new Map([...corner, [id, bounds.low]]),
            new Map([...corner, [id, bounds.high]])
        ]);
    }

    return corners;
}

function substituteExits(expression, corner) {
    return transform(expression, node =>
        isExitValue(node) ? corner.get(node.args[0].name) : null
    );
}

function resolveLocalSymbols(expression, resolveSymbol, resolving) {
    if (typeof resolveSymbol !== "function") {
        return expression;
    }

    return transform(expression, node => {
        if (
            node.kind !== CostExpressionKind.SYMBOL ||
            resolving.has(node.name)
        ) {
            return null;
        }

        const replacement = resolveSymbol(node.name);

        if (replacement == null) {
            return null;
        }

        return resolveLocalSymbols(
            replacement,
            resolveSymbol,
            new Set([...resolving, node.name])
        );
    });
}

/** Sentido en que cambia el costo con el valor de salida `id`. */
function directionIn(expression, id, corners) {
    return directionOf(expression, {
        directionAt: node => !containsExit(node)
            ? 0
            : !isExitValue(node)
                ? undefined
                : node.args[0].name === id ? 1 : 0,
        isNonNegative: node => isNonNegative(node, corners)
    });
}

/** No es negativa en toda la caja: un costo, un `max(0, …)` o lo es en cada esquina. */
function isNonNegative(node, corners) {
    switch (node.kind) {
        case CostExpressionKind.GROUP:
            return isNonNegative(node.expression, corners);
        case CostExpressionKind.SUM:
            return node.terms.every(term => isNonNegative(term, corners)) ||
                isLinear(node) && nonNegativeInCorners(node, corners);
        case CostExpressionKind.PRODUCT:
            return node.factors.every(factor => isNonNegative(factor, corners));
        case CostExpressionKind.POWER:
            return isNonNegative(node.base, corners);
        case CostExpressionKind.MAXIMUM:
            return node.expressions.some(item => isNonNegative(item, corners));
        case CostExpressionKind.CONSTANT:
            return node.value >= 0;
        case CostExpressionKind.SYMBOL:
            return true;
        default:
            return isLinear(node) && nonNegativeInCorners(node, corners);
    }
}

function nonNegativeInCorners(node, corners) {
    return corners.every(corner =>
        nonNegativeAtScale(simplifyCostExpression(substituteExits(node, corner)))
    );
}

/**
 * El costo es multilineal en los valores de salida.
 */
function isMultilinear(node, corners) {
    if (!containsExit(node)) {
        return true;
    }

    switch (node.kind) {
        case CostExpressionKind.CALL:
            return isExitValue(node);
        case CostExpressionKind.GROUP:
            return isMultilinear(node.expression, corners);
        case CostExpressionKind.EQUATION:
            return isMultilinear(node.right, corners);
        case CostExpressionKind.SUM:
            return node.terms.every(term => isMultilinear(term, corners));
        case CostExpressionKind.DIFFERENCE:
            return isMultilinear(node.left, corners) &&
                isMultilinear(node.right, corners);
        case CostExpressionKind.PRODUCT: {
            const dependent = node.factors.filter(containsExit);

            return dependent.length === 1 &&
                isMultilinear(dependent[0], corners);
        }
        case CostExpressionKind.QUOTIENT:
            return !containsExit(node.denominator) &&
                isMultilinear(node.numerator, corners);
        case CostExpressionKind.MAXIMUM: {
            // max(0, L) con L lineal y no negativo en las esquinas es L.
            const parts = node.expressions.map(simplifyCostExpression);
            const zero = parts.findIndex(part =>
                part.kind === CostExpressionKind.CONSTANT &&
                part.value <= 0
            );

            if (parts.length !== 2 || zero < 0) {
                return false;
            }

            const linear = parts[1 - zero];

            return isLinear(linear) &&
                corners.every(corner =>
                    nonNegativeAtScale(
                        simplifyCostExpression(substituteExits(linear, corner))
                    )
                );
        }
        default:
            return false;
    }
}

function isLinear(node) {
    if (!containsExit(node)) {
        return true;
    }

    switch (node.kind) {
        case CostExpressionKind.CALL:
            return isExitValue(node);
        case CostExpressionKind.GROUP:
            return isLinear(node.expression);
        case CostExpressionKind.SUM:
            return node.terms.every(isLinear);
        case CostExpressionKind.DIFFERENCE:
            return isLinear(node.left) && isLinear(node.right);
        case CostExpressionKind.PRODUCT: {
            const dependent = node.factors.filter(containsExit);

            return dependent.length === 1 &&
                node.factors
                    .filter(factor => factor !== dependent[0])
                    .every(factor =>
                        simplifyCostExpression(factor).kind ===
                        CostExpressionKind.CONSTANT
                    ) &&
                isLinear(dependent[0]);
        }
        default:
            return false;
    }
}

/**
 * Signo a escala de una expresión lineal en medidas: constantes no
 * negativas, sumas de medidas con coeficientes positivos y longitudes de
 * segmento `x - y` (que crecen con la entrada). `max(a, b) - 1` no es negativa
 * si no lo es con alguna de sus alternativas; `min(a, b) - 1`, si no lo es con
 * ninguna.
 */
function nonNegativeAtScale(expression) {
    const extremum = findExtremum(expression);

    if (extremum != null) {
        const { node, positive } = extremum;
        const holds = alternative => nonNegativeAtScale(
            transform(expression, item => item === node ? alternative : null)
        );

        return (node.kind === CostExpressionKind.MAXIMUM) === positive
            ? node.expressions.some(holds)
            : node.expressions.every(holds);
    }

    const form = linearForm(expression);

    if (form == null) {
        return false;
    }

    const entries = Object.entries(form.coefficients)
        .filter(([, value]) => value !== 0);

    if (entries.length === 0) {
        return form.constant >= 0;
    }

    if (entries.every(([, value]) => value > 0)) {
        return true;
    }

    return entries.length === 2 &&
        entries[0][1] === -entries[1][1];
}

/**
 * Primer máximo o mínimo de una expresión lineal, con el signo del
 * coeficiente que lo multiplica.
 */
function findExtremum(node, positive = true) {
    const first = nodes => {
        for (const [item, sign] of nodes) {
            const found = findExtremum(item, sign);

            if (found != null) {
                return found;
            }
        }

        return null;
    };

    switch (node.kind) {
        case CostExpressionKind.MAXIMUM:
        case CostExpressionKind.MINIMUM:
            return { node, positive };
        case CostExpressionKind.GROUP:
            return findExtremum(node.expression, positive);
        case CostExpressionKind.SUM:
            return first(node.terms.map(term => [term, positive]));
        case CostExpressionKind.DIFFERENCE:
            return first([[node.left, positive], [node.right, !positive]]);
        case CostExpressionKind.PRODUCT: {
            const negative = node.factors.filter(factor =>
                factor.kind === CostExpressionKind.CONSTANT && factor.value < 0
            ).length;

            return first(node.factors.map(factor => [
                factor,
                negative % 2 === 0 ? positive : !positive
            ]));
        }
        default:
            return null;
    }
}

function linearForm(node) {
    switch (node.kind) {
        case CostExpressionKind.CONSTANT:
            return { coefficients: {}, constant: node.value };
        case CostExpressionKind.SYMBOL:
        case CostExpressionKind.CALL:
            return {
                coefficients: { [canonicalCostExpressionKey(node)]: 1 },
                constant: 0
            };
        case CostExpressionKind.GROUP:
            return linearForm(node.expression);
        case CostExpressionKind.SUM: {
            const forms = node.terms.map(linearForm);

            return forms.includes(null) ? null : forms.reduce(addForms);
        }
        case CostExpressionKind.DIFFERENCE: {
            const left = linearForm(node.left);
            const right = linearForm(node.right);

            return left == null || right == null
                ? null
                : addForms(left, scaleForm(right, -1));
        }
        case CostExpressionKind.PRODUCT: {
            const forms = node.factors.map(linearForm);

            if (forms.includes(null)) {
                return null;
            }

            const variable = forms.filter(form =>
                Object.keys(form.coefficients).length > 0
            );

            if (variable.length > 1) {
                return null;
            }

            const factor = forms
                .filter(form => !variable.includes(form))
                .reduce((total, form) => total * form.constant, 1);

            return variable.length === 0
                ? { coefficients: {}, constant: factor }
                : scaleForm(variable[0], factor);
        }
        default:
            return null;
    }
}

function addForms(left, right) {
    const coefficients = { ...left.coefficients };

    for (const [name, value] of Object.entries(right.coefficients)) {
        coefficients[name] = (coefficients[name] ?? 0) + value;
    }

    return { coefficients, constant: left.constant + right.constant };
}

function scaleForm(form, factor) {
    return {
        coefficients: Object.fromEntries(
            Object.entries(form.coefficients).map(([name, value]) => [
                name,
                value * factor
            ])
        ),
        constant: form.constant * factor
    };
}

function visit(node, visitor) {
    if (node == null || typeof node !== "object") {
        return;
    }

    if (Array.isArray(node)) {
        node.forEach(item => visit(item, visitor));
        return;
    }

    if (typeof node.kind === "string") {
        visitor(node);
    }

    for (const value of Object.values(node)) {
        if (value != null && typeof value === "object") {
            visit(value, visitor);
        }
    }
}

/**
 * Reemplaza nodos de abajo hacia arriba; `replace` devuelve el reemplazo o
 * `null` para conservar el nodo (con sus hijos ya transformados).
 */
function transform(node, replace) {
    if (node == null || typeof node !== "object" || typeof node.kind !== "string") {
        return node;
    }

    const direct = replace(node);

    if (direct != null) {
        return direct;
    }

    switch (node.kind) {
        case CostExpressionKind.SUM:
            return Cost.sum(node.terms.map(term => transform(term, replace)));
        case CostExpressionKind.PRODUCT:
            return Cost.product(node.factors.map(factor => transform(factor, replace)));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(transform(node.left, replace), transform(node.right, replace));
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(transform(node.numerator, replace), transform(node.denominator, replace));
        case CostExpressionKind.GROUP:
            return Cost.group(transform(node.expression, replace));
        case CostExpressionKind.MAXIMUM:
            return Cost.maximum(node.expressions.map(item => transform(item, replace)));
        case CostExpressionKind.MINIMUM:
            return Cost.minimum(node.expressions.map(item => transform(item, replace)));
        case CostExpressionKind.CALL:
            return Cost.call(node.name, node.args.map(item => transform(item, replace)));
        case CostExpressionKind.LOGARITHM:
            return Cost.logarithm(
                transform(node.argument, replace),
                node.base == null ? null : transform(node.base, replace)
            );
        case CostExpressionKind.POWER:
            return Cost.power(transform(node.base, replace), transform(node.exponent, replace));
        case CostExpressionKind.EQUATION:
            return Cost.equation(node.left, transform(node.right, replace));
        default:
            return node;
    }
}
