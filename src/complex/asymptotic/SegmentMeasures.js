import { constantAffine, scaleAffine, symbolAffine } from "../algebra/AffineForm.js";
import { affineOfCost } from "../algebra/CostAffineForm.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { costParts } from "../algebra/CostExpressionParts.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { isFloorOrCeiling } from "../algebra/InternalCall.js";
import { sumOrders, variableOrder } from "./AsymptoticOrder.js";

/**
 * Medida de segmento: `x - y + c` cuenta los enteros de un intervalo
 * delimitado por dos parámetros (`para j = p hasta r - 1`). Su orden es el de
 * la longitud del segmento, `x - y`, que se trata como una medida propia. Sin
 * esto, `x - y` sólo se acota por arriba con `x + y`.
 *
 * Si los segmentos de una expresión ordenan sus extremos en una cadena
 * (`p < q < r`), cada uno se expresa con los huecos consecutivos:
 * `r - p = (r - q) + (q - p)`. La identidad es exacta y da a todas las
 * expresiones de una función la misma forma canónica.
 *
 * Sólo se reconocen diferencias de dos símbolos con el mismo coeficiente; los
 * símbolos internos siguen marcándose como no resueltos al clasificar.
 */
export function segmentOrder(expressions, constantSymbols, basis, allowed) {
    if (expressions.length !== 2) {
        return null;
    }

    const simplified = expressions.map(simplifyCostExpression);
    const floorIndex = simplified.findIndex(expression =>
        expression.kind === CostExpressionKind.CONSTANT &&
        expression.value <= 0
    );

    if (floorIndex < 0) {
        return null;
    }

    const pair = segmentPair(simplified[1 - floorIndex], constantSymbols, allowed);

    return pair == null ? null : pairOrder(pair, basis);
}

/**
 * Qué símbolos forman una resta, y con qué signo. Las constantes simbólicas (c)
 * son positivas y redondear cambia el valor en menos de 1: no alteran ninguna de
 * las dos cosas.
 */
function linearForm(expression, constantSymbols) {
    return affineOfCost(expression, (part, read) => {
        switch (part.kind) {
            case CostExpressionKind.SYMBOL:
                return constantSymbols.has(part.name) ? constantAffine(1) : symbolAffine(part.name);
            case CostExpressionKind.CALL:
                return isFloorOrCeiling(part.name) && part.args.length === 1 ? read(part.args[0]) : null;
            case CostExpressionKind.QUOTIENT: {
                const numerator = read(part.numerator);
                const denominator = simplifyCostExpression(part.denominator);

                return numerator != null &&
                    denominator.kind === CostExpressionKind.CONSTANT &&
                    denominator.value > 0
                    ? scaleAffine(numerator, 1 / denominator.value)
                    : null;
            }
            default:
                return null;
        }
    });
}

/**
 * Los extremos de un segmento deben ser medidas de entrada: un índice de
 * sumatoria o una variable local no lo son.
 */
export function segmentPair(expression, constantSymbols, allowed = null) {
    const form = linearForm(expression, constantSymbols);

    if (form == null) {
        return null;
    }

    const entries = Object.entries(form.coefficients)
        .filter(([, value]) => value !== 0);

    if (entries.length !== 2) {
        return null;
    }

    const [[firstName, first], [secondName, second]] = entries;

    if (
        first !== -second ||
        (
            typeof allowed === "function" &&
            !(allowed(firstName) && allowed(secondName))
        )
    ) {
        return null;
    }

    return first > 0
        ? { high: firstName, low: secondName }
        : { high: secondName, low: firstName };
}

/**
 * Símbolos que pueden ser extremos de un segmento: las medidas permitidas del
 * contexto, sin los índices de sumatoria ligados.
 */
export function segmentSymbols(context) {
    const allowed = context?.allowedSymbols;
    const measure = context?.measureSymbols;
    const bound = context?.boundIndices;

    return name =>
        (!(allowed instanceof Set) || allowed.has(name)) &&
        !(measure instanceof Set && measure.has(name)) &&
        !(bound instanceof Set && bound.has(name));
}

export function pairOrder(pair, basis) {
    const high = basis?.indexOf(pair.high) ?? -1;
    const low = basis?.indexOf(pair.low) ?? -1;

    if (high < 0 || low < 0 || low >= high) {
        return variableOrder(`${pair.high} - ${pair.low}`);
    }

    const gaps = [];

    for (let index = low; index < high; index++) {
        gaps.push(variableOrder(`${basis[index + 1]} - ${basis[index]}`));
    }

    return gaps.length === 1 ? gaps[0] : sumOrders(gaps);
}

/** Extremos de todos los segmentos que aparecen en una expresión. */
export function segmentsOf(expression, constantSymbols, allowed) {
    const pairs = [];
    const visit = node => {
        if (
            node.kind === CostExpressionKind.SUM ||
            node.kind === CostExpressionKind.DIFFERENCE
        ) {
            const pair = segmentPair(node, constantSymbols, allowed);

            if (pair != null) {
                pairs.push(pair);
            }
        }

        costParts(node).forEach(visit);
    };

    visit(expression);

    return pairs;
}

/**
 * Cadena de extremos de los segmentos de una expresión, de menor a mayor, o
 * `null` si no forman una cadena única.
 */
export function segmentBasis(expression, constantSymbols, allowed) {
    const pairs = segmentsOf(expression, constantSymbols, allowed);

    if (pairs.length === 0) {
        return null;
    }

    const names = [...new Set(pairs.flatMap(pair => [pair.high, pair.low]))];
    const below = new Map(names.map(name => [name, new Set()]));

    for (const pair of pairs) {
        below.get(pair.high).add(pair.low);
    }

    // Cierre transitivo y orden total.
    let changed = true;

    while (changed) {
        changed = false;

        for (const name of names) {
            for (const lower of [...below.get(name)]) {
                for (const deeper of below.get(lower)) {
                    if (!below.get(name).has(deeper)) {
                        below.get(name).add(deeper);
                        changed = true;
                    }
                }
            }
        }
    }

    if (names.some(name => below.get(name).has(name))) {
        return null;
    }

    const sorted = [...names].sort(
        (left, right) => below.get(left).size - below.get(right).size
    );

    return sorted.every((name, index) => below.get(name).size === index)
        ? sorted
        : null;
}
