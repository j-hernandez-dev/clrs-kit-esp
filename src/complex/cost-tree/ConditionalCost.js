import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { COST_UNIT, COST_UNIT_NAME } from "../algebra/CostUnit.js";
import { haveUniformTightOrder } from "../asymptotic/UniformOrder.js";
import { BlockCostNode } from "../BlockCostNode.js";
import { expressionCost, NO_COST } from "../CostCallExpressions.js";
import { staticTruth } from "../ir/ExpressionEvaluation.js";
import { alternativeExecutionBounds } from "../scenario/ExecutionBounds.js";
import { joinContexts } from "../scenario/FactContext.js";
import { combineConfidence, createScenarioCost, isZeroCost, ScenarioCostConfidence, withoutZeros } from "../scenario/ScenarioCost.js";
import { attach, attachExecutionBounds } from "./CostNodeMetadata.js";
import { branchesMayReturn, containsReturn } from "./EarlyReturns.js";
import { calledNames } from "../algebra/CostExpressionParts.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { isDecidedByGrowth } from "../scenario/WitnessTransfer.js";

/**
 * Nodo de costo de un `si`: un bloque con sus ramas. El `sino` que falta no es
 * una rama: es el costo de evaluar todas las condiciones y seguir.
 *
 * @param {object} visitor Análisis en curso (ver `CostAnalysisVisitor.js`).
 * @param {object} statement
 */
export function conditionalCost(visitor, statement) {
    const factsBefore = visitor.factContext;
    const ownBefore = visitor.oracleFacts;
    const oracles = visitor.oraclesIn(factsBefore, ownBefore);
    const conditions = [statement.condition, ...statement.elseIfBranches.map(branch => branch.condition)];
    const truths = conditions.map(condition =>
        staticTruth(condition, node => visitor.knownTruth(node)) ??
        visitor.loopTruth?.(condition, factsBefore) ??
        (visitor.useReturnFacts ? factsBefore.comparison(condition) : null)
    );
    // Con una condición cierta no se llega a las siguientes ni al `sino`.
    const selected = truths.indexOf(true);
    const reachable = index => (selected < 0 || index <= selected) && truths[index] !== false;
    // Una condición que añade el análisis no cuesta nada.
    const costOf = count => statement.isFree ? NO_COST : conditionsCost(count, calls, oracles);
    const calls = statement.isFree ? [] : visitor.getFunctionCalls(statement.condition);
    const firstPrefix = costOf(1);
    const facts = visitor.factEnvironment.branchContexts(statement, factsBefore);
    const nextBranch = visitor.measures.branch();
    const branches = [];
    const ends = [];
    const ownEnds = [];

    for (const [index, { type, location, statements, implicit }] of branchesOf(statement).entries()) {
        if (index > 0 && index < conditions.length && (selected < 0 || index <= selected)) {
            calls.push(...visitor.getFunctionCalls(conditions[index]));
        }

        const prefix = index === 0
            ? firstPrefix
            : costOf(Math.min(index + 1, conditions.length));

        if (index > 0) {
            nextBranch(false);
        }

        visitor.factContext = facts[index].context;
        visitor.oracleFacts = branchOracleFacts(visitor, statement, ownBefore, index);

        const node = visitor.buildBlockNode(type, location, prefix, reachable(index) ? statements : []);

        if (implicit || statement.isFree && index === 0) {
            // Rama `sino` que el código no escribe (ver EarlyReturns.js): no
            // corresponde a ninguna línea.
            attach(node, "implicit", true);
        }

        branches.push(node);
        ends.push(visitor.factContext);
        ownEnds.push(visitor.oracleFacts);
    }

    nextBranch(true);
    noteLostWork(visitor, statement, { conditions, truths, branches, context: factsBefore });

    const hasElse = statement.elseBlock != null;
    const fallthrough = !hasElse && selected < 0
        ? costOf(conditions.length)
        : null;

    // Los hechos después del `si` también vienen del `sino`, aunque no se escriba.
    if (!hasElse) {
        ends.push(facts.at(-1).context);
        ownEnds.push(branchOracleFacts(visitor, statement, ownBefore, facts.length - 1));
    }

    const cost = alternativesCost({
        active: branches.filter((_, index) => reachable(index)),
        fallthrough,
        lastReachable: reachable(branches.length - 1),
        // Una rama con `retornar` omite lo que sigue.
        sharedContinuation: !branchesMayReturn(statement)
    });
    const block = new BlockCostNode("IfBlock", statement.location, cost.worst, branches, cost);

    visitor.factContext = joinContexts(ends, factsBefore.measures);
    visitor.oracleFacts = joinOracleFacts(visitor, conditions, ownBefore, factsBefore, ends, ownEnds);

    if (statement.isFree) {
        attach(block, "implicit", true);
    }
    attach(block, "callBranches", [
        ...branches.map((branch, index) => ({
            condition: conditions[index] ?? null,
            prefix: branch.conditionPrefix,
            instructions: branch.instructions
        })),
        ...(fallthrough ? [{ condition: null, prefix: fallthrough, instructions: [] }] : [])
    ]);
    attachExecutionBounds(block, alternativeExecutionBounds(oracles, [
        ...branches
            .map((branch, index) => ({
                condition: truths[index] === true ? null : conditions[index] ?? null,
                bounds: visitor.boundsOf(branch)
            }))
            .filter((_, index) => reachable(index)),
        ...(fallthrough ? [{ condition: null, bounds: visitor.leafBounds(fallthrough) }] : [])
    ]));

    return block;
}

