import { createAsymptoticAnalysis } from "./AsymptoticAnalysis.js";
import { analyzeAsymptoticConditions } from "./AsymptoticCondition.js";
import { createUnknownOrder, orderDominates, orderKey, withOrderMetadata } from "./AsymptoticOrder.js";
import { createScenarioAsymptoticAnalysis } from "../scenario/index.js";
import { recursiveBestUnknown } from "./RecursiveCostPolicy.js";
import { attachNodeAnalysis, attachNodeScenarioAnalysis } from "./CostAnalysisMetadata.js";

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
    const bestExpression =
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
            node.recurrenceScenarioProfile
                ?.best?.forcedAtScale === true
                ? "exact"
                : cost.confidence.best
    };
    const bounded = boundByWitnesses({
        classifier,
        node,
        contexts,
        bestAnalysis: syntacticBestAnalysis,
        worstAnalysis,
        confidence: scenarioConfidence
    });

    // Recursión: una entrada testigo cuya recurrencia alcanza el orden del
    // peor caso lo vuelve ajustado.
    if (
        bounded.confidence.worst !== "exact" &&
        worstAnalysis?.order?.known === true &&
        (node.witnessWorstOrders ?? []).some(order =>
            orderKey(order) === orderKey(worstAnalysis.order)
        )
    ) {
        bounded.confidence = {
            ...bounded.confidence,
            worst: "exact"
        };
        bounded.rules = { ...bounded.rules, worst: "witness-recurrence" };
        bounded.evidence = [
            ...bounded.evidence,
            `Con una entrada testigo la recursión cuesta ${worstAnalysis.notation}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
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
            withOrderMetadata(node.recursiveBestLower, {
                boundKind: "lower"
            })
        );
        bounded.confidence = {
            ...bounded.confidence,
            best: "lower-bound"
        };
        bounded.rules = { ...bounded.rules, best: "variable-split" };
        bounded.evidence = [
            ...bounded.evidence,
            `Con cualquier pivote, toda ejecución cuesta al menos ${bounded.bestAnalysis.notation.replace(/^O/u, "Ω")}.`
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
    const enclosed = encloseWorstCase(
        bestAnalysis,
        worstAnalysis,
        bounded.confidence
    );
    const rules = {
        best: bounded.rules.best ?? recurrenceRule(bestRecurrence),
        worst:
            enclosed.confidence.worst === "exact" &&
            bounded.confidence.worst !== "exact"
                ? "enclosure"
                : bounded.rules.worst ??
                    recurrenceRule(node.recurrenceAnalysis)
    };

    return createScenarioAsymptoticAnalysis({
        best: bestAnalysis,
        worst: worstAnalysis,
        confidence: enclosed.confidence,
        witnesses: bounded.witnesses,
        rules,
        assumptions:
            cost.assumptions,
        evidence: [
            ...cost.evidence,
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
        rules: { best: null, worst: null }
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
        contexts.best,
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
                `Toda ejecución cuesta al menos ${universal.notation} y una entrada testigo no cuesta más: el mejor caso es ${bestAnalysis.notation.replace(/^O/u, "Θ")}.`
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
            `Toda ejecución cuesta al menos ${universal.notation}; no se demostró una cota superior del mejor caso.`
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
                    ? `Toda ejecución cuesta al menos ${worstAnalysis.notation}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
                    : `Con ${witness.oracle.label} la ejecución cuesta al menos ${worstAnalysis.notation}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
            );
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
        rules
    };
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

    for (const oracle of oracles.slice(1)) {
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
        unresolvedOrderSymbols(
            resolvedOrder,
            context?.allowedSymbols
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

    const symbols = new Set();

    for (const term of order.terms ?? []) {
        Object.keys(term.polynomial ?? {})
            .forEach(name =>
                symbols.add(name)
            );
        Object.keys(term.logarithmic ?? {})
            .forEach(name =>
                symbols.add(name)
            );

        for (const factor of term.specialFactors ?? []) {
            if (factor.variable != null) {
                symbols.add(factor.variable);
            }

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
            node
                .simplifiedCostExpression,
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
}
