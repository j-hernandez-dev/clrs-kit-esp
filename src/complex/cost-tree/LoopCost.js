import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { someCostPart } from "../algebra/CostExpressionParts.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { BlockCostNode } from "../BlockCostNode.js";
import { createExecutionBounds, ExecutionExit, loopExecutionBounds } from "../scenario/ExecutionBounds.js";
import { exitsOnFirstIteration } from "../scenario/FirstIteration.js";
import { createScenarioCost, ScenarioCostConfidence } from "../scenario/index.js";
import { amortizedLoopWork } from "../summation/AmortizedLoopWork.js";
import { aggregateLoopIterations } from "../summation/LoopCostAggregation.js";
import { attach, attachExecutionBounds, describeLoopBounds } from "./CostNodeMetadata.js";
import { loopCounts } from "./LoopCounts.js";

/**
 * Nodo de costo de un `mientras` o un `para`: un bloque con el ciclo dentro.
 *
 * @param {object} visitor Análisis en curso (ver `CostAnalysisVisitor.js`).
 * @param {object} statement
 */
export function loopCost(visitor, statement) {
    const { factEnvironment, measures } = visitor;
    const isFor = statement.type === NodeTypes.FOR_STATEMENT;
    const before = visitor.factContext;
    const initializer = isFor ? visitor.buildInstructionExpression(statement.initializer) : null;

    // Los hechos propios de los testigos no sobreviven a las vueltas.
    visitor.oracleFacts = new Map();

    const entry = isFor
        ? before.assign(statement.initializer?.left, statement.initializer?.right)
        : before;
    const invariant = factEnvironment.loopHead(statement, entry);
    const condition = visitor.buildInstructionExpression(statement.condition, invariant);
    const increment = isFor ? visitor.buildInstructionExpression(statement.increment, invariant) : null;
    const contexts = {
        entry,
        invariant,
        first: factEnvironment.afterGuard(entry, statement.condition),
        lengths: measures.state.lengths
    };

    visitor.factContext = factEnvironment.afterGuard(invariant, statement.condition);
    measures.begin(statement, factEnvironment, visitor.factContext);

    const body = visitor.buildBlock(statement.body.statements);
    const analysis = visitor.finishLoop(statement, visitor.iterationAnalysis?.get(statement) ?? null);
    const iterations = analysis?.iterations ?? Cost.unknown();

    visitor.factContext = factEnvironment.loopExit(statement, invariant);

    // Costo del ciclo con esas vueltas; `pick` elige una cota de cada instrucción.
    const total = (count, bodyCost, pick) => {
        const repeat = cost => aggregateLoopIterations(
            statement,
            count,
            Cost.sum([cost, Cost.group(bodyCost)]),
            analysis,
            visitor.functionSemanticSummaryAnalysis,
            visitor.functions
        );

        return isFor
            ? Cost.sum([
                pick(initializer),
                Cost.product([
                    Cost.group(Cost.sum([count, Cost.constant(1)])),
                    Cost.group(pick(condition))
                ]),
                repeat(pick(increment))
            ])
            : Cost.sum([pick(condition), repeat(pick(condition))]);
    };
    const { scenarioCost } = body;
    const cost = createScenarioCost({
        best: total(iterations, scenarioCost.best, item => item.low),
        worst: total(iterations, scenarioCost.worst, item => item.high),
        assumptions: [...(analysis?.assumptions ?? []), ...scenarioCost.assumptions],
        evidence: [...(analysis?.trajectory?.evidence ?? []), ...scenarioCost.evidence],
        confidence: {
            best: loopConfidence(scenarioCost.confidence.best, analysis),
            worst: loopConfidence(scenarioCost.confidence.worst, analysis)
        }
    });
    const bounds = loopBounds(visitor, statement, analysis, body.executionBounds, contexts,
        (count, bodyCost, side, oracle) =>
            total(count, bodyWithin(count, bodyCost, side, analysis), item => item.at(oracle)[side])
    );
    const loop = new BlockCostNode(
        statement.type, statement.location, cost.worst, body.instructions, cost
    );
    const block = new BlockCostNode(
        isFor ? "ForBlock" : "WhileBlock", statement.location, cost.worst, [loop], cost
    );

    for (const node of [loop, block]) {
        attachExecutionBounds(node, bounds);

        if (isFor && statement.initializer?.left?.name != null) {
            attach(node, "controlVariable", statement.initializer.left.name);
        }

        if (analysis != null) {
            attach(node, "iterationAnalysis", analysis);
        }
    }

    return block;
}

