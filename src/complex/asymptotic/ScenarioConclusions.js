import { CostExpressionKind } from "../algebra/CostExpression.js";
import { calledNames, mapCostParts } from "../algebra/CostExpressionParts.js";
import { functionOfCost, isCostName } from "../algebra/CostName.js";
import { COST_UNIT } from "../algebra/CostUnit.js";
import { orderDominates, orderKey, withOrderMetadata } from "./AsymptoticOrder.js";
import { createAnalysis } from "./NodeAnalysis.js";

/** Ajustes del mejor y del peor caso de una función: por quienes llama y entre sí. */

const PROVEN_BY_BOUNDS = new Set(["input-independent", "witness-bounds", "universal-lower"]);

/**
 * Una función que llama a otra hereda la certeza del llamado. Su costo se
 * compone con el orden del mejor o del peor caso del llamado, pero ese orden
 * puede ser sólo una cota: G con una rama imposible tiene peor caso O(n), no
 * Θ(n). Si quien llama lo afirmara exacto (`retornar G(A)`), afirmaría Θ(n)
 * para un costo Θ(1).
 *
 * Cuando el escenario de quien llama es exacto y alguna llamada (fuera de su
 * propia recursión) va a una función cuyo escenario no es exacto, se vuelve
 * a clasificar el costo con esas llamadas reemplazadas por una constante
 * (toda llamada cuesta al menos eso). Si el orden no cambia, esas llamadas
 * no lo determinan y el escenario sigue exacto. Si cambia, queda con la
 * certeza del llamado: cota inferior si todos los llamados inciertos sólo
 * tienen cota inferior, superior en otro caso.
 */
export function boundByCallees({ classifier, node, contexts, confidence, provenBy }) {
    const unchanged = {
        confidence,
        evidence: [],
        rules: { best: null, worst: null }
    };
    const summary = node.functionCostSummary ?? null;
    const callees = contexts.callees ?? null;

    if (
        node.type !== "FunctionDeclaration" ||
        summary == null ||
        callees == null
    ) {
        return unchanged;
    }

    const ownComponent = callees.component(summary.name);
    const next = { ...confidence };
    const evidence = [];
    const rules = { best: null, worst: null };

    for (const scenario of ["worst", "best"]) {
        // Un piso y un techo que coinciden salen de los pisos y los techos de los
        // llamados, no de la certeza de sus casos extremos.
        if (confidence[scenario] !== "exact" || PROVEN_BY_BOUNDS.has(provenBy[scenario])) {
            continue;
        }

        const cost = equationRight(summary[scenario]);
        const uncertain = new Map();
        const own = new Set();

        for (const name of [...calledNames(cost)].filter(isCostName)) {
            const callee = callees.node(name);

            if (callee == null) {
                continue;
            }

            if (callee === node || (ownComponent != null && callees.component(name) === ownComponent)) {
                own.add(name);
                continue;
            }

            const kind = node.untransferredCallees?.[scenario].has(name)
                ? "upper-bound"
                : callee.scenarioAsymptoticAnalysis?.confidence?.[scenario] ??
                    "unknown";

            if (kind !== "exact") {
                uncertain.set(name, kind);
            }
        }

        if (uncertain.size === 0) {
            continue;
        }

        // En una recursión se compara el trabajo de un nivel: la llamada propia
        // ya incluye el de los auxiliares.
        const expression = replaceCalls(cost, own);
        const context = contexts[scenario];
        const full = createAnalysis(classifier, expression, context, node.location);
        const reduced = createAnalysis(
            classifier,
            replaceCalls(expression, new Set(uncertain.keys())),
            context,
            node.location
        );

        if (
            full.order?.known === true &&
            reduced.order?.known === true &&
            orderKey(full.order) === orderKey(reduced.order)
        ) {
            continue;
        }

        const kinds = new Set(uncertain.values());
        const weaker =
            kinds.size === 1 && kinds.has("lower-bound")
                ? "lower-bound"
                : "upper-bound";
        const names = [...uncertain.keys()]
            .map(functionOfCost)
            .join(", ");

        next[scenario] = weaker;
        rules[scenario] = "callee-bound";
        evidence.push(
            `El ${scenario === "worst" ? "peor" : "mejor"} caso depende de ${names}, cuyo ${scenario === "worst" ? "peor" : "mejor"} caso sólo tiene cota ${weaker === "lower-bound" ? "inferior" : "superior"}: el de esta función también.`
        );
    }

    return { confidence: next, evidence, rules };
}

