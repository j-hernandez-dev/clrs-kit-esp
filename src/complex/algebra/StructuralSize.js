import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { InternalCall } from "./InternalCall.js";

// Medidas internas del informe, no funciones del lenguaje. Una fila ligada
// al índice de un ciclo NO es una dimensión independiente de la entrada.

export function isStructuralSize(expression) {
    if (expression?.kind !== "call" || expression.args[0]?.kind !== "symbol") return false;
    const level = expression.args[1];
    return (expression.name === InternalCall.CELL_COUNT && (expression.args.length === 1 ||
        (expression.args.length === 2 && level.kind === "constant" &&
            Number.isSafeInteger(level.value) && level.value >= 3))) ||
        (expression.name === InternalCall.ROW_WIDTH && expression.args.length === 2 &&
            expression.args[1].kind === "constant");
}

export function cellTotal(matrix, depth = 2) {
    return Cost.call(InternalCall.CELL_COUNT, depth === 2 ? [matrix] : [matrix, Cost.constant(depth)]);
}

export function rowMeasures(matrix) {
    if (matrix.kind === "call" && matrix.name === InternalCall.ROW_WIDTH) return {
        count: matrix, total: cellTotal(matrix)
    };
    if (matrix.kind === "symbol") return {
        count: Cost.call(S.LENGTH, [matrix]),
        total: cellTotal(matrix)
    };
    if (matrix.kind === "call" && matrix.name === InternalCall.ROW_LENGTHS) return {
        count: Cost.constant(matrix.args.length),
        total: Cost.sum(matrix.args)
    };
    return null;
}
