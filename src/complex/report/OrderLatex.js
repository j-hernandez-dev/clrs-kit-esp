import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { growthTermFactors } from "../asymptotic/OrderExpression.js";
import { formatCostExpressionLatex } from "./CostExpressionLatexFormatter.js";

const OPERATORS = Object.freeze({ "Θ": "\\Theta", "Ω": "\\Omega", "O": "\\mathcal{O}" });
/** Un nombre de varias letras o un factorial no se pueden juntar con lo que los rodea. */
const NEEDS_DOT = /\\mathrm|!/u;

/**
 * La fórmula de una conclusión, a partir de la estructura del orden.
 *
 * @param {object|null} order
 * @param {"Θ"|"O"|"Ω"|null} operator
 */
export function orderLatex(order, operator) {
    if (order?.known !== true || operator == null) {
        return "\\text{No determinado}";
    }

    const isSingle = order.terms.length === 1;

    return `${OPERATORS[operator]}\\left(${order.terms.map(term => termLatex(term, isSingle)).join(" + ")}\\right)`;
}

function termLatex(term, isSingle) {
    const factors = growthTermFactors(term);
    // `Θ(r - p)` no necesita más paréntesis; `n (r - p)` y `(q - p) + (r - q)`, sí.
    const isAlone = isSingle && factors.length === 1;
    const latex = factors.map(({ expression, exponent }) => {
        if (exponent !== 1) {
            return formatCostExpressionLatex(Cost.power(expression, Cost.constant(exponent)));
        }

        return formatCostExpressionLatex(expression.kind === CostExpressionKind.DIFFERENCE && !isAlone
            ? Cost.group(expression)
            : expression);
    });

    return latex.length === 0
        ? "1"
        : latex.join(latex.some(factor => NEEDS_DOT.test(factor)) ? " \\cdot " : " ");
}
