import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { sumCostAlongTrajectory } from "./TrajectorySummation.js";
import { projectRowHelpers } from "./RowHelperWork.js";
import { PointMoment, programPoint, unknownValueName } from "../algebra/InternalNameMark.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { namesWrittenByLoop } from "../iteration/LoopControlVariables.js";

// Transforma evidencia de trayectoria en costo; la falta de una cota no se convierte en trabajo constante.
export function aggregateLoopIterations(
    loop,
    iterations,
    bodyCost,
    iterationAnalysis,
    semanticSummaries,
    functions
) {
    const transition =
        iterationAnalysis?.transition;
    const iterationWork = withoutIterationValues(
        projectRowHelpers(bodyCost, functions),
        loop,
        transition?.variable
    );
    const trajectory =
        iterationAnalysis?.trajectory;
    const update = transition?.update;
    const dependsOnTrajectory =
        transition?.variable != null &&
        containsCostSymbol(
            iterationWork,
            transition.variable,
            semanticSummaries
        );
    const trajectorySum =
        dependsOnTrajectory
            ? sumCostAlongTrajectory({
                trajectory,
                term: iterationWork
            })
            : null;

    if (trajectorySum != null) {
        return trajectorySum.expression;
    }

    const preservesBoundIndex =
        transition?.start?.kind ===
            "constant" &&
        transition.start.value !== 0;
    const supportsSummation =
        iterationAnalysis?.boundKind ===
            "tight" &&
        transition?.start?.kind ===
            "constant" &&
        update?.progression ===
            "additive" &&
        update.amount === 1 &&
        dependsOnTrajectory &&
        (
            transition.condition.operator === "<" ||
            transition.condition.operator === "<="
        );

    if (!supportsSummation) {
        if (
            dependsOnTrajectory
        ) {
            return Cost.unknown(
                "El trabajo depende de una trayectoria de la variable de control que todavía no se ha sumado de forma segura."
            );
        }

        return Cost.product([
            iterations,
            Cost.group(iterationWork)
        ]);
    }

    const upper =
        transition.condition.operator === "<"
            ? Cost.difference(
                transition.bound,
                Cost.constant(1)
            )
            : transition.bound;
    const summation = Cost.summation(
        transition.variable,
        transition.start,
        upper,
        iterationWork
    );
    const closed = simplifyCostExpression(
        summation
    );

    return closed.kind === "summation"
        ? preservesBoundIndex
            ? summation
            : Cost.product([
                iterations,
                Cost.group(iterationWork)
            ])
        : closed;
}

/**
 * El costo del cuerpo se mide en una vuelta, y el nombre de una variable que el
 * ciclo escribe designa ahí su valor en esa vuelta. La suma sólo sigue a la de
 * control: las demás cambian de una vuelta a otra y fuera del ciclo su nombre
 * no significa lo mismo, tampoco el de otro ciclo que lo reutilice.
 */
function withoutIterationValues(expression, loop, control) {
    const written = namesWrittenByLoop(loop);
    const values = [...expressionSymbols(expression)].filter(name =>
        name !== control && written.has(name)
    );

    return values.length === 0
        ? expression
        : substituteCostExpression(
            expression,
            new Map(values.map(name => [
                name,
                Cost.symbol(unknownValueName(name, programPoint(loop, PointMoment.ITERATION)))
            ])),
            { canonical: false }
        );
}

function containsCostSymbol(
    expression,
    name,
    semanticSummaries = null
) {
    if (
        expression?.kind === "symbol" &&
        expression.name === name
    ) {
        return true;
    }

    if (
        expression == null ||
        typeof expression !== "object"
    ) {
        return false;
    }

    if (
        expression.kind === "call" &&
        expression.name?.startsWith("T") &&
        semanticSummaries
            ?.get(
                expression.name.slice(1)
            )
            ?.transparent === true
    ) {
        return false;
    }

    return Object.entries(expression)
        .some(([key, value]) => {
            if (key === "kind" || key === "name") {
                return false;
            }

            return Array.isArray(value)
                ? value.some(item =>
                    containsCostSymbol(
                        item,
                        name,
                        semanticSummaries
                    )
                )
                : containsCostSymbol(
                    value,
                    name,
                    semanticSummaries
                );
        });
}
