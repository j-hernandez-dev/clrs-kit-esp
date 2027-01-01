import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { substituteCostExpression } from "./algebra/CostExpressionSubstitution.js";
import { expressionSymbols } from "./algebra/CostExpressionSymbols.js";
import { CostExpressionKind } from "./algebra/CostExpression.js";
import { calledFunctionName, programPoint, readValueName, receivingFunction, unknownValueName } from "./algebra/InternalNameMark.js";
import { evaluatedCalls } from "./ir/ExpressionEvaluation.js";
import { COST_UNIT } from "./algebra/CostUnit.js";
import { LENGTH_VALUE } from "./LibraryCallContracts.js";
import { StandardFunctionName as S } from "../standard-library/LibraryNames.js";
import { costNameOf } from "./algebra/CostName.js";
import { readBehind } from "./memory/MemoryExplanations.js";
import { MemoryName } from "./memory/MemoryNames.js";
import { withRecurrenceCallMetadata } from "./algebra/RecurrenceCallMetadata.js";

function buildCallCostExpression(statement, context) {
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

    return withRecurrenceCallMetadata(
        Cost.call(
            costNameOf(functionName),
            buildCallArguments(context, statement, recurrenceMetadata)
        ),
        recurrenceMetadata
    );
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
        // No se sabe cuánto vale lo que se lee con un puntero, pero la función recibe un solo valor.
        const readValue = () => {
            const text = readBehind(argument, statement, context.definitionsOf);

            return text === null ? null : Cost.symbol(readValueName(text, programPoint(argument)));
        };

        if (argument.identifier?.name === MemoryName.CONTENTS) { return readValue(); }
        const resolved = resolvedArguments?.[index] ?? context.callArgumentResolver.resolve(argument);
        const gui = context.guiCostAnalysis?.argumentValue?.(statement, index, resolved);
        if (gui && gui !== resolved) return gui;
        const { size = null, bound = null, changed = false } = sizes?.[index] ?? {};
        if (bound) return Cost.call(LENGTH_VALUE, [bound]);
        if (changed) {
            return size == null
                ? withUnknownValues(resolved, programPoint(argument))
                : Cost.call(LENGTH_VALUE, [size]);
        }
        if (size && (size.kind === "constant" || resolved.kind === "unknown" ||
            (resolved.kind === "call" && ([S.COPY, S.REVERSE, S.SORT, S.SUBSTRING].includes(calledFunctionName(resolved.name)) ||
                receivingFunction(calledFunctionName(resolved.name)) === S.MAP)))) {
            return Cost.call(LENGTH_VALUE, [size]);
        }
        return resolved.kind === CostExpressionKind.UNKNOWN ? readValue() ?? resolved : resolved;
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
    return evaluatedCalls(statement, context.knownTruth)
        // Escribir con un puntero no cuesta más que asignar una variable.
        .filter(({ node }) => node.identifier.name !== MemoryName.WRITE)
        .map(({ node, guards }) => ({
            node,
            expression: buildCallCostExpression(node, context),
            // Con un arreglo que mide como mucho algo, la llamada cuesta como mucho eso.
            contract: context.library?.get(node) ?? (context.argumentSizes?.get(node)?.some(({ bound }) => bound)
                ? { low: COST_UNIT, high: buildCallCostExpression(node, context) } : undefined),
            guards
        }));
}

// El oráculo sin testigo acota todas las entradas. Cada testigo conserva
// sus propias decisiones, también en prefijos de ramas y cabeceras de ciclo.
/** Lo que cuesta lo que añade el análisis. */
export const NO_COST = Object.freeze({
    low: Cost.constant(0), high: Cost.constant(0), at: () => ({ low: Cost.constant(0), high: Cost.constant(0) })
});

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
