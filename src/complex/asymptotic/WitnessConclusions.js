import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { orderKey, sumOrders, variableOrder, withOrderMetadata } from "./AsymptoticOrder.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import { createAnalysis, isRecursiveNode, isTightOrder } from "./NodeAnalysis.js";

/** Lo que las entradas testigo demuestran del mejor y del peor caso de una función. */

/** Certeza, testigo y piso del mejor caso de una recursión (ver RecursionWitnesses.js). */
export function describeBestOfLevels({ classifier, node, context, best, bounded }) {
    const { order, lower, oracle, analysis } = node.bestByLevels;
    const reached = order.boundKind === "tight";
    const anyInput = oracle.id === NO_WITNESS;
    const notation = best.notation;
    const every = lower == null
        ? null
        : createAnalysis(classifier, node.bestScenarioCost.simplified, context, node.location,
            withMeasureNameOf(node, lower));

    bounded.confidence = { ...bounded.confidence, best: reached ? "exact" : "upper-bound" };
    bounded.witnesses.best = anyInput ? null : describeWitness(oracle);
    bounded.rules = {
        ...bounded.rules,
        best: !anyInput
            ? analysis == null ? "witness-bounds" : "witness-recurrence"
            : reached ? "input-independent" : bounded.rules.best
    };
    bounded.floor = every;

    if (reached && !anyInput) {
        bounded.evidence = [
            ...bounded.evidence,
            `Con ${oracle.label}, ${analysis == null
                ? "la función termina sin volver a llamarse"
                : "ningún nivel de la recursión cuesta más"}. Toda ejecución cuesta al menos ` +
            `${notation.replace(/^O/u, "Ω")}: el mejor caso es ${notation.replace(/^O/u, "Θ")}.`
        ];
    }
}

/** El solucionador llama siempre igual a la medida; la función puede mostrarla con otro nombre. */
export function withMeasureNameOf(node, order) {
    return node.measureName == null || node.measureName === MEASURE_NAME
        ? order
        : composeAsymptoticOrder(order, new Map([
            [MEASURE_NAME, variableOrder(node.measureName)]
        ]));
}

/**
 * Cotas por entradas testigo (ver `scenario/ExecutionBounds.js`), sólo para
 * funciones no recursivas:
 *
 * - el mejor caso ya es la entrada testigo más barata (cota superior); es
 *   ajustado cuando coincide con la cota inferior de toda ejecución. Si no
 *   tiene un orden conocido, se comunica esa cota inferior (Ω);
 * - el peor caso es ajustado cuando el costo mínimo de alguna entrada testigo
 *   alcanza su cota superior: esa entrada demuestra la cota inferior.
 */
