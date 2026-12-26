import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { LENGTH_VALUE, libraryCallContract } from "../LibraryCallContracts.js";
import { COST_UNIT } from "../algebra/CostUnit.js";
import { functionOfCost, isCostName } from "../algebra/CostName.js";
import { InternalCall } from "../algebra/InternalCall.js";

// Un auxiliar de una sola expresión puede consumir el ancho de M[i].
// Su costo se especializa dentro del sumando, no en el sitio original:
// el informe conserva la llamada y no cobra dos veces sus argumentos.
function helperWork(expr, functions) {
    const fn = functions.get(functionOfCost(expr.name));
    if (!fn || fn.body.statements.length !== 1 || fn.parameters.length > expr.args.length) return expr;
    const [statement] = fn.body.statements;
    if (statement.type !== T.RETURN_STATEMENT) return expr;
    const sizes = {
        length(name) {
            const index = fn.parameters.findIndex(param => param.identifier.name === name);
            const value = expr.args[index];
            return value?.kind === "call" && value.name === LENGTH_VALUE ? value.args[0] : null;
        },
        rows: () => null,
        number: () => null,
        // Lo que recibe es la fila que declara el parámetro: con un solo `[]`, sus elementos son escalares.
        holdsArrays({ arguments: [argument] }) {
            const parameter = fn.parameters.find(param => param.identifier.name === unwrapGroup(argument).name);
            return parameter == null || (parameter.dimensions?.length ?? 0) > 1;
        }
    };
    const terms = [COST_UNIT];
    for (const { node, guards } of evaluatedCalls(statement.expression)) {
        if (guards.length || functions.has(node.identifier.name)) return expr;
        const contract = libraryCallContract(node, sizes);
        if (!contract || contract.low !== contract.high || contract.high.kind === "unknown") return expr;
        terms.push(contract.high);
    }
    return terms.length === 1 ? terms[0] : Cost.sum(terms);
}

function hasWidth(node) {
    if (node.kind === "call") return node.name === InternalCall.ROW_WIDTH || node.args.some(hasWidth);
    if (node.kind === "group") return hasWidth(node.expression);
    return (node.terms ?? node.factors ?? node.expressions ?? []).some(hasWidth);
}

export function projectRowHelpers(term, functions) {
    if (!functions?.size || !hasWidth(term)) return term;
    function project(node) {
        if (node.kind === "sum") return Cost.sum(node.terms.map(project));
        if (node.kind === "product") return Cost.product(node.factors.map(project));
        if (node.kind === "group") return Cost.group(project(node.expression));
        return node.kind === "call" && isCostName(node.name) ? helperWork(node, functions) : node;
    }
    return project(term);
}
