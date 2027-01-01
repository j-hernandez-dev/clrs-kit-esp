import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { lengthSymbol, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { roundingOf } from "../../standard-library/Rounding.js";
import { addAffine, constantAffine, scaleAffine, subtractAffine } from "../algebra/AffineForm.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { conjunctionAtoms } from "../ir/SemanticExpression.js";
import { composedBound, transitionContext } from "./CompositeTransitions.js";
import {
    affineToCost,
    conditionFacts,
    executePaths,
    guardFlag,
    integralMeasure,
    isExact,
    postValue,
    preAffine
} from "./LoopPathExecution.js";
import {
    exactCounter,
    exitValueBounds,
    geometricBound,
    invariantBounds,
    steppedDecrease,
    upperIterations
} from "./RankingBounds.js";

/**
 * Funciones de rango para ciclos `mientras` con varios caminos.
 *
 * Cada camino del cuerpo se ejecuta simbólicamente: el valor de cada
 * variable es un intervalo de expresiones afines en los valores al inicio de
 * la vuelta (`Piso` se aproxima por abajo con su error de redondeo). Las
 * medidas candidatas salen de la guarda: para cada átomo afín `a < b`, la
 * holgura `b - a` (que vale al menos 1 mientras el átomo se cumple, si los
 * valores son enteros), la suma de todas las holguras y, para variables que
 * crecen geométricamente hacia una cota, `v + k`.
 *
 * Una medida acota las iteraciones si decrece en todo camino que continúa:
 *
 * - aditiva: baja al menos 1 por vuelta ⇒ a lo más `M₀` vueltas;
 * - por mitades: queda en a lo más la mitad ⇒ a lo más `⌈log₂(M₀ + 1)⌉`;
 * - geométrica: `v + k` al menos se duplica sin pasar de la cota ⇒
 *   a lo más `⌈log₂(B + 1)⌉` vueltas.
 *
 * Además, por átomo y por camino se registra cuánto puede bajar su holgura
 * como máximo. Con eso, un oráculo que descarta caminos (por ejemplo, el que
 * nunca encuentra el valor buscado) obtiene una cota inferior: el ciclo no
 * puede terminar antes de que alguna holgura se agote.
 */
export function analyzeRankingLoop(node, entryValue, entryInterval = () => null, entryTruth = () => null) {
    if (node?.type !== NodeTypes.WHILE_STATEMENT) {
        return null;
    }

    const atoms = conjunctionAtoms(node.condition);
    const measures = [];
    const dataAtoms = [];
    const resized = writtenArrays(node.body);

    for (const atom of atoms) {
        const measure = atomMeasure(atom);

        if (
            measure == null ||
            Object.keys(measure.coefficients).some(name =>
                [...resized].some(array => name === lengthSymbol(array))
            )
        ) {
            dataAtoms.push(atom);
        } else {
            measures.push({ atom, measure });
        }
    }

    if (measures.length === 0) {
        return null;
    }

    const execution = executePaths(node.body?.statements ?? []);

    if (execution == null) {
        return null;
    }

    const continuing = execution.filter(path => path.outcome === "continue");

    if (continuing.length === 0) {
        return null;
    }

    const changedNames = new Set(
        continuing.flatMap(path => [...path.state.keys()])
    );
    const guardFacts = [
        ...measures.map(({ measure }) => ({
            affine: addAffine(measure, constantAffine(-1)),
            strict: false
        })),
        // Cotas conocidas de las variables que el ciclo no cambia (por
        // ejemplo, el índice de un `para` externo).
        ...invariantBounds(
            [
                ...measures.map(({ measure }) => measure),
                ...continuing.flatMap(path =>
                    [...path.state.values()].flatMap(value =>
                        [value.lo, value.hi].filter(Boolean)
                    )
                )
            ],
            changedNames,
            entryInterval
        )
    ];
    const pathContexts = continuing.map(path => transitionContext(guardFacts, path));
    const candidates = [
        ...measures.map(({ measure }) => measure),
        ...(measures.length > 1
            ? [measures.map(({ measure }) => measure).reduce(addAffine)]
            : [])
    ];
    let bound = null;

    for (const candidate of candidates) {
        const after = continuing.map(path => postValue(candidate, path.state));

        if (after.some(value => value?.hi == null)) {
            continue;
        }

        const halves = after.every((value, index) =>
            pathContexts[index].decide(
                "<=",
                subtractAffine(value.hi, scaleAffine(candidate, 1 / 2))
            ) === true
        );
        const decreases = halves || after.every((value, index) =>
            pathContexts[index].decide(
                "<=",
                addAffine(subtractAffine(value.hi, candidate), constantAffine(1))
            ) === true
        );

        if (halves) {
            bound = { kind: "halving", measure: candidate };
            break;
        }

        const stepped = steppedDecrease(
            candidate,
            after,
            pathContexts,
            changedNames
        );

        if (
            stepped != null &&
            (bound == null || bound.kind === "additive")
        ) {
            bound = {
                kind: "stepped",
                measure: candidate,
                step: stepped,
                exact:
                    measures.length === 1 &&
                    after.every(isExact) &&
                    !execution.some(path => path.outcome === "return")
            };
            continue;
        }

        if (decreases && bound == null) {
            bound = { kind: "additive", measure: candidate };
        }
    }

    if (bound?.kind !== "halving" && bound?.kind !== "stepped") {
        const geometric = geometricBound(measures, continuing, pathContexts);

        if (geometric != null) {
            bound = geometric;
        }
    }

    if (bound == null && composable(node, changedNames) &&
        measures.every(({ measure }) => integralMeasure(measure, entryValue))) {
        bound = composedBound({
            candidates, continuing, contexts: pathContexts, guardFacts, postValue,
            advance: prefix => executePaths(node.body.statements, {
                ...prefix,
                facts: [
                    ...prefix.facts,
                    ...conditionFacts(node.condition, true, prefix.state)
                ]
            })
        });
    }

    if (bound == null) {
        return null;
    }

    const toCost = affine => affineToCost(affine, entryValue);
    const iterations = upperIterations(bound, toCost, entryValue);

    if (iterations == null) {
        return null;
    }

    const hasExit = execution.some(path => path.outcome === "return");
    const exitValues = hasExit || bound.composition
        ? new Map()
        : exitValueBounds(node, measures, continuing, pathContexts, toCost);
    const counter = hasExit || bound.exact || bound.composition
        ? null
        : exactCounter(continuing, exitValues, entryValue);

    return Object.freeze({
        kind: bound.kind,
        composition: bound.composition ?? null,
        iterations: bound.composition
            ? Cost.product([Cost.constant(bound.composition.steps), iterations])
            : counter ?? iterations,
        // Con un contador exacto, las vueltas son su avance total, expresado
        // con los valores de salida. Un paso exacto da ⌈M₀/d⌉ vueltas.
        exact: counter != null || bound.exact === true,
        exitValues,
        hasExit,
        dataAtoms: Object.freeze(dataAtoms),
        flags: Object.freeze(dataAtoms.map(atom =>
            bound.composition ? guardFlag(atom, continuing, entryTruth) : null
        )),
        atoms: Object.freeze(
            measures.map(({ atom, measure }) => Object.freeze({
                atom,
                initial: toCost(measure),
                // Cota inferior de la holgura después de cada camino.
                progress: Object.freeze(
                    continuing.map((path, index) =>
                        atomProgress(
                            measure,
                            postValue(measure, path.state),
                            pathContexts[index]
                        )
                    )
                )
            }))
        ),
        paths: Object.freeze(
            continuing.map(path => Object.freeze({
                conditions: Object.freeze(path.conditions)
            }))
        ),
        exitPaths: Object.freeze(
            execution
                .filter(path => path.outcome === "return")
                .map(path => Object.freeze({
                    conditions: Object.freeze(path.conditions)
                }))
        ),
        assumptions: Object.freeze([
            "Las magnitudes de la función de rango toman valores enteros.",
            bound.composition?.evidence ?? (bound.kind === "additive"
                ? "Cada vuelta reduce en al menos 1 la medida de la guarda."
                : bound.kind === "halving"
                    ? "Cada vuelta deja la medida de la guarda en a lo más la mitad."
                    : bound.kind === "stepped"
                        ? "Cada vuelta reduce la holgura en el mismo paso positivo."
                        : "Cada vuelta al menos duplica la variable que se acerca a la cota.")
        ])
    });
}

function atomProgress(measure, after, context) {
    if (after?.lo == null) {
        return { kind: "unbounded" };
    }

    const change = subtractAffine(after.lo, measure);

    if (context.decide(">=", change) === true) {
        return { kind: "nondecreasing" };
    }

    for (const drop of [1, 2, 3, 4]) {
        if (context.decide(">=", addAffine(change, constantAffine(drop))) === true) {
            return { kind: "additive", drop };
        }
    }

    for (const slack of [0, 0.5, 1, 2]) {
        if (
            context.decide(
                ">=",
                addAffine(
                    subtractAffine(after.lo, scaleAffine(measure, 1 / 2)),
                    constantAffine(slack)
                )
            ) === true
        ) {
            return { kind: "halving", slack };
        }
    }

    return { kind: "unbounded" };
}

/**
 * Holgura de un átomo afín: vale al menos 1 exactamente cuando el átomo se
 * cumple (con valores enteros).
 */
function atomMeasure(atom) {
    let node = atom;

    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }

    if (node?.type !== NodeTypes.BINARY_EXPRESSION) {
        return null;
    }

    const left = preAffine(node.left);
    const right = preAffine(node.right);

    if (left == null || right == null) {
        return null;
    }

    switch (node.operator) {
        case "<":
            return subtractAffine(right, left);
        case "<=":
            return addAffine(subtractAffine(right, left), constantAffine(1));
        case ">":
            return subtractAffine(left, right);
        case ">=":
            return addAffine(subtractAffine(left, right), constantAffine(1));
        default:
            return null;
    }
}

