import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { lengthSymbol, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { costParts } from "../algebra/CostExpressionParts.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { growsWithInput } from "../asymptotic/UniformOrder.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { bindOracle } from "../scenario/ExecutionBounds.js";
import { lowerAdditiveIterations, lowerIterations } from "../iteration/RankingBounds.js";
import { isDecidedByGrowth } from "../scenario/WitnessTransfer.js";

const NEVER = Object.freeze({ low: Cost.constant(0), high: Cost.constant(0), atLeastOne: false });

/**
 * Vueltas de un ciclo con un testigo: las que hace como poco, las que hace como
 * mucho y si es seguro que entra una vez.
 *
 * @param {object} visitor Análisis en curso (ver `CostAnalysisVisitor.js`).
 * @param {object} statement Ciclo.
 * @param {object|null} analysis Análisis de sus iteraciones.
 * @param {object} baseOracle Testigo.
 * @param {{ entry: object, invariant: object }} contexts Hechos al llegar al
 *   ciclo y al empezar cualquier vuelta.
 */
export function loopCounts(visitor, statement, analysis, baseOracle, contexts) {
    const certified = visitor.stateSpaces.get(statement)?.counts?.get(baseOracle.id);

    if (certified?.high) {
        return certified;
    }

    if (certified && analysis?.termination?.guaranteed && analysis.kind !== "unknown") {
        return { ...certified, high: analysis.iterations };
    }

    const zero = Cost.constant(0);
    const one = Cost.constant(1);
    const entry = baseOracle.evaluate(statement.condition, contexts.entry);

    if (entry === false) {
        if (baseOracle.id === visitor.oracles[0].id &&
            isDecidedByGrowth(baseOracle, statement.condition, contexts.entry)) {
            visitor.lostWork.push(statement.condition);
        }

        return NEVER;
    }

    const entersOnce = entry === true || analysis?.entryGuard === true;

    if (analysis?.ranking != null) {
        return rankedCounts(visitor, statement, analysis, baseOracle, contexts, entersOnce);
    }

    // Las condiciones que valen en toda vuelta se evalúan sólo con los
    // hechos que el ciclo no modifica.
    const oracle = bindOracle(baseOracle, contexts.invariant);

    if (analysis == null || analysis.kind === "unknown") {
        return {
            low: entersOnce ? one : zero,
            high: runsOnceUnderOracle(statement, oracle) ? one : Cost.unknown(),
            atLeastOne: entersOnce
        };
    }

    let count = analysis.iterations;
    let tight = analysis.exitFreeTight === true;

    // Límite que crece pagado con marcas (CountingArgument): si el
    // testigo no entra en ninguna rama que lo incrementa, el límite queda
    // fijo y vale el conteo sin incrementos.
    if (
        analysis.counting != null &&
        analysis.counting.sites.every(site => oracle.evaluate(site) === false)
    ) {
        count = analysis.counting.quiet;
        tight = analysis.counting.quietTight;
    }

    if (analysis.guard?.kind === "conjunction") {
        const { atoms, controlAtom, controlIterations, controlTight } = analysis.guard;
        // Los demás átomos se evalúan cuando la guarda de control vale.
        const guarded = contexts.invariant.assume(controlAtom);
        const truths = atoms
            .filter(atom => atom !== controlAtom)
            .map(atom => baseOracle.evaluate(atom, guarded));

        if (truths.includes(false)) {
            return NEVER;
        }

        count = controlIterations;
        tight = controlTight && truths.every(truth => truth === true);
    }

    return {
        low: tight ? count : lowerAdditiveIterations(analysis) ?? zero,
        high: count,
        atLeastOne: entersOnce ||
            (tight && growsWithInput(count) && dependsOnlyOnMeasures(count, visitor.inputFacts))
    };
}

/**
 * Ciclo acotado por una función de rango: la cota superior vale para
 * cualquier oráculo; la inferior sale de los caminos que el oráculo no
 * descarta. Mientras ninguna holgura de la guarda se agote, el ciclo
 * sigue, y cada una baja a lo más lo que permiten esos caminos.
 */
function rankedCounts(visitor, statement, analysis, baseOracle, contexts, entersOnce) {
    const { factEnvironment } = visitor;
    const { ranking } = analysis;
    const zero = Cost.constant(0);
    const atHead = factEnvironment.afterGuard(contexts.invariant, statement.condition);
    const dataTruths = ranking.dataAtoms.map(atom => baseOracle.evaluate(atom, atHead));

    if (dataTruths.includes(false)) {
        return NEVER;
    }

    // Las condiciones de un camino se evalúan a mitad de la vuelta: sólo
    // valen los hechos que el cuerpo no cambia.
    const midBody = atHead.kill([
        ...factEnvironment.changedIn(statement.body),
        ...[...factEnvironment.writtenIn(statement.body)].map(name => lengthSymbol(name))
    ]);
    const feasible = ranking.paths.map(path => path.conditions.every(condition =>
        baseOracle.evaluate(condition.node, midBody) !== !condition.truth
    ));

    // Si todo camino posible bajo este testigo desactiva una condición
    // necesaria, no existe segunda vuelta. Para el piso hay que probar
    // lo contrario: entrada y preservación en cada camino factible.
    if (feasible.some(Boolean) && feasible.every((possible, index) =>
        !possible || ranking.flags.some(flag => flag?.after[index] === false)
    )) {
        const one = Cost.constant(1);

        return { low: entersOnce ? one : zero, high: one, atLeastOne: entersOnce };
    }

    const dataHold = dataTruths.every((truth, atom) => {
        const flag = ranking.flags[atom];

        return flag == null
            ? truth === true
            : (flag.initial === true || truth === true) &&
                feasible.every((possible, index) => !possible || flag.after[index] === true);
    });
    // Un contador exacto da el número de vueltas de toda ejecución.
    const low = ranking.exact
        ? analysis.iterations
        : dataHold ? lowerIterations(ranking, feasible) : null;

    return {
        low: low ?? zero,
        high: analysis.iterations,
        atLeastOne: entersOnce
    };
}

/**
 * La expresión sólo depende de medidas de entrada: parámetros usados como
 * tamaños y longitudes de arreglos de entrada.
 */
function dependsOnlyOnMeasures(expression, facts) {
    switch (expression.kind) {
        case CostExpressionKind.SYMBOL:
            return facts?.sizeParameters?.has(expression.name) === true ||
                facts?.arrayParameters?.has(expression.name) === true;
        case CostExpressionKind.CALL:
            return [S.LENGTH, InternalCall.FLOOR, InternalCall.CEILING].includes(expression.name) &&
                expression.args.every(part => dependsOnlyOnMeasures(part, facts));
        case CostExpressionKind.UNKNOWN:
            return false;
        default:
            return costParts(expression).every(part => dependsOnlyOnMeasures(part, facts));
    }
}

/**
 * Ciclo con bandera (`mientras cambio`): la primera instrucción del cuerpo
 * pone la bandera en FALSO y toda asignación que la vuelve a activar está en
 * una rama que el oráculo descarta. Entonces el ciclo hace una sola vuelta.
 */
function runsOnceUnderOracle(statement, oracle) {
    const condition = unwrapGroup(statement.condition);

    if (condition?.type !== NodeTypes.IDENTIFIER) {
        return false;
    }

    const [first, ...rest] = statement.body?.statements ?? [];

    return assigns(first, condition.name) &&
        first.right?.type === NodeTypes.BOOLEAN_LITERAL &&
        first.right.value === "FALSE" &&
        !reachableAssignment(rest, condition.name, oracle);
}

function assigns(statement, name) {
    return statement?.type === NodeTypes.ASSIGNMENT &&
        statement.left?.type === NodeTypes.IDENTIFIER &&
        statement.left.name === name;
}

function reachableAssignment(statements, name, oracle) {
    return (statements ?? []).some(statement => {
        switch (statement?.type) {
            case NodeTypes.ASSIGNMENT:
                return assigns(statement, name);
            case NodeTypes.IF_STATEMENT:
                return reachableBranches(statement, oracle).some(body =>
                    reachableAssignment(body, name, oracle)
                );
            case NodeTypes.WHILE_STATEMENT:
            case NodeTypes.FOR_STATEMENT:
                return reachableAssignment(statement.body?.statements, name, oracle);
            default:
                return false;
        }
    });
}

/** Cuerpos de las ramas que el oráculo no descarta. */
function reachableBranches(statement, oracle) {
    const bodies = [];

    for (const [condition, body] of [
        [statement.condition, statement.thenBlock?.statements],
        ...(statement.elseIfBranches ?? []).map(branch => [branch.condition, branch.block?.statements]),
        [null, statement.elseBlock?.statements]
    ]) {
        const truth = condition == null ? true : oracle.evaluate(condition);

        if (truth !== false) {
            bodies.push(body);
        }

        if (truth === true) {
            break;
        }
    }

    return bodies;
}
