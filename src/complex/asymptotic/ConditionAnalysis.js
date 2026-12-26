import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind, requireCostExpression } from "../algebra/CostExpression.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import {
    AsymptoticConditionKind,
    createAsymptoticCondition,
    requireAsymptoticCondition
} from "./AsymptoticCondition.js";
import { proveCondition, summationConditionContext } from "./ConditionProof.js";
import { ratioSeries } from "./RatioSeries.js";

/** Condiciones que supone un orden: las que su expresión exige y no se demuestran. */

/**
 * Recorre una expresión de costo y conserva solamente las condiciones que no
 * se pueden demostrar con hechos locales o con las hipótesis recibidas en el
 * contexto. El orden resultante sigue siendo útil; simplemente deja explícito
 * cuándo es condicional en lugar de reportarlo como O(?).
 */
export function analyzeAsymptoticConditions(
    expression,
    context = {}
) {
    requireCostExpression(
        expression,
        "asymptotic condition expression"
    );

    const collected = [];
    const conditionContext = {
        ...context,
        explicit:
            normalizeExplicitConditions(
                context.asymptoticConditions ??
                context.conditions ??
                []
            ),
        resolvingSymbols:
            new Set(),
        // Índices de sumatoria en cuyo alcance se recogió cada condición:
        // `log i > 1` dentro de Σ_i no se vuelve cierta porque crezca n.
        scopeIndices:
            new Set(),
        scopedConditionKeys:
            new Set()
    };

    collectConditions(
        simplifyCostExpression(expression),
        collected,
        conditionContext
    );

    const unique =
        new Map();

    for (const item of collected) {
        unique.set(item.key, item);
    }

    const required =
        [...unique.values()]
            .filter(condition =>
                !isConditionProven(
                    condition,
                    conditionContext
                )
            )
            .sort((left, right) =>
                left.text.localeCompare(right.text)
            );

    return Object.freeze({
        kind: "asymptotic-condition-analysis",
        status:
            required.length === 0
                ? "proven"
                : "conditional",
        conditions: Object.freeze(required),
        assumptions: Object.freeze(
            required.map(condition =>
                condition.text
            )
        ),
        message:
            required.length === 0
                ? null
                : "El orden asintótico está demostrado bajo las condiciones indicadas."
    });
}

function isConditionProven(
    condition,
    context = {}
) {
    requireAsymptoticCondition(condition);

    const explicit =
        context.explicit ??
        normalizeExplicitConditions(
            context.asymptoticConditions ??
            context.conditions ??
            []
        );

    if (explicit.has(condition.key)) {
        return true;
    }

    const proofContext = {
        ...context,
        explicit,
        resolvingSymbols:
            context.resolvingSymbols ??
            new Set()
    };

    return proveCondition(
        condition.condition,
        condition.expression,
        proofContext
    ) || (
        !context.scopedConditionKeys?.has(condition.key) &&
        proveConditionAtScale(
            condition.condition,
            condition.expression,
            proofContext
        )
    );
}

/**
 * Una condición de dominio sobre las medidas de entrada vale "a escala" si
 * la expresión crece sin cota cuando las medidas crecen conjuntamente: desde
 * algún tamaño es positiva, no nula y mayor que uno. Es la misma semántica
 * con la que se afirma el orden (Θ(log n) habla de n grande), así que
 * `n > 1` o `Longitud(A) + 1 > 1` no condicionan el resultado.
 *
 * Sólo se aceptan parámetros de la función y tamaños de sus arreglos
 * (`context.scaleSymbols`): una variable local leída o calculada no crece
 * por sí sola. Tampoco se aceptan segmentos (n - m), cocientes entre medidas
 * (n/m) ni términos con exponentes negativos, que pueden quedar acotados.
 */
function proveConditionAtScale(kind, expression, context) {
    if (
        !SCALE_CONDITIONS.has(kind) ||
        !(context.scaleSymbols instanceof Set) ||
        typeof context.classifyAtScale !== "function" ||
        !hasScaleAtoms(expression, context.scaleSymbols)
    ) {
        return false;
    }

    let order;

    try {
        order = context.classifyAtScale(expression);
    } catch {
        return false;
    }

    return orderDiverges(order);
}

