import { addAffine, constantAffine, isConstant, scaleAffine, subtractAffine } from "./AffineForm.js";
import { CostExpressionKind as Kind } from "./CostExpression.js";

/**
 * Forma afín de una expresión de costo: sumas, restas y productos por
 * constantes.
 *
 * @param {object} expression
 * @param {(part: object, read: (part: object) => object|null) => object|null} leaf
 *   La forma de cualquier otra parte (símbolos, llamadas, cocientes), o `null` si
 *   no la tiene.
 * @returns {object|null}
 */
export function affineOfCost(expression, leaf) {
    const read = part => affineOfCost(part, leaf);

    switch (expression.kind) {
        case Kind.CONSTANT:
            return constantAffine(expression.value);
        case Kind.GROUP:
            return read(expression.expression);
        case Kind.SUM: {
            const forms = expression.terms.map(read);

            return forms.includes(null) ? null : forms.reduce(addAffine);
        }
        case Kind.DIFFERENCE: {
            const left = read(expression.left);
            const right = read(expression.right);

            return left == null || right == null ? null : subtractAffine(left, right);
        }
        case Kind.PRODUCT:
            return productOf(expression.factors.map(read));
        default:
            return leaf(expression, read);
    }
}

/** Producto de formas afines si a lo sumo una no es constante. */
function productOf(forms) {
    if (forms.includes(null)) {
        return null;
    }

    const variable = forms.filter(form => !isConstant(form));

    if (variable.length > 1) {
        return null;
    }

    const factor = forms
        .filter(isConstant)
        .reduce((total, form) => total * form.constant, 1);

    return variable.length === 0 ? constantAffine(factor) : scaleAffine(variable[0], factor);
}
