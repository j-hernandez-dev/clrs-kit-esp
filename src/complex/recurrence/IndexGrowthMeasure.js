import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { PointMoment, programPoint } from "../algebra/InternalNameMark.js";
import { SymbolicValueResolver } from "../iteration/SymbolicValueResolver.js";
import { addAffine, affineFromCostExpression, lengthSymbol, scaleAffine } from "./AffineExpression.js";
import { RecurrenceBestStrategy } from "./RecurrenceScenarioAnalysis.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { assignedVariables } from "../scenario/WrittenVariables.js";
import { constantAffine } from "../algebra/AffineForm.js";

const EPSILON = 1e-9;
const MAX_REPLAYED_PATHS = 32;

/**
 * Recursión que hace crecer un índice geométricamente hasta una cota fija.
 *
 * El hundimiento recursivo en un montículo llama a `F(A, m, n)` con
 * `m ∈ {2i + 1, 2i + 2}` y `m < n`: el índice al menos se duplica (más uno)
 * y la cota no cambia. Con la medida `μ = (n + 1)/(i + 1)`, cada llamada
 * cumple `μ' ≤ μ/c` y la guarda deja `μ' > 1`: hay a lo sumo `log_c μ`
 * llamadas anidadas.
 *
 * Las alternativas de los argumentos (`m` puede ser `i`, `l` o `r`) pierden
 * qué guarda acompaña a cada valor, así que cada camino hasta la llamada se
 * vuelve a recorrer con sus decisiones (las del análisis de caminos): en él
 * cada variable tiene un único valor simbólico y las guardas asumidas
 * quedan como restricciones sobre esos valores. Un camino cuyas guardas se
 * contradicen (`m != i` con `m = i`) no llega a la llamada.
 *
 * En cada camino que llega, para un índice `i` y una cota `n` (parámetros
 * escalares):
 *
 * - la cota pasa sin cambios (`n`);
 * - el índice pasa como `e = α·i + β` con `c = min(α, β + 1) > 1`, de modo
 *   que `e + 1 ≥ c·(i + 1)` cuando `i + 1 > 0`;
 * - las restricciones del camino implican `e < n`.
 *
 * Como en las demás medidas, el análisis describe la recursión cuando la
 * medida crece: con `μ` grande, `i + 1 > 0` (el índice no es negativo).
 */
export function inferIndexGrowthMeasure({
    statement,
    parameters,
    scalars,
    stableArrays = [],
    flow,
    recursiveNames
}) {
    const sites = (flow?.callSites ?? []).filter(site =>
        recursiveNames.has(site.name)
    );

    // La cota es otro parámetro escalar o la longitud de un arreglo que la
    // función no alarga (`m < Longitud(A)`).
    const bounds = [
        ...scalars.map(name => ({ name, array: null })),
        ...stableArrays.map(array => ({ name: lengthSymbol(array), array }))
    ];

    if (
        sites.length === 0 ||
        sites.length > MAX_REPLAYED_PATHS ||
        scalars.length === 0 ||
        bounds.length < 2
    ) {
        return null;
    }

    const replays = [];

    for (const site of sites) {
        const replay = replayPath(statement, parameters, site);

        if (replay == null) {
            return null;
        }

        if (replay.reachable) {
            replays.push(replay);
        }
    }

    if (replays.length === 0) {
        return null;
    }

    for (const index of scalars) {
        for (const bound of bounds) {
            if (index === bound.name) {
                continue;
            }

            const growth = growthFactor(replays, parameters, index, bound);

            if (growth != null) {
                return Object.freeze({
                    kind: "growth",
                    index,
                    bound: bound.name,
                    boundArray: bound.array,
                    factor: growth.factor,
                    // Índices siguientes de cada camino (`2i + 1`, `2i + 2`):
                    // a escala, la guarda `e < n` vale en la primera llamada.
                    next: Object.freeze(growth.next),
                    affine: null,
                    paths: replays.length
                });
            }
        }
    }

    return null;
}

/**
 * Cada llamada divide la medida por al menos el factor de crecimiento.
 */
export function indexGrowthRelation(measure) {
    return Object.freeze({
        kind: "division",
        ratio: 1 / measure.factor,
        factor: measure.factor,
        offset: 0,
        floor: false
    });
}

/**
 * La medida como expresión de costo: `(n + 1)/(i + 1)`.
 */