const SCALE_CONDITIONS = new Set([
    AsymptoticConditionKind.POSITIVE,
    AsymptoticConditionKind.NON_NEGATIVE,
    AsymptoticConditionKind.NON_ZERO,
    AsymptoticConditionKind.GREATER_THAN_ONE
]);

const SCALE_CALL_EFFECTS = new Set([
    StandardLibrarySymbolicEffect.LOGARITHMIC,
    StandardLibrarySymbolicEffect.ROOT,
    StandardLibrarySymbolicEffect.ROUNDING,
    StandardLibrarySymbolicEffect.EXTREMUM
]);

/**
 * La expresión sólo mide entradas: parámetros, tamaños de arreglos que son
 * parámetros y operaciones aritméticas, logaritmos, raíces o redondeos sobre
 * ellos. Al menos un átomo debe ser una medida.
 */
function hasScaleAtoms(expression, scaleSymbols) {
    let measures = 0;
    const visit = node => {
        switch (node.kind) {
            case CostExpressionKind.CONSTANT:
                return true;
            case CostExpressionKind.SYMBOL:
                measures += 1;
                return scaleSymbols.has(node.name);
            case CostExpressionKind.GROUP:
                return visit(node.expression);
            case CostExpressionKind.SUM:
                return node.terms.every(visit);
            case CostExpressionKind.PRODUCT:
                return node.factors.every(visit);
            case CostExpressionKind.DIFFERENCE:
                return visit(node.left) && visit(node.right);
            case CostExpressionKind.QUOTIENT:
                return visit(node.numerator) && visit(node.denominator);
            case CostExpressionKind.POWER:
                return visit(node.base) && visit(node.exponent);
            case CostExpressionKind.LOGARITHM:
                return visit(node.argument) &&
                    (node.base == null || visit(node.base));
            case CostExpressionKind.MAXIMUM:
            case CostExpressionKind.MINIMUM:
                return node.expressions.every(visit);
            case CostExpressionKind.CALL: {
                const effect =
                    getStandardLibraryDefinition(node.name)
                        ?.symbolicEffect ?? null;

                if (effect?.kind === StandardLibrarySymbolicEffect.SIZE) {
                    measures += 1;

                    return node.args.length > 0 &&
                        node.args.every(argument =>
                            argument.kind === CostExpressionKind.SYMBOL &&
                            scaleSymbols.has(argument.name)
                        );
                }

                return SCALE_CALL_EFFECTS.has(effect?.kind) &&
                    node.args.every(visit);
            }
            default:
                return false;
        }
    };

    return visit(expression) && measures > 0;
}

function orderDiverges(order) {
    if (
        order?.known !== true ||
        !["tight", "lower"].includes(order.boundKind ?? "tight") ||
        !["positive", "non-negative"].includes(order.eventualSign)
    ) {
        return false;
    }

    return (order.terms ?? []).some(termDiverges);
}

function termDiverges(term) {
    const powers = [
        ...Object.entries(term.polynomial ?? {}),
        ...Object.entries(term.logarithmic ?? {})
    ];

    if (
        powers.some(([name, power]) =>
            power < 0 || name.includes(" - ")
        )
    ) {
        return false;
    }

    let growing = powers.some(([, power]) => power > 0);

    for (const factor of term.specialFactors ?? []) {
        if (!(factor.count > 0) || !specialFactorGrows(factor)) {
            return false;
        }

        growing = true;
    }

    return growing;
}

function specialFactorGrows(factor) {
    switch (factor.type) {
        case "iterated-log":
        case "factorial":
            return true;
        case "quasi-polynomial":
            return factor.logarithmicCoefficient > 0 || (
                factor.logarithmicCoefficient === 0 &&
                factor.polynomialExponent > 0
            );
        case "exponential":
            return Number(factor.base) > 1;
        default:
            return false;
    }
}

