import { costExpressionKey, CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { isFloorOrCeiling } from "../algebra/InternalCall.js";
import { nameTable } from "../algebra/NameTable.js";
import {
    asymptoticOrderVariables,
    createKnownOrder,
    isTight,
    multiplyOrders,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import {
    createGrowthTerm,
    isIteratedLogarithmFactor,
    isMinimumFactor,
    iteratedLogarithmFactor,
    multiplyGrowthTerms,
    uniformlyGrowing
} from "./GrowthTerm.js";

/** Suma de un término de crecimiento a lo largo de un índice. */

export const EPSILON = 1e-10;

export function withoutRounding(node) {
    return node.kind === CostExpressionKind.CALL &&
        isFloorOrCeiling(node.name) &&
        node.args.length === 1
        ? withoutRounding(node.args[0])
        : node;
}

/** Una magnitud creciente sin redondeos, constantes sumadas ni `max(0, …)`. */
function withoutShift(node) {
    const inner = withoutRounding(node);
    const isConstant = item => item.kind === CostExpressionKind.CONSTANT;
    const parts = {
        [CostExpressionKind.DIFFERENCE]: () => isConstant(inner.right) ? [inner.left] : [],
        [CostExpressionKind.SUM]: () => inner.terms.filter(term => !isConstant(term)),
        [CostExpressionKind.MAXIMUM]: () => inner.expressions.filter(item => !isConstant(item))
    }[inner.kind]?.() ?? [];

    return parts.length === 1 ? withoutShift(parts[0]) : inner;
}

// Para U = log_b(X), sólo una potencia simple de una medida como X.
// El piso y el techo desplazan el extremo en menos de una unidad.
/**
 * Límite logarítmico de un índice, si lo tiene. Un desplazamiento constante sólo
 * cambia el último término en un factor: `max(0, ⌈log n⌉) - 1` vale como `log n`.
 */
export function logarithmicBound(upper, classify, context) {
    const log = withoutShift(upper);
    if (log.kind !== "logarithm" || log.base?.kind !== "constant" || log.base.value <= 1) return null;
    const argument = classify(log.argument, context);
    const power = isTight(argument) && powerBound(argument);
    return power ? { name: power.name, exponent: 1, log } : null;
}

// Un peso polinómico de grado fijo no impide la convergencia de r^i.
// No incluir coeficientes externos que pudieran crecer con la entrada.
export function convergentGeometric({ term, index }) {
    const factors = term.kind === "product" ? term.factors : [term];
    let geometric = false;
    for (const item of factors) {
        if (item.kind === "constant" && item.value > 0 || isIndexSymbol(item, index)) continue;
        if (item.kind !== "power") return false;
        if (isIndexSymbol(item.base, index) && item.exponent.kind === "constant" &&
            item.exponent.value >= 0) continue;
        if (item.base.kind !== "constant" || item.base.value <= 0 || item.base.value >= 1 ||
            !isIndexSymbol(item.exponent, index)) return false;
        geometric = true;
    }
    return geometric;
}

// Para un horizonte U con varias dimensiones se clasifica primero en
// función del último índice y se sustituye el ORDEN de U una sola vez.
// Sólo para familias estables por factores constantes (no exponenciales).
export function multivariateSum({ index, lower, upper, termOrder, minimum }) {
    if (!isTight(upper) || !upper.terms.every(uniformlyGrowing) ||
        !isTight(termOrder) || termOrder.conditions.length || lower < 1 ||
        asymptoticOrderVariables(upper).includes(index)) return null;
    let order;
    if (minimum) {
        // En la mitad final, i y U difieren por un factor acotado. Cada
        // monomio creciente, y el mínimo de ellos, conserva su orden.
        const regular = term => (term.polynomial[index] ?? 0) >= 0 &&
            (term.logarithmic[index] ?? 0) >= 0 &&
            term.specialFactors.every(factor => isMinimumFactor(factor) &&
                factor.count > 0 && factor.alternatives.every(regular));
        if (!termOrder.terms.every(regular)) return null;
        order = multiplyOrders([upper, composeAsymptoticOrder(termOrder, new Map([[index, upper]]))]);
    } else {
        const terms = termOrder.terms.map(term => classifySummationTerm({
            term, index, lower, boundName: index
        }));
        if (terms.some(term => !term)) return null;
        order = composeAsymptoticOrder(createKnownOrder(terms), new Map([[index, upper]]));
    }
    return isTight(order) ? withOrderMetadata(order, { conditions: upper.conditions }) : null;
}

export function classifySummationTerm({
    term,
    index,
    lower,
    boundName,
    boundExponent = 1,
    upper,
    logBound,
    classifyExpression,
    context
}) {
    const iterated = term.specialFactors.filter(isIteratedLogarithmFactor);

    if (iterated.length > 0) {
        return !logBound && iterated.length === term.specialFactors.length
            ? classifyIteratedSummationTerm({
                term,
                iterated,
                index,
                lower,
                boundName,
                boundExponent,
                classifyExpression,
                context
            })
            : null;
    }

    const geometric = classifyGeometricTerm({
        term,
        index,
        lower,
        upper,
        logBound,
        classifyExpression,
        context
    });

    if (geometric !== undefined) {
        return geometric;
    }

    if (term.specialFactors.length > 0) {
        return null;
    }

    const polynomialExponent =
        term.polynomial[index] ?? 0;
    const logarithmicExponent =
        term.logarithmic[index] ?? 0;

    if (
        !Number.isFinite(polynomialExponent) ||
        !Number.isFinite(logarithmicExponent) ||
        (logarithmicExponent < 0 && lower < 2) ||
        (
            (polynomialExponent < 0 ||
                logarithmicExponent > 0) &&
            lower < 1
        )
    ) {
        return null;
    }

    const polynomial = withoutPower(
        term.polynomial,
        index
    );
    const logarithmic = withoutPower(
        term.logarithmic,
        index
    );

    if (logBound) {
        const specialFactors = [];
        if (polynomialExponent > -1) {
            addPower(logarithmic, boundName, polynomialExponent + 1);
            if (logarithmicExponent !== 0) {
                specialFactors.push(iteratedLogarithmFactor(boundName, 2, logarithmicExponent));
            }
        } else if (polynomialExponent === -1 && logarithmicExponent >= -1) {
            specialFactors.push(logarithmicExponent === -1
                ? iteratedLogarithmFactor(boundName, 3)
                : iteratedLogarithmFactor(boundName, 2, logarithmicExponent + 1));
        }
        return createGrowthTerm({ polynomial, logarithmic, specialFactors });
    }

    // Con límite n^α: Σ i^a log^b i = Θ(n^{α(a+1)} log^b n).
    if (polynomialExponent > -1) {
        addPower(
            polynomial,
            boundName,
            (polynomialExponent + 1) * boundExponent
        );
        addPower(
            logarithmic,
            boundName,
            logarithmicExponent
        );

        return createGrowthTerm({
            polynomial,
            logarithmic
        });
    }

    // En el umbral armónico, u = log i reduce la integral a ∫u^b du.
    // b < -1 converge y no aporta ningún factor de crecimiento.
    if (polynomialExponent === -1 && logarithmicExponent === -1) {
        return createGrowthTerm({
            polynomial, logarithmic,
            specialFactors: [iteratedLogarithmFactor(boundName, 2)]
        });
    }
    if (polynomialExponent === -1 && logarithmicExponent > -1) {
        addPower(
            logarithmic,
            boundName,
            logarithmicExponent + 1
        );

        return createGrowthTerm({
            polynomial,
            logarithmic
        });
    }

    return createGrowthTerm({
        polynomial,
        logarithmic
    });
}

/**
 * Σ i^a log^b i (log log i)^c = Θ(n^{a+1} log^b n (log log n)^c) con a > -1
 * y c ≥ 0: el factor iterado crece más despacio que cualquier potencia y la
 * mitad superior del rango ya aporta el orden completo. Los logaritmos
 * iterados de otras variables salen de la suma como constantes. Con a ≤ -1
 * (Σ log log i / i) no se afirma nada.
 */
function classifyIteratedSummationTerm({
    term,
    iterated,
    index,
    lower,
    boundName,
    boundExponent,
    classifyExpression,
    context
}) {
    const onIndex = iterated.filter(factor => factor.variable === index);
    const outside = iterated.filter(factor => factor.variable !== index);

    if (
        onIndex.length > 0 &&
        (
            onIndex.some(factor =>
                factor.count < 0 ||
                !(lower > iteratedLogarithmThreshold(factor.iterations))
            ) ||
            !((term.polynomial[index] ?? 0) > -1 + EPSILON) ||
            (term.logarithmic[index] ?? 0) < 0
        )
    ) {
        return null;
    }

    const plain = classifySummationTerm({
        term: createGrowthTerm({
            polynomial: term.polynomial,
            logarithmic: term.logarithmic
        }),
        index,
        lower,
        boundName,
        boundExponent,
        classifyExpression,
        context
    });

    if (plain == null) {
        return null;
    }

    return createGrowthTerm({
        polynomial: plain.polynomial,
        logarithmic: plain.logarithmic,
        specialFactors: [
            ...plain.specialFactors,
            ...outside,
            ...onIndex.map(factor =>
                iteratedLogarithmFactor(
                    boundName,
                    factor.iterations,
                    factor.count
                )
            )
        ]
    });
}

/**
 * log^(depth) i está definido si i supera este umbral: log log i pide
 * i > 1, log log log i pide i > 2, y así sucesivamente.
 */
function iteratedLogarithmThreshold(depth) {
    let threshold = 1;

    for (let level = 2; level < depth; level++) {
        threshold = 2 ** threshold;
    }

    return threshold;
}

function classifyGeometricTerm({ term, index, lower, upper, logBound, classifyExpression, context }) {
    if (term.specialFactors.length === 0) return undefined;
    const [factor] = term.specialFactors;
    if (!upper || term.specialFactors.length !== 1 || factor.type !== "exponential" ||
        factor.count !== 1 || factor.exponentKey !== costExpressionKey(Cost.symbol(index)) ||
        !Number.isFinite(factor.base) || factor.base <= 1 || lower < 0) return null;

    // El último índice difiere de U en menos de un paso constante. Para
    // b > 1, Σ i^p log^q(i) b^i tiene el orden del último término, no
    // del término en un representante de Θ(U): b^(2n) no es Θ(b^n).
    const p = term.polynomial[index] ?? 0;
    const q = term.logarithmic[index] ?? 0;
    if (logBound) {
        if (p !== 0 || q !== 0) return null;
        const exponent = Math.log(factor.base) / Math.log(logBound.base.value);
        const tail = classifyExpression(Cost.power(logBound.argument, Cost.constant(exponent)), context);
        return isTight(tail) && tail.terms.length === 1
            ? multiplyGrowthTerms(createGrowthTerm({
                polynomial: term.polynomial, logarithmic: term.logarithmic
            }), tail.terms[0]) : null;
    }
    const order = classifyExpression(upper, context);
    const bound = isTight(order) && powerBound(order);
    if (!bound) return null;
    if ((p < 0 && lower < 1) || (q !== 0 && lower < 1) || (q < 0 && lower < 2)) return null;
    const polynomial = withoutPower(term.polynomial, index);
    const logarithmic = withoutPower(term.logarithmic, index);
    addPower(polynomial, bound.name, p * bound.exponent);
    addPower(logarithmic, bound.name, q);
    const tail = classifyExpression(Cost.power(Cost.constant(factor.base), upper), context);
    return !isTight(tail) || tail.terms.length !== 1 ? null
        : multiplyGrowthTerms(createGrowthTerm({ polynomial, logarithmic }), tail.terms[0]);
}

/**
 * El término no tiene logaritmos de 0 ni divisiones por 0 en el índice dado.
 */
export function finiteAt(term, index, value) {
    const substituted = simplifyCostExpression(
        substituteCostExpression(
            term,
            new Map([[index, Cost.constant(value)]])
        )
    );
    let finite = true;
    const visit = node => {
        if (!finite || node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }

        if (node.kind === CostExpressionKind.LOGARITHM) {
            const argument = simplifyCostExpression(node.argument);

            if (
                argument.kind !== CostExpressionKind.CONSTANT ||
                argument.value <= 0
            ) {
                finite = argument.kind !== CostExpressionKind.CONSTANT
                    ? finite
                    : false;
            }
        }

        if (node.kind === CostExpressionKind.QUOTIENT) {
            const denominator = simplifyCostExpression(node.denominator);

            if (
                denominator.kind === CostExpressionKind.CONSTANT &&
                denominator.value === 0
            ) {
                finite = false;
            }
        }

        if (node.kind === CostExpressionKind.SYMBOL && node.name === index) {
            finite = false;
        }

        Object.values(node).forEach(visit);
    };

    visit(substituted);

    return finite;
}

/**
 * Límite superior de la forma `n^α` (con α > 0): devuelve la medida y α.
 */
export function powerBound(order) {
    if (
        order.terms.length !== 1 ||
        order.terms[0].specialFactors.length > 0 ||
        Object.keys(order.terms[0].logarithmic).length > 0
    ) {
        return null;
    }

    const powers = Object.entries(order.terms[0].polynomial);

    return powers.length === 1 && powers[0][1] > EPSILON
        ? { name: powers[0][0], exponent: powers[0][1] }
        : null;
}

export function mentionsBoundIndex(expression, indices) {
    return indices instanceof Set &&
        [...indices].some(index => containsSymbol(expression, index));
}

export function withoutPower(powers, name) {
    const rest = nameTable(powers);

    delete rest[name];

    return rest;
}

export function addPower(powers, name, exponent) {
    const next = (powers[name] ?? 0) + exponent;

    if (Math.abs(next) <= EPSILON) {
        delete powers[name];
        return;
    }

    powers[name] = next;
}

export function containsSymbol(expression, name) {
    if (isIndexSymbol(expression, name)) {
        return true;
    }

    if (expression == null || typeof expression !== "object") {
        return false;
    }

    return Object.entries(expression)
        .some(([key, value]) => {
            if (key === "kind" || key === "index") {
                return false;
            }

            return Array.isArray(value)
                ? value.some(item =>
                    containsSymbol(item, name)
                )
                : containsSymbol(value, name);
        });
}

export function isIndexSymbol(expression, index) {
    return expression?.kind ===
        CostExpressionKind.SYMBOL &&
        expression.name === index;
}
