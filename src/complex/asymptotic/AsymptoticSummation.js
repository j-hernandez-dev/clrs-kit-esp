import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { costExpressionKey, CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { mapCostParts } from "../algebra/CostExpressionParts.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { freshIndex } from "../algebra/CostExpressionSymbols.js";
import { isCostUnit } from "../algebra/CostUnit.js";
import {
    asymptoticOrderVariables,
    createKnownOrder,
    isTight,
    sumOrders,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import { deriveContext } from "./ClassificationMemory.js";
import { createGrowthTerm, isMinimumFactor } from "./GrowthTerm.js";
import { indexRange } from "./IndexRange.js";
import { ratioSeries } from "./RatioSeries.js";
import { freeSymbols, summationGrowth } from "./SummationClosedForm.js";
import {
    addPower,
    classifySummationTerm,
    containsSymbol,
    convergentGeometric,
    EPSILON,
    finiteAt,
    isIndexSymbol,
    logarithmicBound,
    mentionsBoundIndex,
    multivariateSum,
    powerBound,
    withoutPower,
    withoutRounding
} from "./SummationTerms.js";

/**
 * Clasifica sumatorias de paso unitario cuyo intervalo crece linealmente con
 * una medida conocida. Opera sobre los monomios ya clasificados para poder
 * cerrar de manera uniforme familias polinómicas, armónicas y logarítmicas.
 * Las formas con factores especiales se conservan salvo la progresión
 * geométrica explícita b^i, cuya razón debe ser una constante positiva.
 */
export function classifyAsymptoticSummation(
    expression,
    options
) {
    const reduced = ratioSeries(expression);
    if (reduced) return options.classifyExpression(reduced, options.context ?? {});
    const direct = classifyUnitSummation(expression, options);

    if (isTight(direct)) {
        return direct;
    }

    // Un término polinómico en índices ligados (rangos triangulares,
    // límites que dependen del índice externo) tiene forma cerrada exacta.
    // Si menciona índices de una sumatoria externa, la externa la resuelve
    // con la región completa: aquí esos índices no son medidas.
    const allowed = options.context?.allowedSymbols;
    const closed =
        mentionsBoundIndex(expression, options.context?.boundIndices) ||
        !(allowed instanceof Set) ||
        ![...freeSymbols(expression)].every(name => allowed.has(name))
            ? null
            : summationGrowth(expression, undefined, new Set(options.context?.lowestValues?.keys()));

    if (closed != null) {
        const order = options.classifyExpression(
            closed,
            options.context ?? {}
        );

        if (isTight(order)) {
            return order;
        }
    }

    const reflected = reflectedSummation(expression, options);

    if (isTight(reflected)) {
        return reflected;
    }

    // Sin un orden ajustado, la mejor cota superior disponible: el recorte
    // de un término que se anula es más estrecho que la suma de magnitudes.
    const clipped = clippedSummation(expression, options);

    if (clipped?.known === true) {
        return clipped;
    }

    for (const candidate of [direct, reflected]) {
        if (candidate?.known === true) {
            return candidate;
        }
    }

    return upperBoundSummation(expression, options) ?? direct;
}

/**
 * Recorte de `max(0, X)`: si `X` es `n^p/i^q` (positivo, decrece) menos
 * `i^r` (crece), el término sólo aporta mientras `i` no pasa de un orden
 * `n^α`, con `α = p/(q + r)`. La criba de Eratóstenes tiene esta forma: el
 * ciclo interno hace `(n - i²)/i` vueltas, que sólo son positivas hasta √n.
 * El término debe ser afín en ese `max`: `T = T₀ + B·max(0, X)`. Resultado:
 * `Σ T₀` en todo el rango más `Σ_{i ≤ n^α} B·n^p/i^q`, como cota superior.
 */
function clippedSummation(expression, options) {
    const { classifyExpression, context = {} } = options;
    const lower = simplifyCostExpression(expression.lower);
    const term = simplifyCostExpression(expression.term);
    const atoms = new Map();

    if (
        expression.step !== 1 ||
        lower.kind !== CostExpressionKind.CONSTANT ||
        lower.value < 1
    ) {
        return null;
    }

    collectIndexMaxima(term, expression.index, atoms);

    if (atoms.size !== 1) {
        return null;
    }

    const [[atomKey, atom]] = [...atoms];
    const at = value => simplifyCostExpression(
        replaceByKey(term, atomKey, Cost.constant(value))
    );
    const [t0, t1, t2] = [0, 1, 2].map(at);
    const curvature = simplifyCostExpression(
        Cost.sum([t2, Cost.product([Cost.constant(-2), t1]), t0])
    );

    if (
        curvature.kind !== CostExpressionKind.CONSTANT ||
        Math.abs(curvature.value) > EPSILON
    ) {
        return null;
    }

    const multiplier = simplifyCostExpression(Cost.difference(t1, t0));
    const zero = atom.expressions.findIndex(item =>
        item.kind === CostExpressionKind.CONSTANT && item.value === 0
    );
    const monomials = laurentMonomials(
        withoutRounding(atom.expressions[1 - zero]),
        expression.index
    );

    if (monomials == null) {
        return null;
    }

    const positive = monomials.filter(item => item.coefficient > 0);
    const negative = monomials.filter(item => item.coefficient < 0);
    const measures = new Set(
        monomials.flatMap(item => Object.keys(item.measures))
    );

    if (
        measures.size !== 1 ||
        positive.length === 0 ||
        negative.length === 0 ||
        positive.some(item => item.indexPower > 0) ||
        negative.some(item =>
            item.indexPower <= 0 ||
            Object.keys(item.measures).length > 0
        )
    ) {
        return null;
    }

    const [measure] = measures;
    const growth = Math.max(...negative.map(item => item.indexPower));
    const alpha = Math.max(
        ...positive.map(item =>
            (item.measures[measure] ?? 0) / (growth - item.indexPower)
        )
    );

    if (!(alpha > 0)) {
        return null;
    }

    const measureExpression = monomials
        .flatMap(item => Object.values(item.expressions))
        .find(Boolean);
    const positivePart = Cost.sum(
        positive.map(item => item.expression)
    );
    const clipped = classifyUnitSummation(
        Cost.summation(
            expression.index,
            expression.lower,
            Cost.power(measureExpression, Cost.constant(alpha)),
            Cost.product([multiplier, positivePart])
        ),
        options
    );
    const rest = classifyAsymptoticSummation(
        Cost.summation(
            expression.index,
            expression.lower,
            expression.upper,
            t0
        ),
        options
    );

    if (clipped?.known !== true || rest?.known !== true) {
        return null;
    }

    const upperOrder = classifyExpression(
        Cost.power(measureExpression, Cost.constant(alpha)),
        context
    );

    return upperOrder?.known === true
        ? withOrderMetadata(sumOrders([rest, clipped]), { boundKind: "upper" })
        : null;
}

function collectIndexMaxima(node, index, atoms) {
    if (node == null || typeof node !== "object") {
        return;
    }

    if (Array.isArray(node)) {
        node.forEach(item => collectIndexMaxima(item, index, atoms));
        return;
    }

    if (
        node.kind === CostExpressionKind.MAXIMUM &&
        node.expressions.length === 2 &&
        node.expressions.some(item =>
            item.kind === CostExpressionKind.CONSTANT && item.value === 0
        ) &&
        containsSymbol(node, index)
    ) {
        atoms.set(costExpressionKey(node), node);
        return;
    }

    Object.values(node).forEach(value =>
        collectIndexMaxima(value, index, atoms)
    );
}

function replaceByKey(expression, key, replacement) {
    return costExpressionKey(expression) === key
        ? replacement
        : mapCostParts(expression, part => replaceByKey(part, key, replacement));
}

/**
 * Monomios `c · medida^p · índice^k` de una expresión (k puede ser negativo
 * por una división entre el índice). `null` si no tiene esa forma.
 */
function laurentMonomials(node, index) {
    const simplified = simplifyCostExpression(node);
    const terms = simplified.kind === CostExpressionKind.SUM
        ? simplified.terms
        : [simplified];
    const result = [];

    for (const term of terms) {
        const monomial = laurentTerm(term, index);

        if (monomial == null) {
            return null;
        }

        result.push(...monomial);
    }

    return result;
}

function laurentTerm(term, index) {
    if (term.kind === CostExpressionKind.QUOTIENT) {
        const denominator = laurentTerm(term.denominator, index);
        const numerator = laurentMonomials(term.numerator, index);

        if (
            numerator == null ||
            denominator == null ||
            denominator.length !== 1 ||
            Object.keys(denominator[0].measures).length > 0
        ) {
            return null;
        }

        const [divisor] = denominator;

        return numerator.map(item => ({
            ...item,
            coefficient: item.coefficient / divisor.coefficient,
            indexPower: item.indexPower - divisor.indexPower,
            expression: Cost.quotient(item.expression, divisor.expression)
        }));
    }

    const factors = term.kind === CostExpressionKind.PRODUCT
        ? term.factors
        : [term];
    let coefficient = 1;
    let indexPower = 0;
    const measures = {};
    const expressions = {};

    for (const factor of factors) {
        const base = factor.kind === CostExpressionKind.POWER &&
            factor.exponent.kind === CostExpressionKind.CONSTANT
            ? factor.base
            : factor;
        const power = base === factor ? 1 : factor.exponent.value;

        if (factor.kind === CostExpressionKind.CONSTANT) {
            coefficient *= factor.value;
        } else if (
            base.kind === CostExpressionKind.SYMBOL &&
            base.name === index
        ) {
            indexPower += power;
        } else if (
            (base.kind === CostExpressionKind.SYMBOL && !isCostUnit(base)) ||
            (base.kind === CostExpressionKind.CALL && base.name === S.LENGTH)
        ) {
            const key = costExpressionKey(base);

            measures[key] = (measures[key] ?? 0) + power;
            expressions[key] = base;
        } else if (
            isCostUnit(base)
        ) {
            continue;
        } else {
            return null;
        }
    }

    return [{
        coefficient,
        indexPower,
        measures,
        expressions,
        expression: term
    }];
}

/**
 * `Σ_{t=a}^{b} f(b + a - t) = Σ_{k=a}^{b} f(k)`: un término que decrece con
 * el índice (`log(n - 1 - t)`, el tamaño de lo que falta por recorrer) se
 * recorre al revés. En el límite superior, `max(0, X)` vale `X` siempre que
 * la sumatoria no esté vacía.
 */
function reflectedSummation(expression, options) {
    if (
        expression.step !== 1 ||
        options.context?.reflected === true
    ) {
        return null;
    }

    const upper = withoutOuterMaximum(
        simplifyCostExpression(expression.upper)
    );
    const index = freshIndex(expression.index, expression);
    const term = simplifyCostExpression(
        substituteCostExpression(
            expression.term,
            new Map([[
                expression.index,
                Cost.difference(
                    Cost.sum([upper, expression.lower]),
                    Cost.symbol(index)
                )
            ]])
        )
    );
    const result = classifyUnitSummation(
        Cost.summation(index, expression.lower, expression.upper, term),
        {
            ...options,
            context: { ...(options.context ?? {}), reflected: true }
        }
    );

    return result?.known === true ? result : null;
}

function withoutOuterMaximum(expression) {
    if (
        expression.kind === CostExpressionKind.MAXIMUM &&
        expression.expressions.length === 2
    ) {
        const zero = expression.expressions.findIndex(item =>
            item.kind === CostExpressionKind.CONSTANT && item.value === 0
        );

        return zero < 0 ? expression : expression.expressions[1 - zero];
    }

    if (expression.kind === CostExpressionKind.SUM) {
        return Cost.sum(expression.terms.map(withoutOuterMaximum));
    }

    if (expression.kind === CostExpressionKind.DIFFERENCE) {
        return Cost.difference(
            withoutOuterMaximum(expression.left),
            expression.right
        );
    }

    return expression;
}

/**
 * Cota superior cuando no hay una forma exacta: el término, ya acotado por
 * un orden con potencias no negativas del índice, vale a lo más su valor en
 * el límite superior, y hay a lo más tantos términos como ese límite.
 */
function upperBoundSummation(
    expression,
    {
        classifyExpression,
        context = {}
    }
) {
    const lower = simplifyCostExpression(expression.lower);

    if (
        expression.step !== 1 ||
        lower.kind !== CostExpressionKind.CONSTANT ||
        containsSymbol(expression.upper, expression.index)
    ) {
        return null;
    }

    const upperOrder = classifyExpression(expression.upper, context);
    const bound = upperOrder.known ? powerBound(upperOrder) : null;

    if (bound == null) {
        return null;
    }

    const boundName = bound.name;

    const termOrder = classifyExpression(
        expression.term,
        boundIndexContext(context, expression)
    );

    if (!termOrder.known) {
        return null;
    }

    const index = expression.index;
    const terms = [];

    for (const term of termOrder.terms) {
        const power = term.polynomial[index] ?? 0;
        const logarithm = term.logarithmic[index] ?? 0;

        if (
            term.specialFactors.length > 0 ||
            logarithm < 0 ||
            (power < 0 && lower.value < 1)
        ) {
            return null;
        }

        const polynomial = withoutPower(term.polynomial, index);
        const logarithmic = withoutPower(term.logarithmic, index);

        addPower(
            polynomial,
            boundName,
            (Math.max(power, 0) + 1) * bound.exponent
        );
        addPower(logarithmic, boundName, logarithm);
        terms.push(createGrowthTerm({ polynomial, logarithmic }));
    }

    return withOrderMetadata(createKnownOrder(terms), { boundKind: "upper" });
}

function classifyUnitSummation(
    expression,
    {
        classifyExpression,
        context = {}
    }
) {
    const lower = simplifyCostExpression(
        expression.lower
    );

    if (
        !Number.isSafeInteger(expression.step) ||
        lower.kind !==
            CostExpressionKind.CONSTANT ||
        !Number.isInteger(lower.value) ||
        containsSymbol(
            expression.upper,
            expression.index
        )
    ) {
        return null;
    }

    const upperOrder = classifyExpression(
        expression.upper,
        context
    );

    if (!upperOrder.known) {
        return upperOrder;
    }

    const bound = powerBound(upperOrder) ??
        logarithmicBound(expression.upper, classifyExpression, context);

    if (bound == null && asymptoticOrderVariables(upperOrder).length < 2) return null;

    const scopedContext = boundIndexContext(
        context,
        expression
    );
    if (lower.value >= 0 && isTight(upperOrder) && convergentGeometric(expression)) {
        return createKnownOrder([createGrowthTerm()]);
    }
    const termOrder = classifyExpression(
        expression.term,
        scopedContext
    );

    if (!termOrder.known) {
        return termOrder;
    }

    const terms = [];
    // Σ_{t=0} con un término finito en 0 (log(t + 1)) tiene el orden de
    // Σ_{t=1}: el primer término es una constante.
    const effectiveLower =
        lower.value === 0 &&
        finiteAt(expression.term, expression.index, 0)
            ? 1
            : lower.value;

    const minimum = termOrder.terms.some(term => term.specialFactors.some(isMinimumFactor));
    if (!bound || minimum) {
        return multivariateSum({
            index: expression.index, lower: effectiveLower, upper: upperOrder, termOrder, minimum
        });
    }
    const boundName = bound.name;
    for (const term of termOrder.terms) {
        const classified = classifySummationTerm({
            term,
            index: expression.index,
            lower: effectiveLower,
            boundName,
            boundExponent: bound.exponent,
            upper: expression.upper,
            logBound: bound.log,
            classifyExpression,
            context: scopedContext
        });

        if (classified == null) {
            return null;
        }

        terms.push(classified);
    }

    // Si el término o el límite sólo se acotan por arriba, la suma también.
    const boundKind = [termOrder, upperOrder].some(order =>
        (order.boundKind ?? "tight") !== "tight"
    )
        ? "upper"
        : "tight";

    if ([termOrder, upperOrder].some(order => order.boundKind === "lower")) return null;
    return withOrderMetadata(createKnownOrder(terms), {
        boundKind,
        conditions: [...(termOrder.conditions ?? []), ...(upperOrder.conditions ?? [])]
    });
}

function boundIndexContext(context, summation) {
    const { index } = summation;
    const range = indexRange(summation);
    const key = [index, costExpressionKey(range.lower), costExpressionKey(range.upper)].join("|");

    return deriveContext(context, `index:${key}`, () => ({
        semanticKey: [context.semanticKey, key].join("|"),
        indexRanges: new Map([...(context.indexRanges ?? []), [index, range]]),
        lowestValues: new Map([...(context.lowestValues ?? []), [index, range.lower]]),
        boundIndices: new Set([
            ...(context.boundIndices ?? []),
            index
        ]),
        resolveExpression: expression =>
            isIndexSymbol(expression, index)
                ? null
                : context.resolveExpression?.(
                    expression
                ) ?? null,
        resolveSymbol: name =>
            name === index
                ? null
                : context.resolveSymbol?.(name) ??
                    null
    }));
}