export function indexGrowthExpression(measure) {
    const bound = measure.boundArray == null
        ? Cost.symbol(measure.bound)
        : Cost.call(S.LENGTH, [Cost.symbol(measure.boundArray)]);

    return Cost.quotient(
        Cost.sum([bound, Cost.constant(1)]),
        Cost.sum([Cost.symbol(measure.index), Cost.constant(1)])
    );
}

/**
 * Perfil de terminación de una recursión con medida de crecimiento. La
 * guarda de cada llamada ya está demostrada camino por camino; falta un
 * camino base (una salida sin llamarse).
 */
export function indexGrowthSoundness({ name, measure, flow, recursiveNames }) {
    const exits = flow?.exits ?? [];
    const baseExits = exits.filter(exit =>
        !exit.calls.some(call => recursiveNames.has(call))
    );
    const terminationProven = baseExits.length > 0;

    return Object.freeze({
        kind: "recurrence-scenario-analysis",
        applicable: true,
        terminationProven,
        hasReachableBaseCase: terminationProven,
        measureWellFounded: true,
        boundaryCompatible: true,
        callsGuardedByMeasure: true,
        guardSeparatesBase: false,
        code: terminationProven ? null : "CLRS_RECURRENCE_BASE_CASE_UNPROVEN",
        message: terminationProven
            ? null
            : `No se encontró un camino base alcanzable de ${name} que evite la llamada recursiva.`,
        best: Object.freeze({
            strategy: terminationProven
                ? RecurrenceBestStrategy.WITNESS
                : RecurrenceBestStrategy.UNKNOWN,
            forcedAtScale: false,
            unboundedRecursivePaths: 0,
            unboundedBasePaths: 0,
            unknownPaths: 0
        }),
        paths: Object.freeze([]),
        evidence: Object.freeze([
            `El índice ${measure.index} al menos se multiplica por ${measure.factor} en cada llamada y la guarda lo mantiene por debajo de ${measure.bound}: la medida (${measure.bound} + 1)/(${measure.index} + 1) se divide en cada llamada.`
        ])
    });
}

function growthFactor(replays, parameters, index, bound) {
    const indexPosition = parameters.indexOf(index);
    const boundPosition = parameters.indexOf(bound.array ?? bound.name);
    const boundName = bound.array ?? bound.name;
    const nextIndexes = [];
    let factor = Infinity;

    for (const replay of replays) {
        const boundArgument = replay.arguments[boundPosition];

        // La cota (o el arreglo que la mide) pasa sin cambios.
        if (
            boundArgument?.kind !== CostExpressionKind.SYMBOL ||
            boundArgument.name !== boundName
        ) {
            return null;
        }

        const next = affineFromCostExpression(replay.arguments[indexPosition]);

        if (
            next == null ||
            Object.keys(next.coefficients).some(name => name !== index)
        ) {
            return null;
        }

        const scale = next.coefficients[index] ?? 0;
        const growth = Math.min(scale, next.constant + 1);

        if (growth <= 1 + EPSILON) {
            return null;
        }

        // e < n: la cota menos el nuevo índice es positiva.
        const gap = addAffine(
            createLinear(bound.name),
            scaleAffine(next, -1)
        );

        if (!impliesPositive(replay.constraints, gap)) {
            return null;
        }

        factor = Math.min(factor, growth);
        nextIndexes.push(next);
    }

    return Number.isFinite(factor)
        ? { factor, next: nextIndexes }
        : null;
}

/**
 * Hechos a escala de una medida de crecimiento: con `(n + 1)/(i + 1)`
 * grande, cada índice siguiente queda por debajo de la cota
 * (`n - e - 1 ≥ 0`), como `r - p ≥ 1` en un intervalo.
 */
export function indexGrowthScaleFacts(measure) {
    return (measure?.next ?? []).map(next => ({
        affine: addAffine(
            addAffine(createLinear(measure.bound), scaleAffine(next, -1)),
            constantAffine(-1)
        ),
        strict: false
    }));
}

function createLinear(name) {
    return affineFromCostExpression(Cost.symbol(name));
}

/**
 * Alguna restricción del camino `f > 0` (o `f ≥ 0`) con `gap = f + k`,
 * `k ≥ 0` constante (y `k > 0` si la restricción no es estricta).
 */
