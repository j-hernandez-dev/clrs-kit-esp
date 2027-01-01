import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { constantAffine, subtractAffine } from "../algebra/AffineForm.js";
import { isComparison } from "../ir/ComparisonOperators.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import { toAffine } from "../scenario/AffineReading.js";
import { FactContext } from "../scenario/FactContext.js";
import { addAffine, scaleAffine } from "./AffineExpression.js";
import { reachesBase } from "./IntegerDescent.js";
import {
    affineFromAst,
    conditionAtScale,
    EPSILON,
    guardOf,
    logicalValue,
    normalizeZero,
    proportionalToMeasure
} from "./ConditionAtScale.js";
import { classifyConstraintAtScale } from "./RecurrencePathScaleAnalysis.js";

/** Caso base de una recursión: qué valores de la medida la detienen. */

export function pathBoundaryKind(
    constraints,
    measure,
    loopScaleFacts
) {
    const kinds = constraints.flatMap(
        constraint => {
            const classification =
                classifyConstraintAtScale(
                    constraint,
                    measure,
                    loopScaleFacts
                );

            if (
                !classification.related
            ) {
                return [];
            }

            return [
                measureBoundaryKind(
                    guardOf(constraint),
                    measure
                )
            ];
        }
    );

    if (kinds.includes("threshold")) {
        return "threshold";
    }

    return kinds.includes("equality")
        ? "equality"
        : "unknown";
}

// Valores exactos de una guarda en la frontera entera. A diferencia de
// la clasificación a escala, no se aproxima Piso ni se ignoran datos:
// una condición independiente que no se conoce queda indeterminada.
function boundaryPredicate(source, measure, roots) {
    const node = semanticGuard(source);
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        const operand = boundaryPredicate(node.operand, measure, roots);
        return n => {
            const value = operand(n);
            return value == null ? null : !value;
        };
    }
    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left = boundaryPredicate(node.left, measure, roots);
        const right = boundaryPredicate(node.right, measure, roots);
        return n => logicalValue(node.operator, left(n), right(n));
    }
    if (node?.type !== NodeTypes.BINARY_EXPRESSION || !isComparison(node.operator)) return () => null;
    const left = toAffine(node.left);
    const right = toAffine(node.right);
    if (!left || !right) return () => null;
    const delta = subtractAffine(left, right);
    if (![delta.constant, ...Object.values(delta.coefficients)].every(Number.isSafeInteger)) return () => null;
    const relation = proportionalToMeasure(delta, measure.affine);
    if (!relation || !Number.isSafeInteger(relation.scale) || !Number.isSafeInteger(relation.offset)) {
        return () => null;
    }
    const root = -relation.offset / relation.scale;
    if (Number.isSafeInteger(root)) roots.add(root);
    return n => {
        const result = n === -Infinity ? -Math.sign(relation.scale) :
            n * relation.scale + relation.offset;
        if (!Number.isSafeInteger(result)) return null;
        return FactContext.empty().decide(node.operator, constantAffine(result));
    };
}

export function hasEqualityGuard(sites, measure) {
    const contains = node => {
        if (node?.type === NodeTypes.LOGICAL_NOT) return contains(node.operand);
        if (node?.type === NodeTypes.LOGICAL_EXPRESSION) return contains(node.left) || contains(node.right);
        return measureBoundaryKind(node, measure) === "equality";
    };
    return measure?.affine != null && sites.some(site =>
        site.constraints.some(c => contains(guardOf(c))));
}

/** Si una guarda del camino hasta la llamada no se cumple cuando la medida vale `size`. */
const isBlocked = (path, size) => path.some(({ test, truth }) => {
    const value = test(size);
    return value != null && value !== truth;
});

const guardsOf = (site, measure, roots) => site.constraints.map(item => ({
    truth: item.truth, test: boundaryPredicate(guardOf(item), measure, roots)
}));

/**
 * Una llamada que redondea puede dar el mismo valor que recibe, como `Techo(1 / 2)`, y una raíz se acerca a 1 sin bajar de ahí.
 * En esos casos el caso base se comprueba con los valores enteros, y no con su aproximación.
 */
export function needsIntegerProof(transitions) {
    return transitions.some(step => step?.kind === "power" || step?.kind === "division" && step.rounded);
}

export function roundedBoundary(sites, transitions, measure) {
    if (measure?.affine == null) return false;

    const isStopped = callGuards(sites, measure);

    return transitions.every(step => step?.kind !== "power" || step.rounded || isStopped(1, null)) &&
        (!transitions.some(step => step?.rounded) || reachesBase({
            calls: transitions.map(transition => ({ from: "", to: "", transition })),
            isStopped: (name, size, node) => isStopped(size, node)
        }));
}

