import { createAsymptoticAnalysis } from "./AsymptoticAnalysis.js";
import { analyzeAsymptoticConditions } from "./AsymptoticCondition.js";
import { createUnknownOrder, orderDominates, orderKey, sumOrders, variableOrder, withOrderMetadata, asymptoticOrderVariables } from "./AsymptoticOrder.js";
import { createScenarioAsymptoticAnalysis } from "../scenario/index.js";
import { recursiveBestUnknown } from "./RecursiveCostPolicy.js";
import { attachNodeAnalysis, attachNodeScenarioAnalysis } from "./CostAnalysisMetadata.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { ROW_WIDTH } from "../algebra/StructuralSize.js";
import { costExpressionName } from "../algebra/CostExpressionFormatter.js";
import { freeSymbols } from "./SummationClosedForm.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import { COST_UNIT } from "../algebra/CostUnit.js";

function analyzeNodeScenarios(
    classifier,
    node,
    contexts,
    worstAnalysis,
    rootBestOrder = null
) {
    const bestContext = contexts.best;
    const cost =
        node.scenarioCost;
    const aggregate = node.amortized;
    const bestExpression =
        (aggregate?.kind === "amortized-work" ? aggregate.high : null) ??
        node.bestScenarioCost
            ?.simplified ??
        node.functionCostSummary
            ?.best ??
        cost.simplifiedBest;
    const syntacticBestAnalysis = createAnalysis(classifier,
        bestExpression,
        bestContext,
        node.location,
        rootBestOrder ??
            (isRecursiveNode(node)
                ? recursiveBestUnknown(
                    node.functionCostSummary
                        ?.name ??
                    "la función"
                )
                : null)
    );
    const bestRecurrence =
        node.bestRecurrenceAnalysis ??
        null;
    const scenarioConfidence = {
        ...cost.confidence,
        best:
            bestRecurrence?.tight === true &&
            (node.recurrenceScenarioProfile?.best?.forcedAtScale === true ||
                bestRecurrence.method === "conserved-split")
                ? "exact"
                : cost.confidence.best
    };
    if (aggregate) {
        const confidence = aggregate.tight ? "exact" : "upper-bound";
        if (worstAnalysis.order?.known) scenarioConfidence.worst = confidence;
        if (syntacticBestAnalysis.order?.known) scenarioConfidence.best = confidence;
    }
    const pair = node.recurrenceScenarioProfile?.euclidean;
    if ((pair || node.recurrenceScenarioProfile?.enumeration) &&
        node.recurrenceAnalysis?.tight && worstAnalysis.order?.known) {
        scenarioConfidence.worst = "exact";
    }
    const bounded = boundByWitnesses({
        classifier,
        node,
        contexts,
        bestAnalysis: syntacticBestAnalysis,
        worstAnalysis,
        confidence: scenarioConfidence
    });

    // Una recursión con una entrada que sale sin volver a llamarse tiene en ella
    // su mejor caso.
    if (
        isRecursiveNode(node) &&
        node.bestByLevels == null &&
        node.executionBounds != null &&
        syntacticBestAnalysis.order?.known === true
    ) {
        bounded.witnesses.best = cheapestWitness({
            classifier,
            oracles: node.earlyExitOracles ?? [],
            bounds: node.executionBounds,
            context: bestContext,
            location: node.location,
            order: syntacticBestAnalysis.order
        });
    }

    if (node.bestByLevels != null && syntacticBestAnalysis.order?.known === true) {
        describeBestOfLevels({ classifier, node, context: bestContext, best: syntacticBestAnalysis, bounded });
    }

    if (pair) {
        bounded.witnesses.best = describeWitness({ id: "divisible", label: pair.cheap });
        bounded.witnesses.worst = describeWitness({ id: "successive-remainders", label: pair.costly });
        bounded.evidence.push(pair.cheap, pair.costly);
    }

    // Recursión: una entrada testigo cuya recurrencia alcanza el orden del
    // peor caso lo vuelve ajustado.
    if (
        bounded.confidence.worst !== "exact" &&
        worstAnalysis?.order?.known === true &&
        (node.witnessWorstOrders ?? []).some(order =>
            orderKey(withMeasureNameOf(node, order)) === orderKey(worstAnalysis.order)
        )
    ) {
        bounded.confidence = {
            ...bounded.confidence,
            worst: "exact"
        };
        bounded.rules = { ...bounded.rules, worst: "witness-recurrence" };
        bounded.evidence = [
            ...bounded.evidence,
            `Con una entrada testigo la recursión cuesta al menos ${worstAnalysis.notation.replace(/^O/u, "Ω")}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
        ];
    }
    // Recursión con pivote libre: toda ejecución cuesta al menos el orden
    // del reparto equilibrado; es una cota inferior del mejor caso.
    if (
        bounded.bestAnalysis?.order?.known !== true &&
        node.recursiveBestLower?.known === true
    ) {
        bounded.bestAnalysis = createAnalysis(
            classifier,
            bestExpression,
            bestContext,
            node.location,
            withOrderMetadata(withMeasureNameOf(node, node.recursiveBestLower), {
                boundKind: "lower"
            })
        );
        bounded.confidence = {
            ...bounded.confidence,
            best: "lower-bound"
        };
        const mixed = node.recurrenceAnalysis?.method === "mixed-envelope";
        bounded.rules = { ...bounded.rules, best: mixed ? "mixed-envelope" : "variable-split" };
        bounded.evidence = [
            ...bounded.evidence,
            `${mixed ? "Con cualquier combinación de ramas" : "Con cualquier pivote"}, toda ejecución cuesta al menos ${bounded.bestAnalysis.notation.replace(/^O/u, "Ω")}.`
        ];
    }

    const bestAnalysis = capBestByWorst(
        bounded.bestAnalysis,
        worstAnalysis
    );

    if (bestAnalysis !== bounded.bestAnalysis) {
        bounded.rules = { ...bounded.rules, best: "capped-by-worst" };
    }

    // Un mejor caso O(1) es Θ(1): toda ejecución cuesta al menos una
    // constante.
    if (
        isConstantOrder(bestAnalysis) &&
        bounded.confidence.best !== "exact"
    ) {
        bounded.confidence = {
            ...bounded.confidence,
            best: "exact"
        };
        bounded.rules = {
            ...bounded.rules,
            best: bounded.rules.best ?? "constant"
        };
    }
    const enclosure = encloseWorstCase(
        bestAnalysis,
        worstAnalysis,
        bounded.confidence
    );
    const inherited = boundByCallees({
        classifier,
        node,
        contexts,
        confidence: enclosure.confidence
    });
    const enclosed = {
        confidence: inherited.confidence,
        evidence: [...enclosure.evidence, ...inherited.evidence]
    };
    const rules = {
        best:
            inherited.rules.best ??
            bounded.rules.best ??
            recurrenceRule(bestRecurrence),
        worst:
            inherited.rules.worst ??
            (
                enclosed.confidence.worst === "exact" &&
                bounded.confidence.worst !== "exact"
                    ? "enclosure"
                    : bounded.rules.worst ??
                        recurrenceRule(node.recurrenceAnalysis)
            )
    };

    if (aggregate) {
        for (const key of ["best", "worst"]) {
            if (!rules[key] || ["input-independent", "universal-lower"].includes(rules[key])) {
                rules[key] = aggregate.rules?.length === 1 && aggregate.rules[0] === "prime-multiples"
                    ? "prime-multiples" : "amortized-work";
            }
        }
    }
    return createScenarioAsymptoticAnalysis({
        best: bestAnalysis,
        worst: worstAnalysis,
        confidence: enclosed.confidence,
        witnesses: bounded.witnesses,
        rules,
        floor: bounded.floor,
        assumptions:
            cost.assumptions,
        evidence: [
            ...cost.evidence,
            ...(aggregate?.evidence ?? []),
            ...(node
                .recurrenceScenarioProfile
                ?.evidence ?? []),
            ...bounded.evidence,
            ...enclosed.evidence
        ],
        location:
            node.location
    });
}

/** Certeza, testigo y piso del mejor caso de una recursión (ver RecursionWitnesses.js). */
function describeBestOfLevels({ classifier, node, context, best, bounded }) {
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
function withMeasureNameOf(node, order) {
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
function boundByWitnesses({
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
function boundByCallees({ classifier, node, contexts, confidence }) {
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
        if (confidence[scenario] !== "exact") {
            continue;
        }

        const cost = equationRight(summary[scenario]);
        const uncertain = new Map();
        const own = new Set();

        for (const name of userCallNames(cost)) {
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
            .map(name => name.replace(/^T/u, ""))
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

function userCallNames(expression, names = new Set()) {
    if (expression == null || typeof expression !== "object") {
        return names;
    }

    if (Array.isArray(expression)) {
        expression.forEach(item => userCallNames(item, names));
        return names;
    }

    if (expression.kind === CostExpressionKind.CALL && /^T/u.test(expression.name)) {
        names.add(expression.name);
    }

    for (const [key, value] of Object.entries(expression)) {
        if (key !== "kind") {
            userCallNames(value, names);
        }
    }

    return names;
}

function replaceCalls(expression, names) {
    if (expression == null || typeof expression !== "object") {
        return expression;
    }

    if (Array.isArray(expression)) {
        return expression.map(item => replaceCalls(item, names));
    }

    if (expression.kind === CostExpressionKind.CALL && names.has(expression.name)) {
        return COST_UNIT;
    }

    if (typeof expression.kind !== "string") {
        return expression;
    }

    return Object.fromEntries(
        Object.entries(expression).map(([key, value]) => [
            key,
            value != null && typeof value === "object"
                ? replaceCalls(value, names)
                : value
        ])
    );
}

/**
 * La regla de una recurrencia es su método de solución (teorema maestro,
 * raíz característica, pivote libre…).
 */
function recurrenceRule(analysis) {
    return typeof analysis?.method === "string"
        ? `recurrence:${analysis.method}`
        : null;
}

function describeWitness(oracle) {
    return Object.freeze({
        id: oracle.id,
        label: oracle.label
    });
}

/**
 * Primera entrada testigo cuya cota superior tiene el orden del mejor caso.
 */
function cheapestWitness({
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

/**
 * El mejor caso nunca cuesta más que el peor: si su cota superior es más
 * holgada que la del peor caso, se usa la del peor caso.
 */
function isConstantOrder(analysis) {
    return analysis?.order?.known === true &&
        (analysis.boundKind === "upper" || analysis.boundKind === "tight") &&
        analysis.order.terms.every(term =>
            Object.keys(term.polynomial ?? {}).length === 0 &&
            Object.keys(term.logarithmic ?? {}).length === 0 &&
            (term.specialFactors?.length ?? 0) === 0
        );
}

function capBestByWorst(bestAnalysis, worstAnalysis) {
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

/**
 * El mejor caso nunca supera al peor caso con el mismo tamaño de entrada. Si
 * el mejor caso es Θ(f) demostrado y el peor caso es O(f), el peor caso queda
 * encerrado: también es Θ(f). La regla sólo fortalece la conclusión cuando
 * ambas clasificaciones son órdenes completos del mismo término y la cota
 * inferior no depende de condiciones que el peor caso no declare.
 */
function encloseWorstCase(
    bestAnalysis,
    worstAnalysis,
    confidence
) {
    const unchanged = {
        confidence,
        evidence: []
    };

    if (
        confidence.best !== "exact" ||
        confidence.worst !== "upper-bound" ||
        bestAnalysis?.order?.known !== true ||
        worstAnalysis?.order?.known !== true ||
        bestAnalysis.boundKind !== "tight" ||
        worstAnalysis.boundKind !== "tight" ||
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
        confidence: {
            ...confidence,
            worst: "exact"
        },
        evidence: [
            `El mejor caso es ${bestAnalysis.notation.replace(/^O/u, "Θ")} y el peor caso no puede ser menor; como el peor caso es ${worstAnalysis.notation}, ambos tienen el mismo orden ajustado.`
        ]
    };
}

function createAnalysis(
    classifier,
    expression,
    context,
    location,
    order = null
) {
    const resolvedOrder =
        order ??
        classifier.classify(
            expression,
            context
        );
    const safeOrder =
        unresolvedLocalSymbols(
            unresolvedOrderSymbols(
                resolvedOrder,
                context?.allowedSymbols
            ),
            expression,
            context
        );
    const conditions =
        analyzeAsymptoticConditions(
            expression,
            {
                ...context,
                classifyAtScale: item =>
                    classifier.classify(item, context)
            }
        );

    return createAsymptoticAnalysis(
        safeOrder,
        location,
        {
            conditions:
                conditions.conditions
        }
    );
}

/**
 * Un costo que depende de una variable local sin valor conocido (`leer k`,
 * `k = A[0]`) no se expresa con las entradas de la función, aunque la
 * variable tenga un nombre de medida (n, m, k…). El orden no vale: ni
 * siquiera si esa variable queda dominada (n + log k no es O(n) si k puede
 * ser cualquier valor).
 */
function unresolvedLocalSymbols(order, expression, context) {
    if (
        order?.known !== true ||
        !(context?.allowedSymbols instanceof Set) ||
        !(context?.localSymbols instanceof Set) ||
        context.localSymbols.size === 0
    ) {
        return order;
    }

    // Los argumentos de llamadas a funciones del usuario los resuelve la
    // resolución de llamadas (con las alternativas de cada camino); si no
    // pudo, el orden nombra la variable o es desconocido.
    // Una variable del orden cuenta sólo si la expresión la usa: la `n` de
    // O(n) puede ser el alias de Longitud(A), no la local `n = Longitud(A)`.
    const free = freeSymbols(expression);
    const mentioned = new Set(
        asymptoticOrderVariables(order).filter(name => free.has(name))
    );
    const locals = [
        ...new Set([
            ...freeSymbols(withoutUserCalls(expression)),
            ...mentioned
        ])
    ].filter(name =>
        context.localSymbols.has(name) &&
        (
            mentioned.has(name) ||
            (context.resolveSymbol?.(name) ?? null) == null
        )
    );

    return locals.length === 0
        ? order
        : createUnknownOrder(
            "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
            `El costo depende de ${locals.join(", ")}: una variable local cuyo valor no se relaciona con las entradas de la función.`
        );
}



/**
 * La expresión sin las llamadas a funciones del usuario (TF(…)): sus
 * argumentos no son parte de la aritmética del costo.
 */
function withoutUserCalls(expression) {
    if (expression == null || typeof expression !== "object") {
        return expression;
    }

    if (Array.isArray(expression)) {
        return expression.map(withoutUserCalls);
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        getStandardLibraryDefinition(expression.name) == null
    ) {
        return Cost.constant(1);
    }

    return Object.fromEntries(
        Object.entries(expression).map(([key, value]) => [
            key,
            value != null && typeof value === "object"
                ? withoutUserCalls(value)
                : value
        ])
    );
}

function isRecursiveNode(node) {
    return Boolean(
        node?.functionCostSummary
            ?.directRecursion?.worst ||
        node?.functionCallComponent
            ?.mutual
    );
}

function unresolvedOrderSymbols(
    order,
    allowedSymbols
) {
    if (
        !order?.known ||
        !(allowedSymbols instanceof Set)
    ) {
        return order;
    }

    const symbols = new Set(asymptoticOrderVariables(order));

    for (const term of order.terms ?? []) {
        for (const factor of term.specialFactors ?? []) {

            const exponentSymbol =
                symbolFromExpressionKey(
                    factor.exponentKey
                );

            if (exponentSymbol != null) {
                symbols.add(exponentSymbol);
            }
        }
    }

    const unresolved = [...symbols]
        .filter(name =>
            !segmentSymbols(name).every(symbol =>
                allowedSymbols.has(symbol)
            )
        )
        .sort();

    return unresolved.length === 0
        ? order
        : createUnknownOrder(
            "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
            `El orden conserva símbolos locales sin una relación demostrada con las entradas: ${unresolved.join(", ")}.`
        );
}

/**
 * Símbolos de una medida: el propio nombre o, en una medida de segmento
 * (`r - p`), los dos extremos.
 */
function segmentSymbols(name) {
    const parts = name.split(" - ");

    return parts.length === 2 ? parts : [name];
}

function symbolFromExpressionKey(key) {
    if (typeof key !== "string") {
        return null;
    }

    try {
        const expression = JSON.parse(key);

        return expression?.kind === "symbol"
            ? expression.name ?? null
            : null;
    } catch {
        return null;
    }
}

export function classifyCostTree(
    classifier,
    node,
    contexts,
    records,
    rootOrder = null,
    scenarioRecords = [],
    rootBestOrder = null
) {
    const existing =
        node.asymptoticAnalysis ??
        null;
    const analysis =
        existing ??
        createAnalysis(classifier,
            node.amortized?.high ?? node.simplifiedCostExpression,
            contexts.worst,
            node.location,
            rootOrder
        );

    attachNodeAnalysis(
        node,
        analysis
    );
    const scenarioAnalysis =
        analyzeNodeScenarios(classifier,
            node,
            contexts,
            analysis,
            rootBestOrder
        );

    attachNodeScenarioAnalysis(
        node,
        scenarioAnalysis
    );
    records.push({
        node,
        analysis
    });
    scenarioRecords.push({
        node,
        analysis:
            scenarioAnalysis
    });

    for (
        const instruction
        of node.instructions ?? []
    ) {
        classifyCostTree(classifier,
            instruction,
            contexts,
            records,
            null,
            scenarioRecords,
            null
        );
    }

    if (node.type === "FunctionDeclaration") {
        attachLineOrders(classifier, node, contexts);
    }
}

const NO_WITNESS = "none";
const CONTROL_TYPES = new Set([
    "IfStatement",
    "ElseIfStatement",
    "ElseStatement",
    "WhileStatement",
    "ForStatement"
]);

/**
 * Orden de crecimiento del costo de cada instrucción de una función, en su
 * mejor y su peor ejecución. Lo muestra el costo en línea de las estructuras
 * de control.
 *
 * Las cotas de toda ejecución (`executionBounds.none`) encierran el costo de
 * la línea. El extremo inferior es el mejor caso (Θ) si alguna entrada
 * testigo lo alcanza; si no, sólo es un piso (Ω). El superior es el peor
 * caso (Θ) si alguna entrada testigo no cuesta menos; si no, sólo un techo
 * (O). Los órdenes se expresan con los símbolos de la propia línea (Θ(j) para
 * un ciclo dentro de `para j`): el contexto no los sustituye por sus cotas.
 *
 * Una misma instrucción puede aparecer varias veces en el árbol: al
 * normalizar los retornos tempranos de una recursión, lo que sigue a
 * `si … retornar` se copia en las ramas que no retornan. Las copias comparten
 * la ubicación de su instrucción y se combinan: mínimo de los pisos y máximo
 * de los techos.
 */
function attachLineOrders(classifier, functionNode, contexts) {
    const oracles = functionNode.executionOracles;

    if (!Array.isArray(oracles) || contexts.worst == null) {
        return;
    }

    const groups = new Map();
    const collect = nodes => {
        for (const node of nodes ?? []) {
            const bounds = node.executionBounds?.[NO_WITNESS];

            if (
                bounds != null &&
                node.location != null &&
                node.implicit !== true &&
                CONTROL_TYPES.has(node.type)
            ) {
                const key = sourceKey(node);
                const group = groups.get(key) ?? [];

                group.push(node);
                groups.set(key, group);
            }

            collect(node.instructions);
        }
    };
    const context = {
        ...contexts.worst,
        allowedSymbols: null,
        resolveSymbol: () => null
    };
    const cache = new Map();
    const classify = expression => {
        const key = costKey(expression);

        if (!cache.has(key)) {
            cache.set(
                key,
                createAnalysis(
                    classifier,
                    simplifyCostExpression(
                        withSizeAliases(expression, context)
                    ),
                    context,
                    functionNode.location
                )
            );
        }

        return cache.get(key);
    };

    collect(functionNode.instructions);

    for (const group of groups.values()) {
        const lows = group.map(node => node.executionBounds[NO_WITNESS].low);
        const highs = group.map(node => node.executionBounds[NO_WITNESS].high);
        const low = combine(lows, Cost.minimum);
        const high = combine(highs, Cost.maximum);
        const uniform = costKey(low) === costKey(high);
        const lowAnalysis = classify(low);
        const highAnalysis = uniform ? lowAnalysis : classify(high);
        // Piso y techo del mismo orden ajustado: toda ejecución lo tiene.
        const sameOrder =
            uniform ||
            (
                isTightOrder(lowAnalysis) &&
                isTightOrder(highAnalysis) &&
                orderKey(lowAnalysis.order) === orderKey(highAnalysis.order)
            );
        // Entrada testigo cuyo costo en la línea tiene el orden del extremo:
        // la cota alta de un testigo que llega al piso realiza el mejor
        // caso; la cota baja de uno que llega al techo, el peor.
        const witnessFor = (side, analysis) => {
            if (!isTightOrder(analysis)) {
                return null;
            }

            const target = orderKey(analysis.order);

            for (const oracle of oracles) {
                if (oracle.id === NO_WITNESS) {
                    continue;
                }

                const hit = group.some(node => {
                    const own = node.executionBounds[oracle.id];
                    const ownAnalysis =
                        own == null ? null : classify(own[side]);

                    return isTightOrder(ownAnalysis) &&
                        orderKey(ownAnalysis.order) === target;
                });

                if (hit) {
                    return Object.freeze({
                        id: oracle.id,
                        label: oracle.label
                    });
                }
            }

            return null;
        };
        const bestWitness =
            sameOrder ? null : witnessFor("high", lowAnalysis);
        const worstWitness =
            sameOrder ? null : witnessFor("low", highAnalysis);
        const orders = Object.freeze({
            low,
            high,
            copies: group.length,
            best: lineClaim({
                analysis: lowAnalysis,
                realized: sameOrder || bestWitness != null,
                side: "best",
                fallback: highAnalysis,
                witness: bestWitness
            }),
            worst: lineClaim({
                analysis: highAnalysis,
                realized: sameOrder || worstWitness != null,
                side: "worst",
                witness: worstWitness
            })
        });

        for (const node of group) {
            Object.defineProperty(node, "lineOrders", { value: orders });
        }
    }
}

function isTightOrder(analysis) {
    return analysis?.order?.known === true &&
        analysis.boundKind === "tight";
}

/**
 * `Longitud(A)` se escribe con su alias de tamaño (`n`), como en la conclusión
 * de la función. Así `max(0, Longitud(A) - 1 - i)` es el segmento `n - i`.
 */
function withSizeAliases(expression, context, local = true) {
    const map = node => withSizeAliases(node, context, local);

    switch (expression?.kind) {
        case CostExpressionKind.CALL: {
            // Ancho de la fila actual sólo para una ejecución de la línea.
            // Dentro de Σ cambia con i y no puede salir como un factor fijo.
            if (local && expression.name === ROW_WIDTH && expression.args[0]?.kind === "symbol" &&
                ["symbol", "difference"].includes(expression.args[1]?.kind)) {
                return Cost.symbol(costExpressionName(expression));
            }
            const effect =
                getStandardLibraryDefinition(expression.name)
                    ?.symbolicEffect ?? null;

            if (effect?.kind === StandardLibrarySymbolicEffect.SIZE) {
                const order = context.resolveSize?.(expression) ?? null;
                const names = Object.keys(order?.terms?.[0]?.polynomial ?? {});

                if (
                    order?.known === true &&
                    order.terms.length === 1 &&
                    names.length === 1 &&
                    order.terms[0].polynomial[names[0]] === 1
                ) {
                    return Cost.symbol(names[0]);
                }
            }

            return Cost.call(expression.name, expression.args.map(map));
        }
        case CostExpressionKind.SUM:
            return Cost.sum(expression.terms.map(map));
        case CostExpressionKind.PRODUCT:
            return Cost.product(expression.factors.map(map));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(map(expression.left), map(expression.right));
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(map(expression.numerator), map(expression.denominator));
        case CostExpressionKind.GROUP:
            return Cost.group(map(expression.expression));
        case CostExpressionKind.MAXIMUM:
            return Cost.maximum(expression.expressions.map(map));
        case CostExpressionKind.MINIMUM:
            return Cost.minimum(expression.expressions.map(map));
        case CostExpressionKind.POWER:
            return Cost.power(map(expression.base), map(expression.exponent));
        case CostExpressionKind.LOGARITHM:
            return Cost.logarithm(
                map(expression.argument),
                expression.base == null ? null : map(expression.base)
            );
        case CostExpressionKind.SUMMATION:
            return Cost.summation(
                expression.index,
                map(expression.lower),
                map(expression.upper),
                withSizeAliases(expression.term, context, false),
                expression.step
            );
        default:
            return expression;
    }
}

function sourceKey(node) {
    const location = node.location;

    return `${node.type}@${location.startLine}:${location.startColumn}`;
}

function combine(expressions, join) {
    const unique = new Map(
        expressions.map(expression => [costKey(expression), expression])
    );

    return unique.size === 1
        ? [...unique.values()][0]
        : join([...unique.values()]);
}

function costKey(expression) {
    return canonicalCostExpressionKey(simplifyCostExpression(expression));
}

/**
 * Afirmación sobre un extremo: Θ si el orden es ajustado y alguna entrada lo
 * alcanza; si no, Ω para el piso del mejor caso y O para el techo del peor.
 * Un piso sin orden ajustado no dice nada: el mejor caso tampoco supera el
 * techo, así que se informa ese O.
 */
function lineClaim({
    analysis,
    realized,
    side,
    fallback = null,
    witness = null
}) {
    const known = analysis?.order?.known === true;
    const tight = known && analysis.boundKind === "tight";

    if (side === "best" && !tight) {
        return fallback?.order?.known === true
            ? claimFrom(fallback, "O", null)
            : unknownClaim(analysis);
    }

    if (!known) {
        return unknownClaim(analysis);
    }

    const operator = tight && realized
        ? "Θ"
        : side === "best"
            ? "Ω"
            : "O";

    return claimFrom(analysis, operator, operator === "Θ" ? witness : null);
}

function claimFrom(analysis, operator, witness) {
    return Object.freeze({
        operator,
        notation: analysis.notation.replace(/^O/u, operator),
        conditions: Object.freeze([...(analysis.assumptions ?? [])]),
        code: null,
        witness
    });
}

function unknownClaim(analysis) {
    return Object.freeze({
        operator: null,
        notation: "?",
        conditions: Object.freeze([]),
        code: analysis?.code ?? null,
        witness: null
    });
}