/** Cotas de ejecución del ciclo con cada testigo. */
function loopBounds(visitor, statement, analysis, body, contexts, costWith) {
    const iterations = {};
    const bounds = loopExecutionBounds(visitor.oracles, {
        iterationsFor: oracle => {
            const counts = loopCounts(visitor, statement, analysis, oracle, contexts);

            iterations[oracle.id] = Object.freeze({ low: counts.low, high: counts.high });

            return counts;
        },
        // Si la primera vuelta sale de la función con seguridad, el
        // ciclo cuesta a lo más una vuelta.
        firstIterationExits: oracle => exitsOnFirstIteration(
            statement.body.statements, oracle, contexts.first, visitor.factEnvironment
        ),
        costWith,
        body
    });
    const space = visitor.stateSpaces.get(statement);
    const proof = space?.work ?? amortizedLoopWork({
        loop: statement,
        analysis,
        entry: contexts.entry,
        lengths: contexts.lengths,
        inputs: visitor.inputFacts,
        functions: visitor.functions,
        references: visitor.references,
        writtenArrays: () => visitor.factEnvironment.writtenIn(statement.body),
        analysisOf: loop => visitor.iterationCorrections.get(loop) ?? visitor.iterationAnalysis?.get(loop)
    });

    return describeLoopBounds(
        proof
            ? createExecutionBounds(visitor.oracles, oracle => {
                const { low, high } = space?.costs?.get(oracle.id) ?? proof;

                return { low, high, exit: ExecutionExit.NEVER };
            })
            : bounds,
        iterations,
        proof
    );
}

/**
 * Cuerpo para las cotas de un ciclo con un número de vueltas dado. Si el
 * cuerpo depende de la variable de control, la agregación lo suma a lo largo
 * de toda la trayectoria del análisis, sin mirar cuántas vueltas se le pasan.
 * Con menos vueltas que esa trayectoria (0 si un testigo sale de inmediato):
 *
 * - en el piso, la suma sería falsa: se cuenta sólo la guarda de cada vuelta,
 *   un piso válido porque el cuerpo no cuesta menos que cero;
 * - en el techo, la suma completa sigue acotando, salvo con 0 vueltas, donde
 *   el cuerpo no se ejecuta.
 */
function bodyWithin(count, body, side, analysis) {
    const variable = analysis?.transition?.variable ?? null;
    const simplified = simplifyCostExpression(count);

    if (side === "high") {
        return simplified.kind === CostExpressionKind.CONSTANT && simplified.value === 0
            ? Cost.constant(0)
            : body;
    }

    return variable == null || analysis.iterations == null ||
        !someCostPart(body, part => part.kind === CostExpressionKind.SYMBOL && part.name === variable) ||
        canonicalCostExpressionKey(simplified) ===
            canonicalCostExpressionKey(simplifyCostExpression(analysis.iterations))
        ? body
        : Cost.constant(0);
}

/**
 * Confianza de un ciclo: no puede superar la de su número de iteraciones.
 * Un conteo que sólo acota por arriba (salidas tempranas, caminos con pasos
 * distintos) limita el ciclo a una cota superior.
 */
function loopConfidence(body, analysis) {
    if (analysis?.kind === "unknown" || body === ScenarioCostConfidence.UNKNOWN) {
        return ScenarioCostConfidence.UNKNOWN;
    }

    const tight = analysis == null || (
        (analysis.boundKind ?? "tight") === "tight" &&
        analysis.pathAnalysis?.hasEarlyExit !== true
    );

    return tight || body === ScenarioCostConfidence.SYNTACTIC_BOUND
        ? body
        : ScenarioCostConfidence.UPPER_BOUND;
}
