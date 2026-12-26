import {
    CostExpressionFactory as Cost
} from "./algebra/CostExpressionFactory.js";
import {
    formatCostExpression
} from "./algebra/CostExpressionFormatter.js";
import {
    StandardLibraryCost
} from "../standard-library/StandardLibraryCatalog.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { GUI_VOLUME_MEASURE } from "../standard-library/gui/GuiCostCatalog.js";
import { COST_UNIT } from "./algebra/CostUnit.js";

const C = COST_UNIT;
const K = Cost.symbol("k");
const M = Cost.symbol("m");
const N = Cost.symbol("n");
// La fachada sin sitio de llamada conserva los nombres históricos. Durante
// el análisis el tamaño ya es una expresión del programa, nunca la local n.
export function scaledLibraryCost(model, size) {
    if (model === StandardLibraryCost.CONSTANT) return C;
    if (size.kind === "constant" && size.value <= 1) return C;
    if (model === StandardLibraryCost.N_LOG_N) {
        return Cost.group(Cost.product([size, Cost.logarithm(size)]));
    }
    if (model === StandardLibraryCost.TWO_N) {
        return Cost.group(Cost.product([Cost.constant(2), size]));
    }
    return size;
}

const COST_EXPRESSIONS =
    Object.freeze({
        [StandardLibraryCost.CONSTANT]:
            C,
        [StandardLibraryCost.LINEAR_N]:
            N,
        [StandardLibraryCost.LINEAR_M]:
            M,
        [StandardLibraryCost.LINEAR_K]:
            K,
        [StandardLibraryCost.N_LOG_N]:
            scaledLibraryCost(StandardLibraryCost.N_LOG_N, N),
        [StandardLibraryCost.TWO_N]:
            scaledLibraryCost(StandardLibraryCost.TWO_N, N)
    });

/**
 * Contrato estructurado utilizado por el analizador.
 */
export function costSubstitution(name) {
    const definition =
        getStandardLibraryContract(
            name
        );

    if (definition?.capability === "gui") {
        const model = definition.cost;
        if (model.kind === "constant") { return C; }
        if (model.kind === "volume") {
            return Cost.sum([C, ...model.arguments.map(index =>
                Cost.call(GUI_VOLUME_MEASURE, [Cost.symbol(definition.parameters[index].name)]))]);
        }
        return Cost.unknown(`GUI: ${name}: ${model.detail} Modelo: ${model.formula}.`);
    }

    return definition == null
        ? null
        : COST_EXPRESSIONS[
            definition.cost
        ] ??
        null;
}

/**
 * Fachada textual histórica.
 */
export function substitution(name) {
    const expression =
        costSubstitution(name);

    return expression == null
        ? null
        : formatCostExpression(
            expression
        );
}
