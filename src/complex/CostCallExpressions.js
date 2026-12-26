import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { substituteCostExpression } from "./algebra/CostExpressionSubstitution.js";
import { expressionSymbols } from "./algebra/CostExpressionSymbols.js";
import { programPoint, unknownValueName } from "./algebra/InternalNameMark.js";
import { attachRecurrenceCallMetadata } from "./recurrence/RecurrenceCallMetadata.js";
import { evaluatedCalls } from "./ir/ExpressionEvaluation.js";
import { LENGTH_VALUE } from "./LibraryCallContracts.js";
import { StandardFunctionName as S } from "../standard-library/LibraryNames.js";

export function buildCallCostExpression(statement, context) {
    const guiCost = context.guiCostAnalysis?.get(statement);
    if (guiCost) { return guiCost.expression; }
    const functionName =
        statement.identifier.name;
    const contract = context.library?.get(statement);
    if (contract) return contract.high;

    const recurrenceMetadata =
        context.recurrenceInputAnalysis
            ?.getCall(statement) ??
        null;
    const expression =
        Cost.call(
            "T" + functionName,
            buildCallArguments(
                context,
                statement,
                recurrenceMetadata
            )
        );

    if (recurrenceMetadata != null) {
        attachRecurrenceCallMetadata(
            expression,
            recurrenceMetadata
        );
    }

    return expression;
}

function buildCallArguments(
    context,
    statement,
    recurrenceMetadata
) {
    const argumentsList =
        statement.arguments ?? [];
    const resolvedArguments =
        recurrenceMetadata
            ?.arguments;

    const sizes = context.argumentSizes?.get(statement);
    return argumentsList.map((argument, index) => {
        const resolved = resolvedArguments?.[index] ?? context.callArgumentResolver.resolve(argument);
        const gui = context.guiCostAnalysis?.argumentValue?.(statement, index, resolved);
        if (gui && gui !== resolved) return gui;
        const { size = null, changed = false } = sizes?.[index] ?? {};
        if (changed) {
            return size == null
                ? withUnknownValues(resolved, programPoint(argument))
                : Cost.call(LENGTH_VALUE, [size]);
        }
        if (size && (size.kind === "constant" || resolved.kind === "unknown" ||
            (resolved.kind === "call" && [S.COPY, S.REVERSE, S.SORT, S.SUBSTRING].includes(resolved.name)))) {
            return Cost.call(LENGTH_VALUE, [size]);
        }
        return resolved;
    });
}

/** Los mismos datos cuando su longitud ya no es la de entrada ni se conoce. */
function withUnknownValues(expression, point) {
    return substituteCostExpression(
        expression,
        new Map([...expressionSymbols(expression)].map(name => [
            name,
            Cost.symbol(unknownValueName(name, point))
        ])),
        { canonical: false }
    );
}

export function callTerms(statement, context) {
    return evaluatedCalls(statement, context.knownTruth).map(({ node, guards }) => ({
        node,
        expression: buildCallCostExpression(node, context),
        contract: context.library?.get(node),
        guards
    }));
}

// El oráculo sin testigo acota todas las entradas. Cada testigo conserva
// sus propias decisiones, también en prefijos de ramas y cabeceras de ciclo.
export function expressionCost(base, terms, oracles) {
    function sum(parts) {
        if (base == null && parts.length === 1) return parts[0];
        return Cost.sum(base == null ? parts : [base, ...parts]);
    }

    if (terms.every(term => !term.guards.length && term.contract?.low === term.contract?.high)) {
        const cost = sum(terms.map(term => term.expression));
        return { low: cost, high: cost, at: () => ({ low: cost, high: cost }) };
    }

    const costs = new Map();
    for (const oracle of oracles) {
        const required = [];
        const possible = [];
        for (const { expression, guards, contract } of terms) {
            let active = true;
            for (const { condition, truth } of guards) {
                const value = oracle.evaluate(condition);
                if (value == null) active = null;
                else if (value !== truth) {
                    active = false;
                    break;
                }
            }
            if (active === false) continue;
            const bounds = contract?.at?.(oracle) ?? contract;
            if (active) required.push(bounds?.low ?? expression);
            possible.push(bounds?.high ?? expression);
        }
        const low = sum(required);
        const same = required.length === possible.length && required.every((term, i) => term === possible[i]);
        costs.set(oracle.id, { low, high: same ? low : sum(possible) });
    }
    return { ...costs.get(oracles[0].id), at: oracle => costs.get(oracle.id) };
}
