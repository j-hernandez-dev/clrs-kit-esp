import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { asCeiling, variableOrder } from "./AsymptoticOrder.js";
import { affineMatchesMeasure } from "../recurrence/AffineExpression.js";
import { indexGrowthExpression } from "../recurrence/IndexGrowthMeasure.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { FunctionCostScenario } from "../function-summary/index.js";

function contextSemanticKey({
    scenario,
    functionName,
    bounds,
    measure,
    measureName,
    lowestValues
}) {
    const normalizedBounds = [
        ...(bounds?.entries?.() ?? [])
    ]
        .map(([name, expression]) => [
            name,
            canonicalCostExpressionKey(
                expression
            )
        ])
        .sort(([left], [right]) =>
            left.localeCompare(right)
        );

    return canonicalCostExpressionKey(
        Cost.call(
            `CONTEXT:${scenario}:${functionName ?? "GLOBAL"}`,
            normalizedBounds.map(
                ([name, key]) =>
                    Cost.call(name, [
                        Cost.symbol(key)
                    ])
            )
        )
    ) + `|measure:${measureName}:${JSON.stringify(
        measure?.affine ?? null
    )}` + [...(lowestValues ?? [])].map(([name, value]) =>
        `|${name} >= ${canonicalCostExpressionKey(value)}`
    ).join("");
}

export function createContext({
    bounds,
    resolveFunction,
    functionName = null,
    functionLocation = null,
    provenanceId = null,
    measure = null,
    measureName = MEASURE_NAME,
    sizeNormalizer = null,
    allowedSymbols = null,
    scaleSymbols = null,
    localSymbols = null,
    relationalContext = null,
    worstCallees = null,
    lowestValues = null,
    scenario,
    state
}) {
    // La medida de un índice que crece, `(n + 1)/(i + 1)`, no es afín.
    const growthKey =
        measure?.kind === "growth"
            ? canonicalCostExpressionKey(indexGrowthExpression(measure))
            : null;
    const context = {
        id: ++state.nextContextId,
        semanticKey:
            contextSemanticKey({
                scenario,
                functionName,
                bounds,
                measure,
                measureName,
                lowestValues
            }),
        // Valor más pequeño de los nombres que no siempre son grandes: el índice
        // de un ciclo, que empieza por él, y el parámetro que lo recibe.
        lowestValues,
        scenario,
        functionName,
        functionLocation,
        provenanceId,
        allowedSymbols,
        scaleSymbols,
        localSymbols,
        // Símbolos de la medida de una recurrencia: un segmento entre ellos
        // es la propia medida, no una medida independiente.
        measureSymbols:
            measure?.kind === "growth"
                ? new Set([measure.index, measure.bound])
                : measure?.affine?.coefficients == null
                    ? null
                    : new Set(
                        Object.keys(
                            measure.affine.coefficients
                        )
                    ),
        relationalContext,
        resolveAbstract:
            expression =>
                relationalContext
                    ?.resolveAbstract(
                        expression
                    ) ?? null,
        resolveExpression:
            expression =>
                measure != null &&
                (
                    affineMatchesMeasure(
                        expression,
                        measure
                    ) ||
                    (
                        growthKey != null &&
                        canonicalCostExpressionKey(expression) === growthKey
                    )
                )
                    ? variableOrder(measureName)
                    : null,
        resolveSymbol:
            name =>
                bounds.get(name) ??
                null,
        resolveSize:
            expression =>
                sizeNormalizer
                    ?.resolveOrRegister(
                        expression
                    ) ??
                null
    };

    // `active`: este contexto o uno derivado, con los índices de las sumatorias
    // que rodean la llamada.
    context.resolveCall = (name, args = [], expression = null, active = context) => {
        // Un mejor caso que quien llama no puede provocar no acota el suyo: la
        // llamada cuesta a lo más su peor caso.
        const isCeiling = scenario === FunctionCostScenario.BEST && worstCallees?.has(name) === true;
        const order = resolveFunction(
            name, args, active, isCeiling ? FunctionCostScenario.WORST : scenario, expression
        );

        return isCeiling ? asCeiling(order) : order;
    };

    return context;
}