/**
 * Anota las condiciones que descartan trabajo sólo porque se supone que los
 * parámetros crecen: con `si k < 5`, el mejor caso no cuenta su rama, pero con `k` = 3
 * sí se toma.
 */
function noteLostWork(visitor, statement, { conditions, truths, branches, context }) {
    const [anyInput] = visitor.oracles;
    const blocks = [statement.thenBlock, ...statement.elseIfBranches.map(({ block }) => block)];

    conditions.forEach((condition, index) => {
        if (truths[index] != null || !isDecidedByGrowth(anyInput, condition, context)) {
            return;
        }

        const isTaken = anyInput.evaluate(condition, context);
        const discarded = isTaken ? branches.slice(index + 1) : [branches[index]];

        // Una rama que sale de la función descarta además lo que sigue.
        if (isTaken && containsReturn(blocks[index].statements) ||
            discarded.some(({ costExpression }) => !isConstantCost(costExpression))) {
            visitor.lostWork.push(condition);
        }
    });
}

function isConstantCost(expression) {
    return calledNames(expression).size === 0 &&
        [...expressionSymbols(expression)].every(name => name === COST_UNIT_NAME);
}

/** Ramas que el código escribe, en su orden. */
function branchesOf({ thenBlock, elseIfBranches, elseBlock, location }) {
    return [
        { type: NodeTypes.IF_STATEMENT, location, statements: thenBlock.statements },
        ...elseIfBranches.map(({ condition, block }) => ({
            type: "ElseIfStatement",
            location: condition.location,
            statements: block.statements
        })),
        ...(elseBlock ? [{
            type: "ElseStatement",
            location: elseBlock.location,
            statements: elseBlock.statements,
            implicit: elseBlock.implicit === true
        }] : [])
    ];
}

/** Costo de evaluar las primeras `count` condiciones, con sus llamadas. */
function conditionsCost(count, calls, oracles) {
    return expressionCost(
        count === 1 ? COST_UNIT : Cost.product([Cost.constant(count), COST_UNIT]),
        calls,
        oracles
    );
}

const withoutRepeatedZeros = costs => costs.every(isZeroCost) ? costs.slice(0, 1) : costs;