export function boundByWitnesses({
    classifier,
    node,
    contexts,
    bestAnalysis,
    worstAnalysis,
    confidence
}) {
    const unchanged = {
        bestAnalysis,
        confidence,
        evidence: [],
        witnesses: { best: null, worst: null },
        rules: { best: null, worst: null },
        floor: null
    };
    const oracles = node.executionOracles;
    const bounds = node.executionBounds;

    if (
        node.type !== "FunctionDeclaration" ||
        oracles == null ||
        bounds == null ||
        contexts.lower == null ||
        isRecursiveNode(node)
    ) {
        return unchanged;
    }

    const lowers = oracles.map(oracle => ({
        oracle,
        analysis: createAnalysis(
            classifier,
            bounds[oracle.id].low,
            contexts.lower,
            node.location
        )
    }));
    const universal = lowers[0].analysis;
    const next = { ...confidence };
    const evidence = [];
    const witnesses = { best: null, worst: null };
    const rules = { best: null, worst: null };
    // Si la cota superior de toda ejecución tiene el mismo orden que la
    // inferior, el costo no depende de la entrada: no hay un testigo que
    // nombrar.
    const everyExecution = createAnalysis(
        classifier,
        bounds[oracles[0].id].high,
        contexts.worst,
        node.location
    );
    const inputIndependent =
        universal.order?.known === true &&
        universal.boundKind === "tight" &&
        everyExecution.order?.known === true &&
        everyExecution.boundKind === "tight" &&
        orderKey(universal.order) === orderKey(everyExecution.order);
    let best = bestAnalysis;

    if (
        bestAnalysis?.order?.known === true &&
        (
            bestAnalysis.boundKind === "tight" ||
            bestAnalysis.boundKind === "upper"
        )
    ) {
        // El mejor caso acotado es, por construcción, una cota superior
        // (el mínimo entre entradas testigo); basta que la cota inferior de
        // toda ejecución alcance su orden.
        const upper = withTightBound(bestAnalysis);

        // La entrada testigo más barata: la que realiza el mejor caso.
        witnesses.best = inputIndependent
            ? null
            : cheapestWitness({
                classifier,
                oracles,
                bounds,
                context: contexts.best,
                location: node.location,
                order: bestAnalysis.order
            });
        rules.best = inputIndependent
            ? "input-independent"
            : "witness-bounds";

        if (boundsMeet(universal, upper)) {
            best = upper;
            next.best = "exact";
            evidence.push(
                `Toda ejecución cuesta al menos ${universal.notation.replace(/^O/u, "Ω")} y una entrada testigo no cuesta más: el mejor caso es ${bestAnalysis.notation.replace(/^O/u, "Θ")}.`
            );
        } else {
            next.best = "upper-bound";
        }
    } else if (
        bestAnalysis?.order?.known !== true &&
        universal.order?.known === true &&
        universal.boundKind === "tight" &&
        universal.order.terms.some(term =>
            Object.keys(term.polynomial ?? {}).length > 0 ||
            Object.keys(term.logarithmic ?? {}).length > 0 ||
            (term.specialFactors?.length ?? 0) > 0
        )
    ) {
        best = createAnalysis(
            classifier,
            bounds[oracles[0].id].low,
            contexts.lower,
            node.location,
            withOrderMetadata(universal.order, {
                boundKind: "lower"
            })
        );
        next.best = "lower-bound";
        rules.best = "universal-lower";
        evidence.push(
            `Toda ejecución cuesta al menos ${universal.notation.replace(/^O/u, "Ω")}; no se demostró una cota superior del mejor caso.`
        );
    }

    if (
        next.worst !== "exact" &&
        worstAnalysis?.order?.known === true &&
        worstAnalysis.boundKind === "tight"
    ) {
        const witness = lowers.find(item =>
            boundsMeet(item.analysis, worstAnalysis)
        );

        if (witness != null) {
            next.worst = "exact";

            if (witness.oracle.id === oracles[0].id) {
                rules.worst = "universal-lower";
            } else {
                rules.worst = "witness-bounds";
                witnesses.worst = describeWitness(witness.oracle);
            }

            evidence.push(
                witness.oracle.id === oracles[0].id
                    ? `Toda ejecución cuesta al menos ${worstAnalysis.notation.replace(/^O/u, "Ω")}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
                    : `Con ${witness.oracle.label} la ejecución cuesta al menos ${worstAnalysis.notation.replace(/^O/u, "Ω")}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
            );
        } else if (worstAnalysis.order.terms.length > 1) {
            // Para cada vector de tamaños basta una familia finita de
            // entradas realizables: max(T₁,…,Tₖ) ≥ (T₁+…+Tₖ)/k.
            // Un camino sintáctico o una hipótesis extra no son testigos.
            const realized = lowers.slice(1)
                .map(item => item.analysis)
                .filter(analysis => isTightOrder(analysis) && !analysis.assumptions?.length);
            if (realized.length > 1 && orderKey(sumOrders(realized.map(item => item.order))) ===
                orderKey(worstAnalysis.order)) {
                next.worst = "exact";
                rules.worst = "witness-bounds";
                const orders = [...new Set(realized.map(item => item.notation))];
                evidence.push(
                    `Las entradas testigo aportan cotas inferiores de órdenes ${orders.join(", ")}. ` +
                    `Su máximo alcanza el orden de la suma: ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
                );
            }
        }
    }

    if (
        inputIndependent &&
        worstAnalysis?.order?.known === true &&
        orderKey(worstAnalysis.order) === orderKey(universal.order)
    ) {
        rules.worst = "input-independent";
        witnesses.worst = null;
    }

    return {
        bestAnalysis: best,
        confidence: next,
        evidence,
        witnesses,
        rules,
        floor: isTightOrder(universal) ? universal : null
    };
}

export function describeWitness(oracle) {
    return Object.freeze({
        id: oracle.id,
        label: oracle.label
    });
}

/**
 * Primera entrada testigo cuya cota superior tiene el orden del mejor caso.
 */
export function cheapestWitness({
    classifier,
    oracles,
    bounds,
    context,
    location,
    order
}) {
    const target = orderKey(order);

    for (const oracle of oracles.filter(({ id }) => id !== NO_WITNESS)) {
        const analysis = createAnalysis(
            classifier,
            bounds[oracle.id].high,
            context,
            location
        );

        if (
            analysis.order?.known === true &&
            orderKey(analysis.order) === target
        ) {
            return describeWitness(oracle);
        }
    }

    return null;
}

function withTightBound(analysis) {
    return analysis.boundKind === "tight"
        ? analysis
        : Object.freeze({
            ...analysis,
            order: withOrderMetadata(analysis.order, {
                boundKind: "tight"
            }),
            boundKind: "tight",
            tight: true
        });
}

/**
 * La cota inferior alcanza el orden de la cota superior: ambos son órdenes
 * completos del mismo término y la inferior no requiere condiciones que la
 * superior no declare.
 */
function boundsMeet(lower, upper) {
    if (
        lower?.order?.known !== true ||
        upper?.order?.known !== true ||
        lower.boundKind !== "tight" ||
        upper.boundKind !== "tight" ||
        orderKey(lower.order) !== orderKey(upper.order)
    ) {
        return false;
    }

    const upperConditions = new Set(upper.assumptions ?? []);

    return (lower.assumptions ?? []).every(condition =>
        upperConditions.has(condition)
    );
}

export const NO_WITNESS = "none";
