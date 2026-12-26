import { GUI_VOLUME_MEASURE } from "../../standard-library/gui/GuiCostCatalog.js";
import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { costExpressionKey, CostExpressionKind, requireCostExpression } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { costExpressionName, formatCostExpression } from "../algebra/CostExpressionFormatter.js";
import { someCostPart } from "../algebra/CostExpressionParts.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { isCostName } from "../algebra/CostName.js";
import { COST_UNIT_NAME } from "../algebra/CostUnit.js";
import { memoizeByIdentity } from "../algebra/IdentityMemo.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { normalizePolynomialExpression } from "../algebra/NormalizedPolynomial.js";
import { isStructuralSize } from "../algebra/StructuralSize.js";
import { AsymptoticConditionKind, createAsymptoticCondition } from "./AsymptoticCondition.js";
import {
    constantOrder,
    createUnknownOrder,
    divideOrders,
    EventualSign,
    isNonNegativeOrder,
    minimumOrders,
    multiplyOrders,
    negatedOrder,
    orderDominates,
    orderKey,
    powerOrder,
    signedSumOrders,
    specialOrder,
    sumOrders,
    variableOrder,
    withOrderMetadata,
    zeroOrder
} from "./AsymptoticOrder.js";
import { classifyAsymptoticSummation } from "./AsymptoticSummation.js";
import { deriveContext, rememberClassification } from "./ClassificationMemory.js";
import { ComplexityDomain } from "./ComplexityDomain.js";
import { eliminateExitValues, eliminateRoundingBoxes } from "./ExitValueElimination.js";
import { createSpecialFactor } from "./GrowthTerm.js";
import { pairOrder, segmentBasis, segmentOrder, segmentPair, segmentSymbols } from "./SegmentMeasures.js";
import { freeSymbols, summationGrowth } from "./SummationClosedForm.js";
import {
    absoluteOrder,
    compareCandidates,
    isLinearOrder,
    oppositeExpression,
    orderExpression,
    roundedOrder,
    signedConstant
} from "./ValueOrders.js";
import { logarithmOfOrder } from "./OrderLogarithm.js";
import { isUnknownValueName } from "../algebra/InternalNameMark.js";
import { FunctionCostScenario } from "../function-summary/index.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { directionOf } from "../algebra/CostMonotonicity.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";

const NORMALIZED_ALGEBRA_KINDS =
    new Set([
        CostExpressionKind.SUM,
        CostExpressionKind.DIFFERENCE,
        CostExpressionKind.PRODUCT,
        CostExpressionKind.QUOTIENT,
        CostExpressionKind.GROUP,
        CostExpressionKind.POWER
    ]);

const containsPolynomialAtom = memoizeByIdentity(expression => someCostPart(expression, ({ kind }) =>
    kind === CostExpressionKind.SUMMATION || kind === CostExpressionKind.MAXIMUM
));

function mentionsAnySymbol(expression, names) {
    return names instanceof Set && names.size > 0 && someCostPart(expression, part =>
        part.kind === CostExpressionKind.SYMBOL && names.has(part.name)
    );
}

