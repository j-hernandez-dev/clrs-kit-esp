import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { constantAffine, isConstant, subtractAffine } from "../algebra/AffineForm.js";
import { FLIPPED_COMPARISON, isComparison } from "../ir/ComparisonOperators.js";
import { logicalValue } from "../ir/ExpressionEvaluation.js";
import { FactContext } from "./FactContext.js";
import { isPoolValue } from "./FunctionInputs.js";

/** Valor de una condición con los datos de una entrada testigo. */

export function createOracle(id, label, facts, values) {
    return Object.freeze({
        id,
        label,
        // Valor de los elementos de un arreglo constante.
        pool: values?.pool ?? null,
        extreme: values?.extreme === true,
        // En un arreglo de entrada uniforme sin escrituras se conoce tanto
        // el acierto en la primera posición como la ausencia del elemento.
        lookup: call => {
            const [array, needle] = call.arguments;
            if (values == null || values.order || values.family || !facts.lookupArrays.has(array?.name)) return null;
            if (needle?.type === NodeTypes.NUMBER_LITERAL) return values.pool === Number(needle.value);
            if (needle?.type === NodeTypes.IDENTIFIER &&
                (facts.valueParameters.has(needle.name) || facts.freeScalars.has(needle.name))) {
                return values.pool === values.scalar;
            }
            return null;
        },
        // Si dos de esos arreglos tienen lo mismo.
        hasSameContents: ([left, right]) => values != null && !values.order && !values.family &&
            [left, right].every(array => facts.lookupArrays.has(array?.name)),
        evaluate: (condition, context = FactContext.empty()) =>
            evaluateCondition(condition, facts, values, context),
        // Sin suponer que los parámetros crecen: sólo que no son negativos.
        evaluateAnySize: (condition, context = FactContext.empty()) =>
            evaluateCondition(condition, { ...facts, measures: facts.measures.fromZero }, values, context)
    });
}

function evaluateCondition(node, facts, values, context) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            return evaluateCondition(node.expression, facts, values, context);
        case NodeTypes.LOGICAL_NOT: {
            const operand = evaluateCondition(node.operand, facts, values, context);

            return operand == null ? null : !operand;
        }
        case NodeTypes.LOGICAL_EXPRESSION: {
            return logicalValue(node.operator,
                evaluateCondition(node.left, facts, values, context),
                () => evaluateCondition(node.right, facts, values, context));
        }
        case NodeTypes.BOOLEAN_LITERAL:
            return node.value === "TRUE" || node.value === true;
        case NodeTypes.IDENTIFIER:
            if (values?.family) return values.family.flag(node.name);
            return facts.freeFlags.has(node.name) && values != null
                ? values.flag
                : null;
        case NodeTypes.BINARY_EXPRESSION:
            return isComparison(node.operator)
                ? compareTerms(
                    node.operator,
                    termValue(node.left, facts, values, context),
                    termValue(node.right, facts, values, context),
                    facts,
                    values,
                    context
                )
                : null;
        default:
            return null;
    }
}

/**
 * Valor de un operando:
 *
 * - `finite`: un número fijo (valor del pool o escalar libre de un testigo
 *   constante, o una constante);
 * - `origin`: bajo un testigo ordenado, un valor copiado de la entrada con
 *   cotas afines de su origen;
 * - `affine`: una expresión afín en variables y medidas.
 */
function termValue(node, facts, values, context) {
    if (values?.family) {
        const affine = values.family.term(node, context);
        if (affine == null) return null;
        return isConstant(affine) ? finite(affine.constant) : { kind: "affine", affine };
    }
    const ordered = values?.order != null;

    if (ordered) {
        const origin = context.originOf(node);

        if (origin != null) {
            return { kind: "origin", ...origin };
        }
    }

    if (isPoolValue(node, facts.poolArrays, facts.poolVariables)) {
        return values == null || ordered ? null : finite(values.pool);
    }

    if (
        node?.type === NodeTypes.IDENTIFIER &&
        (facts.freeScalars.has(node.name) || facts.valueParameters.has(node.name))
    ) {
        return values == null || ordered ? null : finite(values.scalar);
    }

    if (
        node?.type === NodeTypes.IDENTIFIER &&
        facts.freeFlags.has(node.name)
    ) {
        return null;
    }

    const affine = context.affineOf(node);

    if (affine == null) {
        return null;
    }

    return isConstant(affine)
        ? finite(affine.constant)
        : { kind: "affine", affine };
}

function finite(value) {
    return { kind: "finite", value };
}

function compareTerms(operator, left, right, facts, values, context) {
    if (left == null || right == null) {
        return null;
    }

    if (left.kind === "finite" && right.kind === "finite") {
        return compareNumbers(operator, left.value, right.value);
    }

    const { measures } = facts;

    if (left.kind === "origin" || right.kind === "origin") {
        if (left.kind === "origin" && right.kind === "origin") {
            // En el testigo ascendente el valor crece con el origen; en el
            // descendente, decrece.
            return compareOrigins(
                values.order > 0 ? operator : FLIPPED_COMPARISON[operator],
                left,
                right,
                context,
                measures
            );
        }

        // Todo valor ordenado vale al menos H, mayor que las constantes
        // menores que H.
        const other = left.kind === "origin" ? right : left;

        if (other.kind !== "finite" || other.value >= values.pool) {
            return null;
        }

        return compareNumbers(
            operator,
            left.kind === "origin" ? 1 : -1,
            0
        );
    }

    return context.decide(
        operator,
        subtractAffine(asAffine(left), asAffine(right)),
        measures
    );
}

/**
 * Decide `origen(izquierdo) ⋈ origen(derecho)` con las cotas de ambos. Dos
 * valores con el mismo origen son iguales y con orígenes distintos, distintos.
 */
function compareOrigins(operator, left, right, context, isMeasure) {
    const holds = (bounds, others, relation) =>
        bounds.some(bound =>
            others.some(other =>
                context.decide(
                    relation,
                    subtractAffine(bound, other),
                    isMeasure
                ) === true
            )
        );
    const greater = holds(left.lows, right.highs, ">");
    const greaterOrEqual = holds(left.lows, right.highs, ">=");
    const less = holds(left.highs, right.lows, "<");
    const lessOrEqual = holds(left.highs, right.lows, "<=");

    switch (operator) {
        case ">":
            return greater ? true : lessOrEqual ? false : null;
        case ">=":
            return greaterOrEqual ? true : less ? false : null;
        case "<":
            return less ? true : greaterOrEqual ? false : null;
        case "<=":
            return lessOrEqual ? true : greater ? false : null;
        case "==":
            return greater || less
                ? false
                : greaterOrEqual && lessOrEqual
                    ? true
                    : null;
        case "!=":
            return greater || less
                ? true
                : greaterOrEqual && lessOrEqual
                    ? false
                    : null;
        default:
            return null;
    }
}

function compareNumbers(operator, left, right) {
    switch (operator) {
        case "<":
            return left < right;
        case "<=":
            return left <= right;
        case ">":
            return left > right;
        case ">=":
            return left >= right;
        case "==":
            return left === right;
        case "!=":
            return left !== right;
        default:
            return null;
    }
}

function asAffine(term) {
    return term.kind === "affine"
        ? term.affine
        : constantAffine(term.value);
}