/** El mejor y el peor caso de las ramas a las que se puede llegar. */
function alternativesCost({ active, fallthrough, lastReachable, sharedContinuation }) {
    const skipped = fallthrough == null ? [] : [fallthrough];
    const costs = active.map(branch => branch.scenarioCost);
    const best = withoutRepeatedZeros([...costs.map(cost => cost.best), ...skipped.map(cost => cost.low)]);
    // La última rama ya cuenta todas las condiciones: cuesta al menos lo que no entrar en ninguna.
    const worst = withoutZeros([
        ...active.map(branch => branch.costExpression),
        ...(lastReachable ? [] : skipped.map(cost => cost.high))
    ]);
    // Si ninguna rama sale de la función, todas continúan con las mismas
    // instrucciones; y si además todas tienen el mismo orden ajustado, el
    // máximo y el mínimo conservan ese orden sin importar qué rama se
    // tome. Si alguna sale, la suma secuencial sólo acota por arriba.
    const uniform = {
        best: sharedContinuation && haveUniformTightOrder(best),
        worst: sharedContinuation && haveUniformTightOrder([...worst, ...skipped.map(cost => cost.high)])
    };
    const together = uniform.best && uniform.worst;
    const confidence = side => combineConfidence([
        ...costs.map(cost => cost.confidence[side]),
        ...skipped.map(() => ScenarioCostConfidence.EXACT)
    ]);

    return createScenarioCost({
        best: best.length === 1 ? best[0] : Cost.minimum(best),
        worst: worst.length === 1 ? worst[0] : Cost.maximum(worst),
        assumptions: [
            ...(together ? [] : [
                "Las rutas sintácticas se consideran potencialmente alcanzables hasta incorporar análisis de caminos."
            ]),
            ...costs.flatMap(cost => cost.assumptions)
        ],
        evidence: [
            together
                ? "Todas las rutas tienen el mismo orden ajustado y continúan con las mismas instrucciones: el máximo y el mínimo conservan ese orden."
                : "Se comparan los costos de las ramas. Por sí solos no demuestran que alguna entrada alcance cada extremo.",
            ...costs.flatMap(cost => cost.evidence)
        ],
        confidence: {
            best: uniform.best ? confidence("best") : ScenarioCostConfidence.SYNTACTIC_BOUND,
            worst: uniform.worst ? confidence("worst") : ScenarioCostConfidence.UPPER_BOUND
        }
    });
}

/**
 * Hechos propios de los testigos que ya decidieron un `si`.
 *
 * Después de un `si`, los hechos compartidos son la unión de las ramas
 * (`m = i` o `m = l`). Un testigo que decide la condición sólo recorre
 * una rama: sus hechos son los del final de esa rama (`m = i` si con un
 * arreglo constante `A[l] > A[m]` es falso), y con ellos decide las
 * condiciones siguientes (`m != i`). Cada contexto propio vale para todas
 * las ejecuciones del testigo, porque todas toman esa rama. Dentro de un
 * ciclo los testigos vuelven a los hechos compartidos.
 */
function branchOracleFacts(visitor, statement, own, index) {
    return new Map([...own].map(([id, context]) => [
        id,
        visitor.factEnvironment.branchContexts(statement, context)[index].context
    ]));
}

function joinOracleFacts(visitor, conditions, ownBefore, factsBefore, ends, ownEnds) {
    const joined = new Map();

    for (const oracle of visitor.oraclesIn(factsBefore, ownBefore)) {
        const taken = [];

        for (let index = 0; index < ends.length; index++) {
            const condition = conditions[index] ?? null;
            const truth = condition == null ? true : oracle.evaluate(condition);

            if (truth !== false) {
                taken.push(index);
            }

            if (truth === true) {
                break;
            }
        }

        // Sin decisión y sin hechos propios previos, los compartidos bastan.
        if (taken.length === 0 || taken.length === ends.length && !ownBefore.has(oracle.id)) {
            continue;
        }

        const contexts = taken.map(index => ownEnds[index].get(oracle.id) ?? ends[index]);

        joined.set(oracle.id, contexts.length === 1
            ? contexts[0]
            : joinContexts(contexts, factsBefore.measures));
    }

    return joined;
}