/** Dice si con un valor de la medida no se llega a una llamada; sin ella, si no se llega a ninguna. */
export function callGuards(sites, measure) {
    const guards = new Map(sites.map(site => [site.node, guardsOf(site, measure, new Set())]));

    return (size, node) => guards.has(node)
        ? isBlocked(guards.get(node), size)
        : [...guards.values()].every(path => isBlocked(path, size));
}

// Todas las rutas deben detenerse en una franja de enteros al menos
// tan ancha como el mayor salto posible, incluso tras unir alternativas.
export function integerBoundary(sites, transitions, measure) {
    if (!sites.length || !measure?.affine || !transitions.length) return null;
    const steps = transitions.filter(t => t?.kind === "decrement");
    if (!steps.every(step => Number.isSafeInteger(step.amount) &&
        step.amount > 0)) return null;
    const roots = new Set();
    const guards = sites.map(site => guardsOf(site, measure, roots));
    const stops = n => guards.every(path => isBlocked(path, n));
    // Piso(r·n) con 0 < r < 1 llega a cero y no puede salir de él.
    // Un umbral exclusivamente negativo no basta para esta transición.
    if (steps.length !== transitions.length && !stops(0)) return null;
    if (stops(-Infinity)) return "Una guarda detiene todas las ramas por debajo de un umbral fijo.";
    const values = [...roots].filter(stops).sort((a, b) => a - b);
    const jump = Math.max(1, ...steps.map(step => step.amount));
    if (!Number.isSafeInteger(jump) || jump < 1 || jump > values.length) return null;
    const start = values[0];
    if (values[jump - 1] !== start + jump - 1) return null;
    return `Ningún salto de hasta ${jump} unidades puede cruzar los casos base consecutivos de ${start} a ${start + jump - 1}.`;
}

export function isBoundaryCompatible(
    basePaths,
    transitions,
    measure = null
) {
    if (
        basePaths.some(path =>
            path.boundaryKind ===
                "threshold"
        )
    ) {
        return true;
    }

    const equalityBoundary =
        basePaths.some(path =>
            path.boundaryKind ===
                "equality"
        );

    if (!equalityBoundary) {
        return false;
    }

    if (transitions.length === 0) {
        return false;
    }

    if (
        transitions.every(transition =>
            transition?.kind ===
                "decrement" &&
            Math.abs(
                transition.amount - 1
            ) < EPSILON
        )
    ) {
        return true;
    }

    // a % b deja |b| estrictamente menor y termina exactamente en 0.
    if (
        transitions.every(transition => transition?.kind === "euclid") &&
        equalityBoundaryValues(basePaths, measure).has(0)
    ) {
        return true;
    }

    // Piso(m / b), b > 1, lleva cualquier entero positivo a un entero menor y
    // no negativo: la medida termina exactamente en 0 sin saltarlo.
    return (
        transitions.every(transition =>
            transition?.kind === "division" &&
            transition.floor === true &&
            transition.ratio > 0 &&
            transition.ratio < 1 &&
            Math.abs(transition.offset ?? 0) < EPSILON
        ) &&
        equalityBoundaryValues(
            basePaths,
            measure
        ).has(0)
    );
}

/**
 * Valores de la medida en los que un camino base se detiene por igualdad
 * (`medida == c`).
 */
function equalityBoundaryValues(basePaths, measure) {
    const values = new Set();

    if (measure?.affine == null) {
        return values;
    }

    for (const path of basePaths) {
        if (path.boundaryKind !== "equality") {
            continue;
        }

        for (const constraint of path.constraints ?? []) {
            const condition = guardOf(constraint);
            const equality =
                condition?.type === NodeTypes.BINARY_EXPRESSION &&
                (
                    (condition.operator === "==" && constraint.truth) ||
                    (condition.operator === "!=" && !constraint.truth)
                );

            if (!equality) {
                continue;
            }

            const left = affineFromAst(condition.left);
            const right = affineFromAst(condition.right);

            if (left == null || right == null) {
                continue;
            }

            const relation = proportionalToMeasure(
                addAffine(left, scaleAffine(right, -1)),
                measure.affine
            );

            if (relation != null) {
                values.add(
                    normalizeZero(-relation.offset / relation.scale)
                );
            }
        }
    }

    return values;
}

function measureBoundaryKind(node, measure) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        return measureBoundaryKind(
            node.operand,
            measure
        );
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const kinds = [
            measureBoundaryKind(
                node.left,
                measure
            ),
            measureBoundaryKind(
                node.right,
                measure
            )
        ];

        return kinds.includes("threshold")
            ? "threshold"
            : kinds.includes("equality")
                ? "equality"
                : "unknown";
    }

    const classification = conditionAtScale(
        node,
        measure
    );

    if (!classification.related) {
        return "unknown";
    }

    return node?.type ===
        NodeTypes.BINARY_EXPRESSION &&
        (node.operator === "==" ||
            node.operator === "!=")
        ? "equality"
        : "threshold";
}
