import {
    CostExpressionKind,
    costExpressionKey,
    requireCostExpression
} from "../algebra/CostExpression.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    costExpressionName,
    formatCostExpression
} from "../algebra/CostExpressionFormatter.js";
import {
    simplifyCostExpression
} from "../algebra/CostExpressionSimplifier.js";
import {
    normalizePolynomialExpression
} from "../algebra/NormalizedPolynomial.js";
import {
    createSpecialFactor,
    uniformlyGrowing
} from "./GrowthTerm.js";
import {
    ComplexityDomain
} from "./ComplexityDomain.js";
import {
    EventualSign,
    constantOrder,
    createUnknownOrder,
    divideOrders,
    formatOrder,
    isNonNegativeOrder,
    logarithmOfOrder,
    minimumOrders,
    multiplyOrders,
    negatedOrder,
    orderDominates,
    orderKey,
    powerOrder,
    signedSumOrders,
    specialOrder,
    sumOrders,
    unboundedBelow,
    variableOrder,
    withOrderMetadata
} from "./AsymptoticOrder.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import {
    classifyAsymptoticSummation
} from "./AsymptoticSummation.js";
import { eliminateExitValues, eliminateRoundingBoxes } from "./ExitValueElimination.js";
import {
    AsymptoticConditionKind,
    createAsymptoticCondition
} from "./AsymptoticCondition.js";
import { summationGrowth, freeSymbols } from "./SummationClosedForm.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";


const INTERNAL_ORDER_PRESERVING_CALLS =
    new Set([
        "ceil",
        "floor"
    ]);
import { GUI_VOLUME_MEASURE } from "../../standard-library/gui/GuiCostCatalog.js";
import { isStructuralSize, ROW_WIDTH, CELL_COUNT } from "../algebra/StructuralSize.js";
import { COST_UNIT_NAME } from "../algebra/CostUnit.js";
import { isMainMeasure } from "../algebra/MeasureName.js";

