import {
    CostExpressionKind,
    costExpressionKey
} from "../algebra/CostExpression.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    simplifyCostExpression
} from "../algebra/CostExpressionSimplifier.js";
import {
    createGrowthTerm,
    isIteratedLogarithmFactor,
    iteratedLogarithmFactor,
    multiplyGrowthTerms
} from "./GrowthTerm.js";
import {
    createKnownOrder,
    sumOrders,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { closedFormSummation, freeSymbols } from "./SummationClosedForm.js";

const EPSILON = 1e-10;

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
            : closedFormSummation(expression);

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

function replaceByKey(node, key, replacement) {
    if (node == null || typeof node !== "object" || Array.isArray(node)) {
        return node;
    }

    if (typeof node.kind === "string" && costExpressionKey(node) === key) {
        return replacement;
    }

    const copy = {};

    for (const [name, value] of Object.entries(node)) {
        copy[name] = Array.isArray(value)
            ? value.map(item => replaceByKey(item, key, replacement))
            : value != null && typeof value === "object"
                ? replaceByKey(value, key, replacement)
                : value;
    }

    return Object.freeze(copy);
}

function withoutRounding(node) {
    return node.kind === CostExpressionKind.CALL &&
        ["ceil", "floor", "PISO", "TECHO"].includes(node.name) &&
        node.args.length === 1
        ? withoutRounding(node.args[0])
        : node;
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
            (base.kind === CostExpressionKind.SYMBOL && base.name !== "c") ||
            (base.kind === CostExpressionKind.CALL && base.name === "LONG")
        ) {
            const key = costExpressionKey(base);

            measures[key] = (measures[key] ?? 0) + power;
            expressions[key] = base;
        } else if (
            base.kind === CostExpressionKind.SYMBOL &&
            base.name === "c"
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

function isTight(order) {
    return order?.known === true &&
        (order.boundKind ?? "tight") === "tight";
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
    const index = `${expression.index}'`;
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
        boundIndexContext(context, expression.index)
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
        expression.step !== 1 ||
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

    const bound = powerBound(
        upperOrder
    );

    if (bound == null) {
        return null;
    }

    const boundName = bound.name;

    const scopedContext = boundIndexContext(
        context,
        expression.index
    );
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

    for (const term of termOrder.terms) {
        const classified = classifySummationTerm({
            term,
            index: expression.index,
            lower: effectiveLower,
            boundName,
            boundExponent: bound.exponent,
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

    return withOrderMetadata(createKnownOrder(terms), { boundKind });
}

function classifySummationTerm({
    term,
    index,
    lower,
    boundName,
    boundExponent = 1,
    classifyExpression,
    context
}) {
    const iterated = term.specialFactors.filter(isIteratedLogarithmFactor);

    if (iterated.length > 0) {
        return iterated.length === term.specialFactors.length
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
        boundName,
        classifyExpression,
        context
    });

    if (geometric !== undefined) {
        return boundExponent === 1 ? geometric : null;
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
        logarithmicExponent < 0 ||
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

    // Con límite n^α: Σ i^a log^b i = Θ(n^{α(a+1)} log^b n).
    if (polynomialExponent > -1 + EPSILON) {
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

    if (
        Math.abs(
            polynomialExponent + 1
        ) <= EPSILON
    ) {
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

function classifyGeometricTerm({
    term,
    index,
    lower,
    boundName,
    classifyExpression,
    context
}) {
    if (term.specialFactors.length === 0) {
        return undefined;
    }

    if (
        term.specialFactors.length !== 1 ||
        hasIndexPower(term.polynomial, index) ||
        hasIndexPower(term.logarithmic, index)
    ) {
        return null;
    }

    const [factor] = term.specialFactors;
    const expectedExponent = costExpressionKey(
        Cost.symbol(index)
    );

    if (
        factor.type !== "exponential" ||
        factor.count !== 1 ||
        factor.exponentKey !== expectedExponent ||
        !Number.isFinite(factor.base) ||
        factor.base <= 1 ||
        lower < 0
    ) {
        return null;
    }

    const outside = createGrowthTerm({
        polynomial: term.polynomial,
        logarithmic: term.logarithmic
    });

    const tailOrder = classifyExpression(
        Cost.power(
            Cost.constant(factor.base),
            Cost.symbol(boundName)
        ),
        context
    );

    return !tailOrder.known ||
        tailOrder.terms.length !== 1
        ? null
        : multiplyGrowthTerms(
            outside,
            tailOrder.terms[0]
        );
}

/**
 * El término no tiene logaritmos de 0 ni divisiones por 0 en el índice dado.
 */
function finiteAt(term, index, value) {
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
function powerBound(order) {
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

function mentionsBoundIndex(expression, indices) {
    return indices instanceof Set &&
        [...indices].some(index => containsSymbol(expression, index));
}

function boundIndexContext(context, index) {
    return {
        ...context,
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
    };
}

function withoutPower(powers, name) {
    return Object.fromEntries(
        Object.entries(powers)
            .filter(([key]) => key !== name)
    );
}

function addPower(powers, name, exponent) {
    const next = (powers[name] ?? 0) + exponent;

    if (Math.abs(next) <= EPSILON) {
        delete powers[name];
        return;
    }

    powers[name] = next;
}

function hasIndexPower(powers, index) {
    return Math.abs(
        powers[index] ?? 0
    ) > EPSILON;
}

function containsSymbol(expression, name) {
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

function isIndexSymbol(expression, index) {
    return expression?.kind ===
        CostExpressionKind.SYMBOL &&
        expression.name === index;
}