// ---------------------------------------------------------------------
// Ejecución simbólica de los caminos del cuerpo
// ---------------------------------------------------------------------

/**
 * Arreglos cuyos elementos escribe el cuerpo o que pasa a otra función: su
 * longitud podría cambiar.
 */
function writtenArrays(node) {
    const names = new Set();
    const visit = value => {
        if (value == null || typeof value !== "object") {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }

        if (
            value.type === NodeTypes.ASSIGNMENT &&
            value.left?.type === NodeTypes.ACCESS &&
            value.left.identifier?.name != null
        ) {
            names.add(value.left.identifier.name);
        }

        if (
            value.type === NodeTypes.FUNCTION_CALL &&
            value.identifier?.name !== S.LENGTH
        ) {
            for (const argument of value.arguments ?? []) {
                if (argument?.type === NodeTypes.IDENTIFIER) {
                    names.add(argument.name);
                }
            }
        }

        for (const [key, item] of Object.entries(value)) {
            if (key !== "location") {
                visit(item);
            }
        }
    };

    visit(node);

    return names;
}

// Al encadenar vueltas sólo reutilizamos longitudes estables. Una
// escritura indexada puede crecer por alias; una llamada ajena puede
// esconder ese mismo efecto. Un ciclo interno tiene su propia prueba.
function composable(node, changedNames) {
    if (node == null || typeof node !== "object") return true;
    if (node.type === NodeTypes.FOR_STATEMENT ||
        node.type === NodeTypes.ASSIGNMENT && node.left?.type !== NodeTypes.IDENTIFIER) {
        return false;
    }
    if (node.type === NodeTypes.FUNCTION_CALL) {
        const name = node.identifier?.name;
        if (roundingOf(name) == null && name !== S.LENGTH) return false;
        if (name === S.LENGTH && changedNames.has(node.arguments?.[0]?.name)) return false;
    }
    return Object.entries(node).every(([key, child]) =>
        key === "location" || child?.type !== NodeTypes.WHILE_STATEMENT &&
            composable(child, changedNames)
    );
}