function mentionsUnknownValue(expression) {
    return [...expressionSymbols(expression)].some(isUnknownValueName);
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

        return this.classifySimplified(simplifyCostExpression(expression), context);
    }

    classifySimplified = rememberClassification((simplified, context) => {
        const basis = context.segmentBasis ?? segmentBasis(
            simplified,
            this.constantSymbols,
            segmentSymbols(context)
        );
        const classificationContext = deriveContext(context, `basis:${JSON.stringify(basis)}`, () => ({
            resolvingSymbols: context.resolvingSymbols ?? new Set(),
            segmentBasis: basis
        }));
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
    });

    classifyExpression = rememberClassification((expression, context) => {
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
                    ? summationGrowth(expression, this.constantSymbols, new Set(context.lowestValues?.keys()))
                    : null;

            if (closed != null) {
                const order = this.classifyExpression(
                    closed,
                    deriveContext(context, "polynomial", () => ({ polynomialChecked: true }))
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
    });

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
                        deriveContext(context, "atoms", () => ({ normalizedAlgebraDisabled: true }))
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
            deriveContext(context, "algebra", () => ({ normalizedAlgebraDisabled: false }))
        );

        return magnitude.known && isNonNegativeOrder(magnitude)
            ? withOrderMetadata(magnitude, { eventualSign: EventualSign.NEGATIVE })
            : order;
    }

    // Se conserva min(n, m) si las alternativas tienen una representación
    // estructural. Sólo las restantes requieren elegir una región explícita.
    classifyMinimum(expressions, context) {
        const measured = expressions.filter(item => !mentionsUnknownValue(item));
        const hasUnknownValue = measured.length < expressions.length;

        // Con un valor desconocido, el mínimo puede ser 0 o negativo: por abajo no
        // garantiza trabajo y por arriba sólo lo acotan las demás alternativas.
        if (hasUnknownValue && context.scenario === FunctionCostScenario.LOWER) {
            return zeroOrder();
        }
        if (hasUnknownValue && measured.length > 0) {
            const bound = this.classifyMinimum(measured, context);

            return !bound.known ? bound : withOrderMetadata(bound, {
                boundKind: "upper", eventualSign: EventualSign.UNKNOWN, onlyAbove: true
            });
        }

        const orders = expressions.map(item =>
            this.classifyExpression(item, context)
        );
        const order = minimumOrders(orders);

        if (
            order.known ||
            order.code !== "CLRS_ASYMPTOTIC_MINIMUM_INCOMPARABLE" ||
            // Una elección que depende de i o de un valor desconocido no es un supuesto global.
            hasUnknownValue ||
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

        const orders = expressions.map(expression =>
            this.classifyAlternative(expression, context)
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

    /**
     * Una alternativa de `max(0, …)`. `5 - i` es negativo para un `i` grande, pero no
     * en las primeras vueltas: si sólo baja, ninguna otra vale más que la primera.
     */
    classifyAlternative(expression, context) {
        const order = this.classifyExpression(expression, context);
        const name = order.eventualSign === EventualSign.NEGATIVE &&
            context.scenario !== FunctionCostScenario.LOWER
            ? [...(context.lowestValues?.keys() ?? [])].findLast(item =>
                expressionSymbols(expression).has(item)
            )
            : null;

        if (name == null) {
            return order;
        }

        const falls = directionOf(expression, {
            directionAt: node => node.kind === CostExpressionKind.SYMBOL
                ? Number(node.name === name)
                : undefined,
            isNonNegative: node => isNonNegativeOrder(this.classifyExpression(node, context))
        }) === -1;
        const highest = falls
            ? this.classifyMaximum([Cost.constant(0), simplifyCostExpression(
                substituteCostExpression(expression, new Map([
                    [name, context.lowestValues.get(name)]
                ]))
            )], context)
            : order;

        if (!highest.known) {
            return highest;
        }

        return highest.eventualSign === EventualSign.ZERO
            ? order
            : withOrderMetadata(highest, {
                boundKind: "upper", eventualSign: EventualSign.NON_NEGATIVE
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
            return this.classifyExpression(
                simplifyCostExpression(
                    replacement
                ),
                resolvingContext(context, expression.name)
            );
        }

        const order = variableOrder(expression.name);

        // El valor de una variable en una vuelta cualquiera puede quedarse en 0 o ser
        // muy negativo (`n` después de varios `n = n - 1`): `max(0, 10 - n)` no es 0.
        // En una cota inferior sí se puede quitar, porque no resta trabajo.
        return isUnknownValueName(expression.name) && context.scenario !== FunctionCostScenario.LOWER
            ? withOrderMetadata(order, { eventualSign: EventualSign.UNKNOWN })
            : order;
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
                    argument: exponent,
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
                argument: expression,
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
                    resolvingContext(context, argument.name)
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
                argument,
                comparable: false
            })
        );
    }

    classifyCall(expression, context) {
        if (isStructuralSize(expression)) {
            return context.resolveSize?.(expression) ?? variableOrder(costExpressionName(expression));
        }
        if (expression.name === InternalCall.ROW_WIDTH || expression.name === InternalCall.CELL_COUNT) {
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
            (expression.name === InternalCall.FLOOR || expression.name === InternalCall.CEILING) &&
            expression.args.length === 1
        ) {
            return this.classifyExpression(
                expression.args[0],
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
            standardDefinition == null &&
            isCostName(expression.name)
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

/** El contexto mientras se clasifica el valor de `name`, para no volver a entrar en él. */
function resolvingContext(context, name) {
    return deriveContext(context, `value:${name}`, () => ({
        resolvingSymbols: new Set([...context.resolvingSymbols, name])
    }));
}
