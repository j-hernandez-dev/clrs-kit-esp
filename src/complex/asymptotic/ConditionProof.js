import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { AsymptoticConditionKind, createAsymptoticCondition } from "./AsymptoticCondition.js";

/** Prueba de una condición a partir de los hechos conocidos, por la forma de la expresión. */

export function proveCondition(kind, expression, context) {
    const simplified =
        simplifyCostExpression(expression);

    if (
        simplified.kind ===
        CostExpressionKind.CONSTANT
    ) {
        return proveConstantCondition(
            kind,
            simplified.value
        );
    }

    if (
        simplified.kind ===
        CostExpressionKind.SYMBOL
    ) {
        return proveSymbolCondition(
            kind,
            simplified,
            context
        );
    }

    switch (simplified.kind) {
        case CostExpressionKind.GROUP:
            return proveCondition(
                kind,
                simplified.expression,
                context
            );
        case CostExpressionKind.SUM:
            return proveSumCondition(
                kind,
                simplified.terms,
                context
            );
        case CostExpressionKind.PRODUCT:
            return proveProductCondition(
                kind,
                simplified.factors,
                context
            );
        case CostExpressionKind.QUOTIENT:
            return proveQuotientCondition(
                kind,
                simplified,
                context
            );
        case CostExpressionKind.POWER:
            return provePowerCondition(
                kind,
                simplified,
                context
            );
        case CostExpressionKind.FACTORIAL:
            return kind ===
                AsymptoticConditionKind.NON_NEGATIVE;
        case CostExpressionKind.MAXIMUM:
            return proveMaximumCondition(
                kind,
                simplified.expressions,
                context
            );
        case CostExpressionKind.MINIMUM:
            return simplified.expressions.every(item =>
                proveCondition(kind, item, context)
            );
        case CostExpressionKind.CALL:
            return proveCallCondition(
                kind,
                simplified,
                context
            );
        default:
            return false;
    }
}

function proveConstantCondition(kind, value) {
    switch (kind) {
        case AsymptoticConditionKind.POSITIVE:
            return value > 0;
        case AsymptoticConditionKind.NON_NEGATIVE:
            return value >= 0;
        case AsymptoticConditionKind.NON_ZERO:
            return value !== 0;
        case AsymptoticConditionKind.GREATER_THAN_ONE:
            return value > 1;
        case AsymptoticConditionKind.INTEGRAL:
            return Number.isInteger(value);
        default:
            return false;
    }
}

function proveSymbolCondition(kind, expression, context) {
    if (
        context.boundIndices?.has(
            expression.name
        ) &&
        [
            AsymptoticConditionKind.POSITIVE,
            AsymptoticConditionKind.NON_NEGATIVE,
            AsymptoticConditionKind.NON_ZERO,
            AsymptoticConditionKind.GREATER_THAN_ONE,
            AsymptoticConditionKind.INTEGRAL
        ].includes(kind) ||
        context.nonNegativeIndices?.has(expression.name) &&
        [
            AsymptoticConditionKind.NON_NEGATIVE,
            AsymptoticConditionKind.INTEGRAL
        ].includes(kind)
    ) {
        return true;
    }

    const own =
        createAsymptoticCondition(
            kind,
            expression
        );

    if (context.explicit.has(own.key)) {
        return true;
    }

    if (
        context.resolvingSymbols.has(
            expression.name
        )
    ) {
        return false;
    }

    const replacement =
        context.resolveSymbol?.(
            expression.name
        ) ?? null;

    if (replacement == null) {
        return false;
    }

    context.resolvingSymbols.add(expression.name);

    try {
        return proveCondition(
            kind,
            replacement,
            context
        );
    } finally {
        context.resolvingSymbols.delete(
            expression.name
        );
    }
}

export function summationConditionContext(expression, context) {
    const lower = simplifyCostExpression(
        expression.lower
    );

    if (
        lower.kind !== CostExpressionKind.CONSTANT ||
        !Number.isInteger(lower.value) ||
        lower.value < 0 ||
        !Number.isInteger(expression.step)
    ) {
        return context;
    }

    // Un índice que empieza en 0 no es negativo; desde 1 es además positivo.
    const known = lower.value === 0 ? "nonNegativeIndices" : "boundIndices";

    return {
        ...context,
        [known]: new Set([
            ...(context[known] ?? []),
            expression.index
        ])
    };
}

function proveSumCondition(kind, terms, context) {
    if (kind === AsymptoticConditionKind.NON_NEGATIVE) {
        return terms.every(term =>
            proveCondition(kind, term, context)
        );
    }

    // Positivo, y por tanto distinto de cero, si ningún término resta.
    const strongest = kind === AsymptoticConditionKind.NON_ZERO
        ? AsymptoticConditionKind.POSITIVE
        : kind;

    if (
        strongest === AsymptoticConditionKind.POSITIVE ||
        strongest === AsymptoticConditionKind.GREATER_THAN_ONE
    ) {
        return terms.some(term =>
            proveCondition(strongest, term, context)
        ) && terms.every(term =>
            proveCondition(
                AsymptoticConditionKind.NON_NEGATIVE,
                term,
                context
            )
        );
    }

    return false;
}

