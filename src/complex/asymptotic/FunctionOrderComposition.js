import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { createUnknownOrder, asymptoticOrderVariables } from "./AsymptoticOrder.js";
import { lengthArray } from "../recurrence/AffineExpression.js";
import { indexGrowthExpression } from "../recurrence/IndexGrowthMeasure.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";

function expressionUsesAnySymbol(
    expression,
    names,
    bound = new Set()
) {
    if (
        expression == null ||
        names.size === 0
    ) {
        return false;
    }

    if (Array.isArray(expression)) {
        return expression.some(item =>
            expressionUsesAnySymbol(
                item,
                names,
                bound
            )
        );
    }

    if (typeof expression !== "object") {
        return false;
    }

    if (expression.kind === CostExpressionKind.SYMBOL) {
        return (
            !bound.has(expression.name) &&
            names.has(expression.name)
        );
    }

    if (
        expression.kind ===
        CostExpressionKind.SUMMATION
    ) {
        const termBound = new Set(bound);
        termBound.add(expression.index);

        return (
            expressionUsesAnySymbol(
                expression.lower,
                names,
                bound
            ) ||
            expressionUsesAnySymbol(
                expression.upper,
                names,
                bound
            ) ||
            expressionUsesAnySymbol(
                expression.term,
                names,
                termBound
            )
        );
    }

    return Object.values(expression).some(value =>
        expressionUsesAnySymbol(
            value,
            names,
            bound
        )
    );
}

function missingArgumentOrder(
    definition,
    names
) {
    const missing = [...names]
        .filter(name =>
            definition.summary
                .parameters.includes(name)
        )
        .sort();

    return createUnknownOrder(
        "CLRS_ASYMPTOTIC_CALL_ARGUMENT_MISSING",
        `Faltan argumentos relevantes para ${definition.summary.name}: ${missing.join(", ")}.`
    );
}

function costExpressionSymbols(
    expression,
    result = new Set(),
    bound = new Set()
) {
    if (expression == null) {
        return result;
    }

    if (Array.isArray(expression)) {
        expression.forEach(item =>
            costExpressionSymbols(
                item,
                result,
                bound
            )
        );
        return result;
    }

    if (typeof expression !== "object") {
        return result;
    }

    if (expression.kind === CostExpressionKind.SYMBOL) {
        if (!bound.has(expression.name)) {
            result.add(expression.name);
        }

        return result;
    }

    if (
        expression.kind ===
        CostExpressionKind.SUMMATION
    ) {
        costExpressionSymbols(
            expression.lower,
            result,
            bound
        );
        costExpressionSymbols(
            expression.upper,
            result,
            bound
        );
        const termBound = new Set(bound);
        termBound.add(expression.index);
        costExpressionSymbols(
            expression.term,
            result,
            termBound
        );
        return result;
    }

    Object.values(expression).forEach(value =>
        costExpressionSymbols(
            value,
            result,
            bound
        )
    );

    return result;
}

function measureCostExpression(measure) {
    if (measure?.kind === "joint") {
        const sizes = measure.names.map(name => Cost.symbol(name));
        return measure.aggregation === "min" ? Cost.minimum(sizes) : Cost.sum(sizes);
    }
    if (measure?.kind === "growth") {
        return indexGrowthExpression(measure);
    }

    const affine =
        measure?.affine;

    if (affine == null) {
        return Cost.unknown(
            "recurrence measure unavailable"
        );
    }

    const terms = [];

    if (affine.constant !== 0) {
        terms.push(
            Cost.constant(
                affine.constant
            )
        );
    }

    for (
        const [name, coefficient]
        of Object.entries(
            affine.coefficients
        )
    ) {
        const array = lengthArray(name);
        const symbol =
            array == null
                ? Cost.symbol(name)
                : Cost.call(S.LENGTH, [Cost.symbol(array)]);

        terms.push(
            coefficient === 1
                ? symbol
                : Cost.product([
                    Cost.constant(
                        coefficient
                    ),
                    symbol
                ])
        );
    }

    if (terms.length === 0) {
        return Cost.constant(0);
    }

    return terms.length === 1
        ? terms[0]
        : Cost.sum(terms);
}