function collectConditions(
    expression,
    conditions,
    context
) {
    switch (expression.kind) {
        case CostExpressionKind.SUM:
        case CostExpressionKind.PRODUCT:
        case CostExpressionKind.MINIMUM:
        case CostExpressionKind.MAXIMUM:
            for (const item of expression.terms ?? expression.factors ?? expression.expressions) {
                collectConditions(item, conditions, context);
            }
            return;
        case CostExpressionKind.SUMMATION: {
            const reduced = ratioSeries(expression);
            if (reduced) {
                collectConditions(reduced, conditions, context);
                return;
            }
            collectConditions(expression.lower, conditions, context);
            collectConditions(expression.upper, conditions, context);
            collectConditions(
                expression.term,
                conditions,
                {
                    ...summationConditionContext(
                        expression,
                        context
                    ),
                    scopeIndices: new Set([
                        ...(context.scopeIndices ?? []),
                        expression.index
                    ])
                }
            );
            return;
        }
        case CostExpressionKind.DIFFERENCE:
            collectConditions(expression.left, conditions, context);
            collectConditions(expression.right, conditions, context);
            return;
        case CostExpressionKind.QUOTIENT:
            collectConditions(expression.numerator, conditions, context);
            collectConditions(expression.denominator, conditions, context);
            addCondition(
                conditions,
                AsymptoticConditionKind.NON_ZERO,
                expression.denominator,
                "El denominador de un cociente debe permanecer distinto de cero.",
                context
            );
            return;
        case CostExpressionKind.GROUP:
            collectConditions(expression.expression, conditions, context);
            return;
        case CostExpressionKind.POWER:
            collectConditions(expression.base, conditions, context);
            collectConditions(expression.exponent, conditions, context);
            collectPowerConditions(
                expression,
                conditions,
                context
            );
            return;
        case CostExpressionKind.LOGARITHM:
            collectConditions(expression.argument, conditions, context);
            if (expression.base != null) {
                collectConditions(expression.base, conditions, context);
                addCondition(
                    conditions,
                    AsymptoticConditionKind.GREATER_THAN_ONE,
                    expression.base,
                    "La base de un logaritmo asintótico debe ser mayor que uno.",
                    context
                );
            }
            addCondition(
                conditions,
                AsymptoticConditionKind.GREATER_THAN_ONE,
                expression.argument,
                "El argumento de un logaritmo debe crecer por encima de uno.",
                context
            );
            return;
        case CostExpressionKind.FACTORIAL:
            collectConditions(expression.argument, conditions, context);
            addCondition(
                conditions,
                AsymptoticConditionKind.NON_NEGATIVE,
                expression.argument,
                "El argumento de un factorial debe ser no negativo.",
                context
            );
            addCondition(
                conditions,
                AsymptoticConditionKind.INTEGRAL,
                expression.argument,
                "El argumento de un factorial debe ser entero.",
                context
            );
            return;
        case CostExpressionKind.CALL:
            for (const argument of expression.args) {
                collectConditions(argument, conditions, context);
            }
            collectCallConditions(
                expression,
                conditions,
                context
            );
            return;
        case CostExpressionKind.EQUATION:
        case CostExpressionKind.RECURRENCE:
            collectConditions(expression.left, conditions, context);
            collectConditions(expression.right, conditions, context);
            return;
        default:
            return;
    }
}

function collectPowerConditions(
    expression,
    conditions,
    context
) {
    const exponent =
        simplifyCostExpression(
            expression.exponent
        );

    if (
        exponent.kind !==
        CostExpressionKind.CONSTANT
    ) {
        addCondition(
            conditions,
            AsymptoticConditionKind.POSITIVE,
            expression.base,
            "Una potencia con exponente simbólico requiere una base positiva.",
            context
        );
        return;
    }

    if (exponent.value < 0) {
        addCondition(
            conditions,
            AsymptoticConditionKind.NON_ZERO,
            expression.base,
            "Una potencia con exponente negativo requiere una base distinta de cero.",
            context
        );
    }

    if (!Number.isInteger(exponent.value)) {
        addCondition(
            conditions,
            AsymptoticConditionKind.NON_NEGATIVE,
            expression.base,
            "Una potencia fraccionaria requiere una base no negativa.",
            context
        );
    }
}