function proveProductCondition(kind, factors, context) {
    if (kind === AsymptoticConditionKind.INTEGRAL) {
        return factors.every(factor =>
            proveCondition(kind, factor, context)
        );
    }

    if (kind === AsymptoticConditionKind.NON_NEGATIVE) {
        return factors.every(factor =>
            proveCondition(kind, factor, context)
        );
    }

    if (
        kind === AsymptoticConditionKind.POSITIVE ||
        kind === AsymptoticConditionKind.NON_ZERO
    ) {
        return factors.every(factor =>
            proveCondition(kind, factor, context)
        );
    }

    if (kind === AsymptoticConditionKind.GREATER_THAN_ONE) {
        return false;
    }

    return false;
}

function proveQuotientCondition(kind, expression, context) {
    if (kind === AsymptoticConditionKind.INTEGRAL) {
        return false;
    }

    if (kind === AsymptoticConditionKind.NON_ZERO) {
        return proveCondition(
            AsymptoticConditionKind.NON_ZERO,
            expression.numerator,
            context
        ) && proveCondition(
            AsymptoticConditionKind.NON_ZERO,
            expression.denominator,
            context
        );
    }

    if (kind === AsymptoticConditionKind.GREATER_THAN_ONE) {
        return false;
    }

    return proveCondition(
        kind,
        expression.numerator,
        context
    ) && proveCondition(
        AsymptoticConditionKind.POSITIVE,
        expression.denominator,
        context
    );
}

function provePowerCondition(kind, expression, context) {
    const exponent =
        simplifyCostExpression(
            expression.exponent
        );

    if (
        exponent.kind !==
        CostExpressionKind.CONSTANT
    ) {
        // `2^i` es positivo para cualquier exponente.
        return [
            AsymptoticConditionKind.POSITIVE,
            AsymptoticConditionKind.NON_NEGATIVE,
            AsymptoticConditionKind.NON_ZERO
        ].includes(kind) && proveCondition(
            AsymptoticConditionKind.POSITIVE,
            expression.base,
            context
        );
    }

    if (kind === AsymptoticConditionKind.NON_NEGATIVE) {
        return exponent.value % 2 === 0 ||
            proveCondition(
                AsymptoticConditionKind.NON_NEGATIVE,
                expression.base,
                context
            );
    }

    if (
        kind === AsymptoticConditionKind.POSITIVE ||
        kind === AsymptoticConditionKind.NON_ZERO
    ) {
        return proveCondition(
            AsymptoticConditionKind.POSITIVE,
            expression.base,
            context
        ) || (
            Number.isInteger(exponent.value) &&
            proveCondition(
                AsymptoticConditionKind.NON_ZERO,
                expression.base,
                context
            )
        );
    }

    return false;
}

function proveMaximumCondition(kind, expressions, context) {
    if (
        kind === AsymptoticConditionKind.NON_NEGATIVE ||
        kind === AsymptoticConditionKind.POSITIVE ||
        kind === AsymptoticConditionKind.GREATER_THAN_ONE
    ) {
        return expressions.some(expression =>
            proveCondition(kind, expression, context)
        );
    }

    return false;
}

function proveCallCondition(kind, expression, context) {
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

    if (effect?.kind === StandardLibrarySymbolicEffect.SIZE) {
        return (
            kind === AsymptoticConditionKind.NON_NEGATIVE ||
            kind === AsymptoticConditionKind.INTEGRAL
        );
    }

    if (effect?.kind === StandardLibrarySymbolicEffect.ABSOLUTE) {
        return kind ===
            AsymptoticConditionKind.NON_NEGATIVE;
    }

    if (
        effect?.kind === StandardLibrarySymbolicEffect.ROUNDING &&
        argument != null
    ) {
        if (kind === AsymptoticConditionKind.INTEGRAL) {
            return true;
        }
        // `Techo(x)` es al menos 1 si `x` es positivo.
        if (kind === AsymptoticConditionKind.POSITIVE && effect.direction === "ceiling") {
            return proveCondition(kind, argument, context);
        }

        return kind ===
            AsymptoticConditionKind.NON_NEGATIVE &&
            proveCondition(
                AsymptoticConditionKind.NON_NEGATIVE,
                argument,
                context
            );
    }

    if (
        effect?.kind === StandardLibrarySymbolicEffect.ROOT &&
        argument != null
    ) {
        return proveCondition(
            kind === AsymptoticConditionKind.GREATER_THAN_ONE
                ? AsymptoticConditionKind.GREATER_THAN_ONE
                : AsymptoticConditionKind.NON_NEGATIVE,
            argument,
            context
        );
    }

    if (
        effect?.kind === StandardLibrarySymbolicEffect.EXTREMUM &&
        expression.args.length > 0
    ) {
        return effect.operation === "maximum"
            ? proveMaximumCondition(
                kind,
                expression.args,
                context
            )
            : expression.args.every(item =>
                proveCondition(kind, item, context)
            );
    }

    return false;
}