function equationRight(expression) {
    return (
        expression?.kind === CostExpressionKind.EQUATION ||
        expression?.kind === CostExpressionKind.RECURRENCE
    )
        ? expression.right
        : expression;
}

function replaceCalls(expression, names) {
    return expression.kind === CostExpressionKind.CALL && names.has(expression.name)
        ? COST_UNIT
        : mapCostParts(expression, part => replaceCalls(part, names));
}

/**
 * El mejor caso nunca cuesta más que el peor: si su cota superior es más
 * holgada que la del peor caso, se usa la del peor caso.
 */
export function isConstantOrder(analysis) {
    return analysis?.order?.known === true &&
        (analysis.boundKind === "upper" || analysis.boundKind === "tight") &&
        analysis.order.terms.every(term =>
            Object.keys(term.polynomial ?? {}).length === 0 &&
            Object.keys(term.logarithmic ?? {}).length === 0 &&
            (term.specialFactors?.length ?? 0) === 0
        );
}

export function capBestByWorst(bestAnalysis, worstAnalysis) {
    if (
        bestAnalysis?.order?.known !== true ||
        worstAnalysis?.order?.known !== true ||
        bestAnalysis.boundKind !== "upper" ||
        (worstAnalysis.boundKind !== "upper" &&
            worstAnalysis.boundKind !== "tight") ||
        !orderDominates(bestAnalysis.order, worstAnalysis.order) ||
        orderDominates(worstAnalysis.order, bestAnalysis.order)
    ) {
        return bestAnalysis;
    }

    return Object.freeze({
        ...worstAnalysis,
        order: withOrderMetadata(worstAnalysis.order, {
            boundKind: "upper"
        }),
        boundKind: "upper",
        tight: false
    });
}

/**
 * El mejor caso nunca supera al peor caso con el mismo tamaño de entrada. Si
 * el mejor caso es Θ(f) demostrado y el peor caso es O(f), el peor caso queda
 * encerrado: también es Θ(f), aunque su propia clasificación sólo diera un techo.
 * La cota inferior no puede depender de condiciones que el peor caso no declare.
 */
export function encloseWorstCase(
    bestAnalysis,
    worstAnalysis,
    confidence
) {
    const unchanged = {
        worst: worstAnalysis,
        confidence,
        evidence: []
    };
    const isTight = confidence.worst === "exact" && worstAnalysis?.boundKind === "tight";

    if (
        isTight ||
        confidence.best !== "exact" ||
        confidence.worst === "lower-bound" ||
        bestAnalysis?.order?.known !== true ||
        worstAnalysis?.order?.known !== true ||
        bestAnalysis.boundKind !== "tight" ||
        !["tight", "upper"].includes(worstAnalysis.boundKind) ||
        orderKey(bestAnalysis.order) !==
            orderKey(worstAnalysis.order)
    ) {
        return unchanged;
    }

    const worstConditions = new Set(
        worstAnalysis.assumptions ?? []
    );

    if (
        !(bestAnalysis.assumptions ?? []).every(
            condition =>
                worstConditions.has(condition)
        )
    ) {
        return unchanged;
    }

    return {
        worst: worstAnalysis.boundKind === "tight" ? worstAnalysis : Object.freeze({
            ...worstAnalysis,
            order: withOrderMetadata(worstAnalysis.order, { boundKind: "tight" }),
            boundKind: "tight",
            tight: true
        }),
        confidence: {
            ...confidence,
            worst: "exact"
        },
        evidence: [
            `El mejor caso es ${bestAnalysis.notation.replace(/^O/u, "Θ")} y el peor caso no puede ser menor; como el peor caso es ${worstAnalysis.notation}, ambos tienen el mismo orden ajustado.`
        ]
    };
}