const NORMALIZED_ALGEBRA_KINDS =
    new Set([
        CostExpressionKind.SUM,
        CostExpressionKind.DIFFERENCE,
        CostExpressionKind.PRODUCT,
        CostExpressionKind.QUOTIENT,
        CostExpressionKind.GROUP,
        CostExpressionKind.POWER
    ]);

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
function segmentOrder(expressions, constantSymbols, basis, allowed) {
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
 * Los extremos de un segmento deben ser medidas de entrada: un índice de
 * sumatoria o una variable local no lo son.
 */
function segmentPair(expression, constantSymbols, allowed = null) {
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
function segmentSymbols(context) {
    const allowed = context?.allowedSymbols;
    const measure = context?.measureSymbols;
    const bound = context?.boundIndices;

    return name =>
        (!(allowed instanceof Set) || allowed.has(name)) &&
        !(measure instanceof Set && measure.has(name)) &&
        !(bound instanceof Set && bound.has(name));
}

function pairOrder(pair, basis) {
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

/**
 * Cadena de extremos de los segmentos de una expresión, de menor a mayor, o
 * `null` si no forman una cadena única.
 */
function segmentBasis(expression, constantSymbols, allowed) {
    const pairs = [];
    const visit = node => {
        if (node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }

        if (
            node.kind === CostExpressionKind.SUM ||
            node.kind === CostExpressionKind.DIFFERENCE
        ) {
            const pair = segmentPair(node, constantSymbols, allowed);

            if (pair != null) {
                pairs.push(pair);
            }
        }

        for (const value of Object.values(node)) {
            if (value != null && typeof value === "object") {
                visit(value);
            }
        }
    };

    visit(expression);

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

function linearForm(expression, constantSymbols) {
    switch (expression.kind) {
        case CostExpressionKind.CONSTANT:
            return { coefficients: {}, constant: expression.value };
        case CostExpressionKind.SYMBOL:
            // Las constantes simbólicas (c) son positivas: no cambian qué
            // símbolos forman la diferencia.
            return constantSymbols.has(expression.name)
                ? { coefficients: {}, constant: 1 }
                : { coefficients: { [expression.name]: 1 }, constant: 0 };
        case CostExpressionKind.GROUP:
            return linearForm(expression.expression, constantSymbols);
        case CostExpressionKind.CALL:
            // Redondear cambia el valor en menos de 1: no altera qué
            // símbolos forman la diferencia ni su orden.
            return [S.FLOOR, "TECHO", "floor", "ceil"].includes(expression.name) &&
                expression.args.length === 1
                ? linearForm(expression.args[0], constantSymbols)
                : null;
        case CostExpressionKind.QUOTIENT: {
            const numerator = linearForm(expression.numerator, constantSymbols);
            const denominator = simplifyCostExpression(expression.denominator);

            return numerator != null &&
                denominator.kind === CostExpressionKind.CONSTANT &&
                denominator.value > 0
                ? scaleLinearForm(numerator, 1 / denominator.value)
                : null;
        }
        case CostExpressionKind.SUM: {
            const forms = expression.terms.map(term =>
                linearForm(term, constantSymbols)
            );

            return forms.includes(null)
                ? null
                : forms.reduce(addLinearForms);
        }
        case CostExpressionKind.DIFFERENCE: {
            const left = linearForm(expression.left, constantSymbols);
            const right = linearForm(expression.right, constantSymbols);

            return left == null || right == null
                ? null
                : addLinearForms(left, scaleLinearForm(right, -1));
        }
        case CostExpressionKind.PRODUCT: {
            const forms = expression.factors.map(factor =>
                linearForm(factor, constantSymbols)
            );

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
                : scaleLinearForm(variable[0], factor);
        }
        default:
            return null;
    }
}

function addLinearForms(left, right) {
    const coefficients = { ...left.coefficients };

    for (const [name, value] of Object.entries(right.coefficients)) {
        coefficients[name] = (coefficients[name] ?? 0) + value;
    }

    return { coefficients, constant: left.constant + right.constant };
}

function scaleLinearForm(form, factor) {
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

function containsPolynomialAtom(node) {
    if (node == null || typeof node !== "object") {
        return false;
    }

    if (Array.isArray(node)) {
        return node.some(containsPolynomialAtom);
    }

    return node.kind === CostExpressionKind.SUMMATION ||
        node.kind === CostExpressionKind.MAXIMUM ||
        Object.values(node).some(containsPolynomialAtom);
}

function mentionsAnySymbol(node, names) {
    if (!(names instanceof Set) || names.size === 0) {
        return false;
    }

    let found = false;
    const visit = value => {
        if (found || value == null || typeof value !== "object") {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }

        if (value.kind === CostExpressionKind.SYMBOL && names.has(value.name)) {
            found = true;
            return;
        }

        Object.values(value).forEach(visit);
    };

    visit(node);

    return found;
}

/**
 * `-x` con el signo repartido en sus partes, o `null` si no se puede repartir.
 */
function oppositeExpression(expression) {
    const negated = item => simplifyCostExpression(
        Cost.product([Cost.constant(-1), item])
    );

    switch (expression.kind) {
        case CostExpressionKind.GROUP:
            return oppositeExpression(expression.expression);
        case CostExpressionKind.CONSTANT:
        case CostExpressionKind.SUM:
        case CostExpressionKind.DIFFERENCE:
        case CostExpressionKind.PRODUCT:
            return negated(expression);
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(negated(expression.numerator), expression.denominator);
        case CostExpressionKind.MAXIMUM:
            return Cost.minimum(expression.expressions.map(negated));
        case CostExpressionKind.MINIMUM:
            return Cost.maximum(expression.expressions.map(negated));
        case CostExpressionKind.CALL: {
            const effect = getStandardLibraryDefinition(expression.name)?.symbolicEffect;

            // Redondear cambia el valor en menos de una unidad.
            return effect?.kind === StandardLibrarySymbolicEffect.ROUNDING
                ? Cost.call(expression.name, expression.args.map(negated))
                : effect?.kind === StandardLibrarySymbolicEffect.EXTREMUM
                    ? Cost[effect.operation === "maximum" ? "minimum" : "maximum"](expression.args.map(negated))
                    : null;
        }
        default:
            return null;
    }
}

function signedConstant(value) {
    return withOrderMetadata(constantOrder(), {
        eventualSign: value > 0
            ? EventualSign.POSITIVE
            : value < 0
                ? EventualSign.NEGATIVE
                : EventualSign.ZERO
    });
}

export class AsymptoticClassifier {

    constructor(options = {}) {
        this.constantSymbols =
            new Set(
                options.constantSymbols ??
                [COST_UNIT_NAME]
            );
        this.complexityDomain =
            options.complexityDomain ??
            new ComplexityDomain();
    }

    classify(expression, context = {}) {
        requireCostExpression(
            expression
        );

        const simplified =
            simplifyCostExpression(
                expression
            );
        const classificationContext = {
            ...context,
            resolvingSymbols:
                context.resolvingSymbols ??
                new Set(),
            segmentBasis:
                context.segmentBasis ??
                segmentBasis(
                    simplified,
                    this.constantSymbols,
                    segmentSymbols(context)
                )
        };
        const withoutExitValues =
            eliminateExitValues(
                simplified,
                {
                    classify: item =>
                        this.classifyExpression(
                            item,
                            classificationContext
                        ),
                    resolveSymbol:
                        name => context.resolveSymbol?.(name) ?? null
                }
            );

        const order =
            withoutExitValues ??
            this.classifyExpression(
                simplified,
                classificationContext
            );

        if (
            order?.known === true &&
            (order.boundKind ?? "tight") === "tight"
        ) {
            return order;
        }

        // Una cancelación con un redondeo (n - Piso(n/2)) no es Θ con el
        // redondeo como átomo; con su caja de una unidad sí puede serlo.
        const withoutRounding =
            eliminateRoundingBoxes(
                simplified,
                {
                    classify: item =>
                        this.classifyExpression(
                            item,
                            classificationContext
                        ),
                    resolveSymbol:
                        name => context.resolveSymbol?.(name) ?? null
                }
            );

        if (withoutRounding?.known !== true) {
            return order;
        }

        if ((withoutRounding.boundKind ?? "tight") === "tight") {
            return withoutRounding;
        }

        // Dos cotas superiores: se conserva la menor.
        return order?.known === true &&
            orderDominates(order, withoutRounding) &&
            !orderDominates(withoutRounding, order)
            ? withoutRounding
            : order;
    }

    classifyExpression(
        expression,
        context
    ) {
        const resolved =
            context.resolveExpression?.(
                expression
            ) ?? null;

        if (resolved != null) {
            return resolved;
        }

        // Sumas y restas con sumatorias o `max(0, L)` (Σn - Σt, o su forma
        // ya simplificada n·max(0, n + 1) - ...) son polinomios exactos: su
        // forma normal decide las cancelaciones.
        if (
            context.polynomialChecked !== true &&
            (
                expression.kind === CostExpressionKind.SUM ||
                expression.kind === CostExpressionKind.DIFFERENCE
            ) &&
            containsPolynomialAtom(expression) &&
            !mentionsAnySymbol(expression, context.boundIndices)
        ) {
            const allowed = context.allowedSymbols;
            const closed =
                allowed instanceof Set &&
                [...freeSymbols(expression, this.constantSymbols)]
                    .every(name => allowed.has(name))
                    ? summationGrowth(expression, this.constantSymbols)
                    : null;

            if (closed != null) {
                const order = this.classifyExpression(
                    closed,
                    { ...context, polynomialChecked: true }
                );

                if (
                    order?.known === true &&
                    (order.boundKind ?? "tight") === "tight"
                ) {
                    return order;
                }
            }
        }

        if (
            expression.kind === CostExpressionKind.SUM ||
            expression.kind === CostExpressionKind.DIFFERENCE ||
            expression.kind === CostExpressionKind.PRODUCT
        ) {
            const pair = segmentPair(
                expression,
                this.constantSymbols,
                segmentSymbols(context)
            );

            if (pair != null) {
                return pairOrder(pair, context.segmentBasis);
            }
        }

        const normalized =
            this.classifyNormalizedAlgebra(
                expression,
                context
            );

        if (normalized != null) {
            return normalized;
        }

        switch (expression.kind) {
            case CostExpressionKind.CONSTANT:
                return signedConstant(expression.value);
            case CostExpressionKind.SYMBOL:
                return this.classifySymbol(
                    expression,
                    context
                );
            case CostExpressionKind.SUM:
                return signedSumOrders(
                    expression.terms.map(
                        term =>
                            this.classifyExpression(
                                term,
                                context
                            )
                    )
                );
            case CostExpressionKind.SUMMATION:
                return this.classifySummation(
                    expression,
                    context
                );
            case CostExpressionKind.DIFFERENCE:
                return signedSumOrders([
                    this.classifyExpression(
                        expression.left,
                        context
                    ),
                    negatedOrder(
                        this.classifyExpression(
                            expression.right,
                            context
                        )
                    )
                ]);
            case CostExpressionKind.PRODUCT:
                return multiplyOrders(
                    expression.factors.map(
                        factor =>
                            this.classifyExpression(
                                factor,
                                context
                            )
                    )
                );
            case CostExpressionKind.QUOTIENT:
                return divideOrders(
                    this.classifyMagnitude(
                        expression.numerator,
                        context
                    ),
                    this.classifyMagnitude(
                        expression.denominator,
                        context
                    )
                );
            case CostExpressionKind.GROUP:
                return this.classifyExpression(
                    expression.expression,
                    context
                );
            case CostExpressionKind.POWER:
                return this.classifyPower(
                    expression,
                    context
                );
            case CostExpressionKind.LOGARITHM:
                return logarithmOfOrder(
                    this.classifyExpression(
                        expression.argument,
                        context
                    )
                );
            case CostExpressionKind.FACTORIAL:
                return this.classifyFactorial(
                    expression,
                    context
                );
            case CostExpressionKind.CALL:
                return this.classifyCall(
                    expression,
                    context
                );
            case CostExpressionKind.MAXIMUM:
                return this.classifyMaximum(
                    expression.expressions,
                    context
                );
            case CostExpressionKind.MINIMUM:
                return this.classifyMinimum(
                    expression.expressions,
                    context
                );
            case CostExpressionKind.EQUATION:
                return this.classifyExpression(
                    expression.right,
                    context
                );
            case CostExpressionKind.RECURRENCE:
                return createUnknownOrder(
                    "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
                    "La expresión contiene una recurrencia que todavía no ha sido resuelta."
                );
            case CostExpressionKind.UNKNOWN:
                return createUnknownOrder(
                    "CLRS_ASYMPTOTIC_UNKNOWN_COST",
                    typeof expression.reason === "string" && expression.reason.startsWith("GUI:")
                        ? expression.reason : "La expresión de costo contiene una cantidad desconocida."
                );
            case CostExpressionKind.RAW:
            default:
                return createUnknownOrder(
                    "CLRS_ASYMPTOTIC_EXPRESSION_UNSUPPORTED",
                    "La expresión de costo no tiene una representación asintótica estructurada."
                );
        }
    }

    classifyNormalizedAlgebra(
        expression,
        context
    ) {
        if (
            context.normalizedAlgebraDisabled ||
            !NORMALIZED_ALGEBRA_KINDS.has(
                expression.kind
            )
        ) {
            return null;
        }

        const polynomial =
            normalizePolynomialExpression(
                expression,
                {
                    preserveAtom:
                        candidate =>
                            context
                                .resolveExpression?.(
                                    candidate
                                ) != null
                }
            );

        if (polynomial == null) {
            return null;
        }

        return this.complexityDomain
            .classifyPolynomial(
                polynomial,
                atom =>
                    this.classifyMagnitude(
                        atom,
                        {
                            ...context,
                            normalizedAlgebraDisabled:
                                true
                        }
                    )
            ).order;
    }

    /**
     * Magnitud y signo de un valor. La de uno negativo (`5 - n`) es la de su
     * opuesto (`n - 5`), que puede ser ajustada.
     */
    classifyMagnitude(expression, context) {
        const order = this.classifyExpression(expression, context);

        if (!order.known || order.eventualSign !== EventualSign.NEGATIVE) {
            return order;
        }

        const opposite = oppositeExpression(expression);

        if (opposite == null) {
            return order;
        }

        const magnitude = this.classifyExpression(
            opposite,
            { ...context, normalizedAlgebraDisabled: false }
        );

        return magnitude.known && isNonNegativeOrder(magnitude)
            ? withOrderMetadata(magnitude, { eventualSign: EventualSign.NEGATIVE })
            : order;
    }

    // Se conserva min(n, m) si las alternativas tienen una representación
    // estructural. Sólo las restantes requieren elegir una región explícita.
    classifyMinimum(expressions, context) {
        const orders = expressions.map(item =>
            this.classifyExpression(item, context)
        );
        const order = minimumOrders(orders);

        if (
            order.known ||
            order.code !== "CLRS_ASYMPTOTIC_MINIMUM_INCOMPARABLE" ||
            // Una elección que depende de i no es un supuesto global.
            expressions.some(item => mentionsAnySymbol(item, context.boundIndices)) ||
            !orders.every(item =>
                item.known &&
                (item.boundKind ?? "tight") === "tight"
            )
        ) {
            return order;
        }

        // Una alternativa por orden: las repetidas no agregan supuestos.
        const seen = new Set();
        const minimal = orders
            .map((item, index) => index)
            .filter(index =>
                !orders.some((other, otherIndex) =>
                    otherIndex !== index &&
                    orderDominates(orders[index], other) &&
                    !orderDominates(other, orders[index])
                )
            )
            .filter(index => {
                const key = orderKey(orders[index]);

                if (seen.has(key)) {
                    return false;
                }

                seen.add(key);

                return true;
            })
            .sort((left, right) =>
                compareCandidates(orders[left], orders[right])
            );
        const [chosen, ...others] = minimal;

        return withOrderMetadata(
            orders[chosen],
            {
                // El supuesto se escribe con los órdenes (m - n >= 0), no
                // con los costos completos de cada alternativa.
                conditions: others.map(index =>
                    createAsymptoticCondition(
                        AsymptoticConditionKind.NON_NEGATIVE,
                        Cost.difference(
                            orderExpression(orders[index]) ?? expressions[index],
                            orderExpression(orders[chosen]) ?? expressions[chosen]
                        ),
                        "El mínimo de medidas incomparables se resuelve suponiendo cuál es la menor."
                    )
                ),
                evidence: [
                    "Las alternativas del mínimo tienen órdenes incomparables; el orden vale bajo el supuesto indicado."
                ]
            }
        );
    }

    classifyMaximum(expressions, context) {
        // Si la medida del contexto reconoce la expresión, manda la medida.
        const measured = expressions.some(expression =>
            context.resolveExpression?.(
                simplifyCostExpression(expression)
            ) != null
        );
        const segment = measured ? null : segmentOrder(
            expressions,
            this.constantSymbols,
            context.segmentBasis,
            segmentSymbols(context)
        );

        if (segment != null) {
            return segment;
        }

        const orders = expressions.map(
            expression =>
                this.classifyExpression(
                    expression,
                    context
                )
        );
        const viable = orders.filter(order =>
            order.eventualSign !==
            EventualSign.NEGATIVE
        );
        const total = sumOrders(viable.length === 0 ? orders : viable);

        if (!total.known) {
            return total;
        }

        if (viable.length === 0) {
            return withOrderMetadata(total, {
                boundKind: "upper",
                eventualSign: EventualSign.NEGATIVE
            });
        }

        // Las demás son negativas para entradas grandes: queda max(0, …) = 0.
        if (viable.every(order => order.eventualSign === EventualSign.ZERO)) {
            return total;
        }

        // Con una alternativa que no es negativa, el máximo tampoco lo es.
        const floored = viable.some(isNonNegativeOrder);

        return withOrderMetadata(total, {
            eventualSign: floored
                ? EventualSign.NON_NEGATIVE
                : EventualSign.UNKNOWN,
            onlyAbove: !floored && total.onlyAbove
        });
    }

    classifySymbol(expression, context) {
        if (
            this.constantSymbols.has(
                expression.name
            )
        ) {
            return constantOrder();
        }

        const replacement =
            context.resolveSymbol?.(
                expression.name
            ) ?? null;

        if (
            replacement != null &&
            !context.resolvingSymbols
                .has(expression.name)
        ) {
            const resolvingSymbols =
                new Set(
                    context.resolvingSymbols
                );

            resolvingSymbols.add(
                expression.name
            );

            return this.classifyExpression(
                simplifyCostExpression(
                    replacement
                ),
                {
                    ...context,
                    resolvingSymbols
                }
            );
        }

        return variableOrder(
            expression.name
        );
    }

    classifySummation(expression, context) {
        const order = classifyAsymptoticSummation(
            expression,
            {
                context,
                classifyExpression:
                    (item, itemContext) =>
                        this.classifyExpression(
                            item,
                            itemContext
                        )
            }
        );

        return order ??
            createUnknownOrder(
                "CLRS_ASYMPTOTIC_EXPRESSION_UNSUPPORTED",
                "La sumatoria simbólica no tiene una familia asintótica verificable."
            );
    }

    classifyPower(expression, context) {
        const exponent =
            simplifyCostExpression(
                expression.exponent
            );

        if (
            exponent.kind ===
            CostExpressionKind.CONSTANT
        ) {
            return powerOrder(
                this.classifyExpression(
                    expression.base,
                    context
                ),
                exponent.value
            );
        }

        const base =
            simplifyCostExpression(
                expression.base
            );
        const exponentOrder =
            this.classifyExpression(
                exponent,
                context
            );

        if (
            base.kind ===
                CostExpressionKind.CONSTANT &&
            base.value > 1
        ) {
            return specialOrder(
                createSpecialFactor({
                    key:
                        "exponential:" +
                        base.value +
                        ":" +
                        costExpressionKey(
                            exponent
                        ),
                    label:
                        formatCostExpression(
                            Cost.power(
                                base,
                                exponent
                            )
                        ),
                    rank: 2,
                    type: "exponential",
                    base: base.value,
                    exponentKey:
                        costExpressionKey(
                            exponent
                        ),
                    logOrder:
                        exponentOrder,
                    comparable:
                        isLinearOrder(
                            exponentOrder
                        )
                })
            );
        }

        if (
            base.kind ===
                CostExpressionKind.CONSTANT &&
            (
                base.value === 0 ||
                base.value === 1
            )
        ) {
            return constantOrder();
        }

        const comparable =
            base.kind ===
                CostExpressionKind.SYMBOL &&
            exponent.kind ===
                CostExpressionKind.SYMBOL &&
            base.name ===
                exponent.name;

        return specialOrder(
            createSpecialFactor({
                key:
                    "generic-power:" +
                    costExpressionKey(
                        expression
                    ),
                label:
                    formatCostExpression(
                        expression
                ),
                rank: 4,
                type: "generic-power",
                variable: comparable ? base.name : null,
                comparable
            })
        );
    }

    classifyFactorial(
        expression,
        context
    ) {
        const argument =
            simplifyCostExpression(
                expression.argument
            );

        if (
            argument.kind ===
            CostExpressionKind.CONSTANT
        ) {
            return constantOrder();
        }

        if (
            argument.kind ===
            CostExpressionKind.SYMBOL
        ) {
            const replacement =
                context.resolveSymbol?.(
                    argument.name
                ) ?? null;

            if (
                replacement != null &&
                !context.resolvingSymbols
                    .has(argument.name)
            ) {
                return this.classifyFactorial(
                    Cost.factorial(
                        replacement
                    ),
                    {
                        ...context,
                        resolvingSymbols:
                            new Set([
                                ...context
                                    .resolvingSymbols,
                                argument.name
                            ])
                    }
                );
            }

            return specialOrder(
                createSpecialFactor({
                    key:
                        "factorial:" +
                        argument.name,
                    label:
                        argument.name +
                        "!",
                    rank: 3,
                    type: "factorial",
                    variable:
                        argument.name,
                    comparable: true
                })
            );
        }

        return specialOrder(
            createSpecialFactor({
                key:
                    "factorial:" +
                    costExpressionKey(
                        argument
                    ),
                label:
                    formatCostExpression(
                        Cost.factorial(
                            argument
                        )
                    ),
                rank: 3,
                type: "factorial",
                comparable: false
            })
        );
    }

    classifyCall(expression, context) {
        if (isStructuralSize(expression)) {
            return context.resolveSize?.(expression) ?? variableOrder(costExpressionName(expression));
        }
        if (expression.name === ROW_WIDTH || expression.name === CELL_COUNT) {
            return createUnknownOrder("CLRS_ASYMPTOTIC_ROW_AGGREGATION_UNRESOLVED",
                "No se ha demostrado cómo varía la longitud de las filas recorridas.");
        }
        if (expression.name === GUI_VOLUME_MEASURE && expression.args.length === 1) {
            if (expression.args[0].kind === CostExpressionKind.CONSTANT) { return constantOrder(); }
            if (expression.args[0].kind !== CostExpressionKind.SYMBOL) {
                return createUnknownOrder("CLRS_ASYMPTOTIC_UNKNOWN_COST",
                    "GUI: no se pudo demostrar el volumen del argumento al componer la llamada.");
            }
            return context.resolveSize?.(expression) ?? variableOrder(costExpressionName(expression));
        }
        if (
            INTERNAL_ORDER_PRESERVING_CALLS
                .has(expression.name) &&
            expression.args.length === 1
        ) {
            return this.classifyExpression(
                expression.args[0],
                context
            );
        }

        if (
            expression.name === "max" &&
            expression.args.length > 0
        ) {
            return this.classifyMaximum(
                expression.args,
                context
            );
        }

        const standardDefinition =
            getStandardLibraryDefinition(
                expression.name
            );

        if (standardDefinition != null) {
            const standardOrder =
                this.classifyStandardCall(
                    expression,
                    standardDefinition,
                    context
                );

            if (standardOrder != null) {
                return standardOrder;
            }
        }

        if (
            expression.name.startsWith("T")
        ) {
            return (
                context.resolveCall?.(
                    expression.name,
                    expression.args,
                    expression,
                    context
                ) ??
                createUnknownOrder(
                    "CLRS_ASYMPTOTIC_CALL_UNRESOLVED",
                    `No se encontró una función de costo para ${expression.name}.`
                )
            );
        }

        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_CALL_UNSUPPORTED",
            `No se puede determinar el crecimiento del valor devuelto por ${expression.name}.`
        );
    }

    classifyStandardCall(
        expression,
        definition,
        context
    ) {
        const effect =
            definition.symbolicEffect;
        const argument =
            expression.args[
                effect.argument ?? 0
            ];

        switch (effect.kind) {
            case StandardLibrarySymbolicEffect
                .CONSTANT:
            case StandardLibrarySymbolicEffect
                .BOUNDED:
                return constantOrder();
            case StandardLibrarySymbolicEffect
                .ROUNDING:
                return argument == null
                    ? null
                    : roundedOrder(
                        this.classifyExpression(
                            argument,
                            context
                        )
                    );
            case StandardLibrarySymbolicEffect
                .ABSOLUTE:
                return argument == null
                    ? null
                    : absoluteOrder(
                        this.classifyMagnitude(
                            argument,
                            context
                        )
                    );
            case StandardLibrarySymbolicEffect
                .LINEAR:
                return argument == null
                    ? null
                    : this.classifyExpression(
                        argument,
                        context
                    );
            case StandardLibrarySymbolicEffect
                .SIZE:
                return (
                    context.resolveSize?.(
                        expression
                    ) ??
                    variableOrder(
                        costExpressionName(
                            expression
                        )
                    )
                );
            case StandardLibrarySymbolicEffect
                .LOGARITHMIC:
                if (argument?.kind === CostExpressionKind.CONSTANT && argument.value > 0) {
                    return signedConstant(Math.log(argument.value));
                }

                return argument == null
                    ? null
                    : logarithmOfOrder(
                        this.classifyExpression(
                            argument,
                            context
                        )
                    );
            case StandardLibrarySymbolicEffect
                .ROOT:
                return argument == null
                    ? null
                    : powerOrder(
                        this.classifyExpression(
                            argument,
                            context
                        ),
                        effect.exponent
                    );
            case StandardLibrarySymbolicEffect
                .EXPONENTIAL:
                return argument == null
                    ? null
                    : this.classifyPower(
                        Cost.power(
                            Cost.constant(
                                effect.base
                            ),
                            argument
                        ),
                        context
                    );
            case StandardLibrarySymbolicEffect
                .EXTREMUM:
                if (expression.args.length === 0) {
                    return null;
                }

                return effect.operation === "maximum"
                    ? this.classifyMaximum(
                        expression.args,
                        context
                    )
                    : this.classifyMinimum(
                        expression.args,
                        context
                    );
            case StandardLibrarySymbolicEffect
                .OPAQUE:
            default:
                return null;
        }
    }
}

/**
 * Redondear cambia el valor en menos de una unidad: si el argumento crece sin
 * cota, Piso(x) = Θ(x). Si no crece (Piso(1/n), Piso(n/(n + 1))) el redondeo
 * puede valer 0 y sólo queda la cota superior O(x + 1).
 */
function roundedOrder(order) {
    if (
        !order.known ||
        (
            isNonNegativeOrder(order) &&
            order.terms.some(uniformlyGrowing)
        )
    ) {
        return order;
    }

    return withOrderMetadata(
        sumOrders([order, constantOrder()]),
        {
            boundKind: "upper",
            eventualSign: isNonNegativeOrder(order)
                ? EventualSign.NON_NEGATIVE
                : order.eventualSign
        }
    );
}

/** `|x|` conserva la magnitud y nunca es negativo. */
function absoluteOrder(order) {
    if (!order.known || isNonNegativeOrder(order)) {
        return order;
    }

    return order.onlyAbove
        ? unboundedBelow()
        : withOrderMetadata(order, { eventualSign: EventualSign.NON_NEGATIVE });
}



/**
 * Orden elegido primero cuando el mínimo es incomparable: el que usa `n`,
 * después el de texto menor. Sólo fija una elección estable.
 */
function compareCandidates(left, right) {
    const usesN = order => order.terms.some(term =>
        [term.polynomial ?? {}, term.logarithmic ?? {}].some(powers =>
            Object.keys(powers).some(isMainMeasure)
        )
    );
    const byN = Number(usesN(right)) - Number(usesN(left));

    return byN !== 0
        ? byN
        : formatOrder(left).localeCompare(formatOrder(right));
}

/**
 * El orden como expresión (n^2 log n + m), o null si tiene factores
 * especiales.
 */
function orderExpression(order) {
    if (order.terms.some(term => (term.specialFactors?.length ?? 0) > 0)) {
        return null;
    }

    const terms = order.terms.map(term => {
        const factors = [
            ...Object.entries(term.polynomial ?? {}).map(([name, power]) =>
                power === 1
                    ? Cost.symbol(name)
                    : Cost.power(Cost.symbol(name), Cost.constant(power))
            ),
            ...Object.entries(term.logarithmic ?? {}).map(([name, power]) => {
                const log = Cost.logarithm(Cost.symbol(name), Cost.constant(2));

                return power === 1
                    ? log
                    : Cost.power(log, Cost.constant(power));
            })
        ];

        return factors.length === 0
            ? Cost.constant(1)
            : factors.length === 1
                ? factors[0]
                : Cost.product(factors);
    });

    return terms.length === 1 ? terms[0] : Cost.sum(terms);
}

function isLinearOrder(order) {
    if (
        !order.known ||
        order.terms.length !== 1
    ) {
        return false;
    }

    const [term] =
        order.terms;
    const polynomial =
        Object.entries(
            term.polynomial
        );

    return (
        polynomial.length === 1 &&
        polynomial[0][1] === 1 &&
        Object.keys(
            term.logarithmic
        ).length === 0 &&
        term.specialFactors.length === 0
    );
}