function impliesPositive(constraints, gap) {
    return constraints.some(constraint =>
        constraintFacts(constraint).some(fact => {
            const rest = addAffine(gap, scaleAffine(fact.affine, -1));

            return (
                Object.keys(rest.coefficients).length === 0 &&
                rest.constant >= -EPSILON &&
                (fact.strict || rest.constant > EPSILON)
            );
        })
    );
}

function constraintFacts(constraint) {
    const left = affineFromCostExpression(constraint?.left);
    const right = affineFromCostExpression(constraint?.right);

    if (left == null || right == null) {
        return [];
    }

    const difference = addAffine(left, scaleAffine(right, -1));

    switch (constraint.operator) {
        case ">":
            return [{ affine: difference, strict: true }];
        case ">=":
            return [{ affine: difference, strict: false }];
        case "<":
            return [{ affine: scaleAffine(difference, -1), strict: true }];
        case "<=":
            return [{ affine: scaleAffine(difference, -1), strict: false }];
        case "==":
            return [
                { affine: difference, strict: false },
                { affine: scaleAffine(difference, -1), strict: false }
            ];
        default:
            return [];
    }
}

const CONTINUE = Symbol("continue");
const ABORT = Symbol("abort");
const ENDED = Symbol("ended");

/**
 * Recorre las decisiones de un camino hasta la llamada y devuelve los
 * argumentos y las restricciones en ese punto, o `null` si el camino no se
 * puede reconstruir (la llamada está en un ciclo, una condición no tiene
 * decisión, se lee una variable).
 */
function replayPath(statement, parameters, site) {
    const decisions = new Map();

    for (const constraint of site.constraints ?? []) {
        const previous = decisions.get(constraint.condition);

        if (previous != null && previous !== Boolean(constraint.truth)) {
            return null;
        }

        decisions.set(constraint.condition, Boolean(constraint.truth));
    }

    const target = site.node;
    const resolver = new SymbolicValueResolver();

    for (const parameter of parameters) {
        resolver.define(parameter);
    }

    const found = () => ({
        arguments: (target.arguments ?? []).map(argument =>
            resolver.resolve(argument)
        ),
        constraints: resolver.getConstraints(),
        reachable: resolver.isReachable()
    });

    const walkIf = node => {
        const branches = [
            { condition: node.condition, block: node.thenBlock },
            ...(node.elseIfBranches ?? []).map(branch => ({
                condition: branch.condition,
                block: branch.block
            }))
        ];

        for (const branch of branches) {
            if (contains(branch.condition, target)) {
                return found();
            }

            if (!decisions.has(branch.condition)) {
                return ABORT;
            }

            const truth = decisions.get(branch.condition);

            resolver.assume(branch.condition, truth);

            if (truth) {
                return walk(branch.block?.statements ?? []);
            }
        }

        return node.elseBlock == null
            ? CONTINUE
            : walk(node.elseBlock.statements ?? []);
    };

    const walk = statements => {
        for (const current of statements) {
            if (current.type === NodeTypes.IF_STATEMENT) {
                const outcome = walkIf(current);

                if (outcome !== CONTINUE) {
                    return outcome;
                }

                continue;
            }

            if (
                current.type === NodeTypes.WHILE_STATEMENT ||
                current.type === NodeTypes.FOR_STATEMENT
            ) {
                if (contains(current, target)) {
                    return ABORT;
                }

                for (const name of assignedVariables(current)) {
                    resolver.defineUnknown(name, programPoint(current, PointMoment.EXIT));
                }

                continue;
            }

            if (contains(current, target)) {
                return found();
            }

            if (current.type === NodeTypes.READ_STATEMENT) {
                return ABORT;
            }

            if (
                current.type === NodeTypes.ASSIGNMENT &&
                current.left?.type === NodeTypes.IDENTIFIER
            ) {
                resolver.assign(current.left.name, current.right);
            }

            if (current.type === NodeTypes.RETURN_STATEMENT) {
                return ENDED;
            }
        }

        return CONTINUE;
    };

    const outcome = walk(statement.body?.statements ?? []);

    return outcome === ABORT || outcome === ENDED || outcome === CONTINUE
        ? null
        : outcome;
}

function contains(node, target) {
    if (node == null || typeof node !== "object") {
        return false;
    }

    if (node === target) {
        return true;
    }

    if (Array.isArray(node)) {
        return node.some(item => contains(item, target));
    }

    return Object.entries(node).some(([key, value]) =>
        key !== "location" && contains(value, target)
    );
}