export function buildOrderReplacements(
    classifier,
    definition,
    instantiation,
    callerContext,
    measureOverride = null,
    abstractOrder = null,
    provenanceBuilder = null,
    provenanceRecord = null
) {
    const replacements =
        new Map();
    const bindings =
        instantiation.bindings;
    const bindingByName = new Map(
        bindings.map(binding => [
            binding.name,
            binding.expression
        ])
    );
    const missing = new Set(
        instantiation.missing
    );
    // Longitud(?) no es una dimensión nueva: si una medida exigida por el
    // resumen perdió su argumento (p. ej. una fila mutable), no se conoce.
    const unresolved = new Set(bindings.filter(binding =>
        binding.expression?.kind === CostExpressionKind.UNKNOWN
    ).map(binding => binding.name));
    const required = new Set(
        asymptoticOrderVariables(
            abstractOrder
        )
    );
    const requiredParameters =
        new Set();
    const measure =
        measureOverride ??
        definition
            .recurrenceDefinition
            ?.measure ??
        null;

    if (
        measure != null &&
        required.has(MEASURE_NAME)
    ) {
        const abstractMeasure =
            measureCostExpression(
                measure
            );

        for (
            const parameter
            of costExpressionSymbols(
                abstractMeasure
            )
        ) {
            if (
                definition.summary
                    .parameters.includes(
                        parameter
                    )
            ) {
                requiredParameters.add(
                    parameter
                );
            }
        }

        replacements.set(
            MEASURE_NAME,
            expressionUsesAnySymbol(
                abstractMeasure,
                missing
            )
                ? missingArgumentOrder(
                    definition,
                    missing
                )
                : classifier.classify(
                    substituteCostExpression(
                        abstractMeasure,
                        bindings
                    ),
                    callerContext
                )
        );
    }

    // Medidas de segmento del llamado (`q - p`): su orden es el de la
    // diferencia de los argumentos.
    for (const name of required) {
        const ends = name.split(" - ");

        if (
            replacements.has(name) ||
            ends.length !== 2 ||
            !ends.every(end =>
                definition.summary.parameters.includes(end)
            )
        ) {
            continue;
        }

        ends.forEach(end => requiredParameters.add(end));

        const [high, low] = ends.map(end => bindingByName.get(end));

        replacements.set(
            name,
            high == null || low == null
                ? missingArgumentOrder(
                    definition,
                    new Set(ends)
                )
                : classifier.classify(
                    Cost.difference(high, low),
                    callerContext
                )
        );
    }

    for (const name of required) {
        if (
            replacements.has(name) ||
            !definition.summary
                .parameters.includes(name)
        ) {
            continue;
        }

        const expression =
            bindingByName.get(name);

        requiredParameters.add(name);

        replacements.set(
            name,
            expression == null
                ? missingArgumentOrder(
                    definition,
                    new Set([name])
                )
                : classifier.classify(
                    expression,
                    callerContext
                )
        );
    }

    for (
        const entry
        of definition.sizeNormalizer
            .entries()
    ) {
        if (
            !required.has(
                entry.alias
            ) ||
            replacements.has(
                entry.alias
            )
        ) {
            continue;
        }

        for (
            const parameter
            of costExpressionSymbols(
                entry.expression
            )
        ) {
            if (
                definition.summary
                    .parameters.includes(
                        parameter
                    )
            ) {
                requiredParameters.add(
                    parameter
                );
            }
        }

        let replacement;
        if (expressionUsesAnySymbol(entry.expression, missing)) {
            replacement = missingArgumentOrder(definition, missing);
        } else if (expressionUsesAnySymbol(entry.expression, unresolved)) {
            replacement = createUnknownOrder("CLRS_ASYMPTOTIC_UNKNOWN_COST",
                `No se demostró la medida de un argumento de ${definition.summary.name}.`);
        } else {
            replacement = classifier.classify(substituteCostExpression(entry.expression, bindings), callerContext);
        }
        replacements.set(entry.alias, replacement);
    }

    provenanceBuilder?.transfer(
        provenanceRecord,
        {
            orderVariables:
                [...required].sort(),
            requiredParameters:
                [...requiredParameters]
                    .sort(),
            ignoredParameters:
                definition.summary
                    .parameters.filter(
                        parameter =>
                            !requiredParameters
                                .has(parameter)
                    ),
            ignoredMissing:
                instantiation.missing
                    .filter(parameter =>
                        !requiredParameters
                            .has(parameter)
                    ),
            replacements
        }
    );

    return replacements;
}

export function firstUnknownReplacement(replacements) {
    for (const replacement of replacements.values()) {
        if (!replacement.known) {
            return replacement;
        }
    }

    return null;
}
