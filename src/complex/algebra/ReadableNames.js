import { CostExpressionKind } from "./CostExpression.js";
import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";
import { costParts, mapCostParts } from "./CostExpressionParts.js";
import { freshIndex } from "./CostExpressionSymbols.js";
import { describeExitId, isExitValue } from "./ExitValue.js";
import { memoizeByIdentity } from "./IdentityMemo.js";
import { turnVariable, withoutInternalMark } from "./InternalNameMark.js";

/**
 * Cómo se escribe lo que sólo existe en el análisis, para que una fórmula se lea
 * con los nombres del programa:
 *
 * - la vuelta de un ciclo sobre `i` es `i'`;
 * - un valor acotado (ver `ExitValue.js`) es `⟨PARTICION⟩` si lo devolvió una
 *   llamada e `⟨i⟩` si es el de una variable al salir de un ciclo. Dos momentos del
 *   mismo nombre llevan cada uno su línea: `⟨i⟩_5` y `⟨i⟩_9`.
 *
 * Las expresiones que se muestran juntas se pasan juntas: así cada nombre dice lo
 * mismo en todas.
 *
 * @param {...(object|null|undefined)} expressions
 * @returns {ReadableNames}
 *
 * @typedef {{ text: string, name: string, returned: boolean, line: number, low: object, high: object }} BoundedValue
 * @typedef {{
 *   read: (expression: object) => object,
 *   turns: readonly { text: string, variable: string }[],
 *   values: readonly BoundedValue[]
 * }} ReadableNames
 */
export function readableNames(...expressions) {
    const shown = expressions.filter(expression => expression != null);
    const internal = new Set(shown.flatMap(expression => [...internalNames(expression)]));

    if (internal.size === 0) {
        return UNCHANGED;
    }

    const values = boundedValues(shown);
    const names = new Map(values.map(value => [value.id, value.text]));
    /** @type {{ text: string, variable: string }[]} */
    const turns = [];

    for (const name of internal) {
        const variable = turnVariable(name);

        if (variable != null) {
            // El mismo nombre que tiene suelta, salvo que aquí ya signifique otra cosa.
            const text = freshIndex(
                withoutInternalMark(name).slice(0, -1), ...shown, ...turns.map(turn => Cost.symbol(turn.text))
            );

            turns.push({ text, variable });
            names.set(name, text);
        }
    }

    const read = expression => {
        if (isExitValue(expression)) {
            const text = names.get(expression.args[0].name);

            return text == null ? expression : Cost.symbol(text);
        }

        if (expression.kind === CostExpressionKind.SYMBOL) {
            return names.has(expression.name) ? Cost.symbol(names.get(expression.name)) : expression;
        }

        const mapped = mapCostParts(expression, read);

        return mapped.kind === CostExpressionKind.SUMMATION && names.has(mapped.index)
            ? Cost.summation(names.get(mapped.index), mapped.lower, mapped.upper, mapped.term, mapped.step)
            : mapped;
    };

    return Object.freeze({ read, turns, values });
}

/** @type {ReadonlySet<string>} */
const NO_NAMES = new Set();
/** @type {ReadableNames} */
const UNCHANGED = Object.freeze({ read: expression => expression, turns: [], values: [] });

/**
 * Identificadores de valores acotados y vueltas de ciclo. No se debe modificar.
 *
 * @type {(expression: object) => ReadonlySet<string>}
 */
const internalNames = memoizeByIdentity(expression => {
    const own = isExitValue(expression) ? expression.args[0].name : expression.name ?? expression.index;
    const names = costParts(expression).map(internalNames).filter(({ size }) => size > 0);

    if (typeof own === "string" && (isExitValue(expression) || turnVariable(own) != null)) {
        names.push(new Set([own]));
    }

    return names.length < 2 ? names[0] ?? NO_NAMES : new Set(names.flatMap(set => [...set]));
});

function boundedValues(expressions) {
    const found = new Map();
    const visit = expression => {
        if (isExitValue(expression)) {
            const [{ name: id }, low, high] = expression.args;
            const origin = describeExitId(id);

            if (origin != null && !found.has(id)) {
                found.set(id, { id, ...origin, low, high });
            }
        }

        costParts(expression).forEach(visit);
    };

    expressions.forEach(visit);

    const values = [...found.values()];

    return values.map(({ column, ...value }) => {
        const moments = values.filter(other => other.name === value.name);
        const inLine = moments.filter(other => other.line === value.line);
        const moment = moments.length === 1
            ? ""
            : inLine.length === 1 ? `_${value.line}` : `_${value.line}:${column}`;

        return { ...value, text: `⟨${value.name}⟩${moment}` };
    });
}