function collectCallConditions(
    expression,
    conditions,
    context
) {
    const definition =
        getStandardLibraryDefinition(
            expression.name
        );
    const effect =
        definition?.symbolicEffect ??
        null;
    const argument =
        expression.args[
            effect?.argument ?? 0
        ] ?? null;

    if (argument == null) {
        return;
    }

    if (
        effect?.kind ===
        StandardLibrarySymbolicEffect.LOGARITHMIC
    ) {
        addCondition(
            conditions,
            AsymptoticConditionKind.GREATER_THAN_ONE,
            argument,
            "El argumento de un logaritmo debe crecer por encima de uno.",
            context
        );
    }

    if (
        effect?.kind ===
        StandardLibrarySymbolicEffect.ROOT
    ) {
        addCondition(
            conditions,
            AsymptoticConditionKind.NON_NEGATIVE,
            argument,
            "El argumento de una raíz debe ser no negativo.",
            context
        );
    }
}

function addCondition(
    conditions,
    kind,
    expression,
    reason,
    context = {}
) {
    const isScoped =
        context.scopeIndices?.size > 0 &&
        mentionsSymbol(expression, context.scopeIndices);

    // Sólo aquí se sabe desde dónde cuenta el índice: `i + 1` no es 0 si `i`
    // empieza en 0.
    if (
        isBoundIndexCondition(kind, expression, context) ||
        isScoped && proveCondition(kind, expression, {
            explicit: new Set(), resolvingSymbols: new Set(), ...context
        })
    ) {
        return;
    }

    const condition =
        createAsymptoticCondition(
            kind,
            expression,
            reason
        );

    if (isScoped) {
        context.scopedConditionKeys?.add(condition.key);
    }

    conditions.push(condition);
}

function mentionsSymbol(expression, names) {
    if (expression == null || typeof expression !== "object") {
        return false;
    }

    if (
        expression.kind === CostExpressionKind.SYMBOL &&
        names.has(expression.name)
    ) {
        return true;
    }

    if (
        expression.kind === CostExpressionKind.SUMMATION &&
        names.has(expression.index)
    ) {
        return false;
    }

    return Object.values(expression).some(value =>
        Array.isArray(value)
            ? value.some(item => mentionsSymbol(item, names))
            : value?.kind != null && mentionsSymbol(value, names)
    );
}

/** Una magnitud que crece con un índice ligado las cumple en todos sus valores salvo unos pocos. */
function isBoundIndexCondition(kind, expression, context) {
    return growsWithIndex(expression, context) && [
        AsymptoticConditionKind.POSITIVE,
        AsymptoticConditionKind.NON_NEGATIVE,
        AsymptoticConditionKind.NON_ZERO,
        AsymptoticConditionKind.GREATER_THAN_ONE,
        AsymptoticConditionKind.INTEGRAL
    ].includes(kind);
}

/** Un índice que empieza en 1, `2^i` (también desde 0) o uno de ellos más constantes positivas. */
function growsWithIndex(expression, context) {
    const isConstantOver = (item, limit) => item.kind === CostExpressionKind.CONSTANT && item.value > limit;

    switch (expression?.kind) {
        case CostExpressionKind.SYMBOL:
            return context.boundIndices?.has(expression.name) === true;
        case CostExpressionKind.POWER:
            return isConstantOver(expression.base, 1) && (
                context.nonNegativeIndices?.has(expression.exponent.name) === true ||
                growsWithIndex(expression.exponent, context)
            );
        case CostExpressionKind.SUM: {
            const rest = expression.terms.filter(term => !isConstantOver(term, 0));

            return rest.length === 1 && growsWithIndex(rest[0], context);
        }
        default:
            return false;
    }
}

function normalizeExplicitConditions(values) {
    const result = new Set();

    for (const value of values) {
        if (value?.kind === "asymptotic-condition") {
            result.add(value.key);
        }
    }

    return result;
}
