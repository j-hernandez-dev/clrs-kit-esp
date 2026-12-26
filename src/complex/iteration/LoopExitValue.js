import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { isUnknownValueName } from "../algebra/InternalNameMark.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import { IterationAnalysisKind, IterationProgression } from "./IterationAnalysis.js";
import { exitValueExpression } from "./RankingAnalysis.js";

/**
 * Valor de la variable de control al salir de un ciclo.
 *
 * Sin salir de la función, un ciclo sólo termina cuando su guarda deja de
 * cumplirse. Con `v < L` y pasos que suben:
 *
 * - si no entró, `v` conserva su valor inicial, que ya no es menor que `L`;
 * - si entró, la última vuelta empezó con `v < L` y la dejó entre `L` y lo que
 *   el paso hace con `L` (`L + 3`, `2·L`).
 *
 * Así que termina entre `max(inicio, L)` y `max(inicio, paso(L))`. Si baja, es
 * simétrico, con mínimos. De uno en uno y con enteros los dos extremos
 * coinciden y el valor es exacto. Cuando la guarda tiene más condiciones
 * (`v < L y A[v] != x`) el ciclo puede detenerse en cualquier vuelta: el
 * primer extremo es el valor inicial.
 *
 * @param {object|null} analysis Análisis del ciclo.
 * @returns {object|null} Expresión de costo, o `null` si no se acota.
 */
export function loopExitValue(analysis) {
    const transition = analysis?.transition ?? null;

    if (
        transition?.kind !== "loop-transition" ||
        analysis.kind === IterationAnalysisKind.UNKNOWN ||
        analysis.counting != null ||
        transition.relational != null
    ) {
        return null;
    }

    const { start, bound, condition: { operator } } = transition;
    const stopsEarlier = analysis.guard?.kind === "conjunction";

    if (operator === "!=") {
        return stopsEarlier ? null : bound;
    }

    const updates = analysis.updates.length > 0
        ? analysis.updates
        : [transition.update];
    const ascending = operator.startsWith("<");
    const strict = operator.length === 1;
    const farthest = (...values) => simplifyCostExpression(
        ascending ? Cost.maximum([start, ...values]) : Cost.minimum([start, ...values])
    );
    const unit = ascending ? 1 : -1;
    const exact =
        isInteger(start) &&
        isInteger(bound) &&
        updates.every(update =>
            update.progression === IterationProgression.ADDITIVE &&
            update.piecewise !== true &&
            update.amount === unit
        );
    const beyond = exact
        ? [strict ? bound : Cost.sum([bound, Cost.constant(unit)])]
        : updates.map(update => valueAfterBound(update, bound, { ascending, strict }));

    if (beyond.includes(null)) {
        return null;
    }

    const last = farthest(...beyond);

    if (exact && !stopsEarlier) {
        return last;
    }

    const first = stopsEarlier ? start : farthest(bound);
    const { startLine = 0, startColumn = 0 } = analysis.location ?? {};
    const id = `${transition.variable}@${startLine}:${startColumn}`;

    return ascending
        ? exitValueExpression(id, first, last)
        : exitValueExpression(id, last, first);
}

/**
 * Lo más lejos que queda la variable si la última vuelta empezó junto al
 * límite, o `null` si el paso no avanza en esa dirección.
 */
function valueAfterBound(update, bound, { ascending, strict }) {
    if (update?.piecewise === true || update?.relational === true) {
        return null;
    }

    const advances = change => ascending ? change > 0 : change < 0;

    switch (update?.progression) {
        case IterationProgression.ADDITIVE:
            return Number.isFinite(update.amount) && advances(update.amount)
                ? Cost.sum([bound, Cost.constant(update.amount)])
                : null;
        case IterationProgression.MULTIPLICATIVE: {
            const { factor } = update;

            if (!(factor > 0) || !advances(factor - 1)) {
                return null;
            }

            const limit = simplifyCostExpression(bound);

            // Entre enteros, `v > 1` deja `Piso(v / 2)` en 1 o más.
            if (!ascending && limit.kind === CostExpressionKind.CONSTANT && limit.value >= 0) {
                const smallest = strict ? Math.floor(limit.value) + 1 : Math.ceil(limit.value);

                return Cost.constant(Math.floor(smallest * factor));
            }

            const scaled = Cost.product([Cost.constant(factor), bound]);

            return ascending
                ? scaled
                : Cost.sum([scaled, Cost.constant(-1)]);
        }
        case IterationProgression.AFFINE:
            return update.scale > 0 && advances(update.scale - 1)
                ? Cost.sum([
                    Cost.product([Cost.constant(update.scale), bound]),
                    Cost.constant(update.offset + (ascending ? 0 : -1))
                ])
                : null;
        case IterationProgression.EXPONENTIAL:
            return ascending && Number.isFinite(update.degree)
                ? Cost.power(bound, Cost.constant(update.degree))
                : null;
        default:
            return null;
    }
}

/**
 * Los tamaños y las variables que cuentan son enteros; un cociente, una raíz o
 * un valor sin relación con la entrada pueden no serlo.
 */
function isInteger(expression) {
    const node = simplifyCostExpression(expression);

    switch (node.kind) {
        case CostExpressionKind.CONSTANT:
            return Number.isInteger(node.value);
        case CostExpressionKind.SYMBOL:
            return !isUnknownValueName(node.name);
        case CostExpressionKind.GROUP:
            return isInteger(node.expression);
        case CostExpressionKind.SUM:
            return node.terms.every(isInteger);
        case CostExpressionKind.DIFFERENCE:
            return isInteger(node.left) && isInteger(node.right);
        case CostExpressionKind.PRODUCT:
            return node.factors.every(isInteger);
        case CostExpressionKind.MAXIMUM:
        case CostExpressionKind.MINIMUM:
            return node.expressions.every(isInteger);
        case CostExpressionKind.CALL: {
            const effect = getStandardLibraryDefinition(node.name)?.symbolicEffect?.kind;

            return effect === StandardLibrarySymbolicEffect.SIZE ||
                effect === StandardLibrarySymbolicEffect.ROUNDING;
        }
        default:
            return false;
    }
}
