import { MemoryFunctionName as M } from "../../standard-library/LibraryNames.js";
import { StandardLibraryCost } from "../../standard-library/StandardLibraryCatalog.js";
import { getStandardLibraryContract } from "../../standard-library/StandardLibraryContracts.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { someCostPart } from "../algebra/CostExpressionParts.js";
import { COST_UNIT } from "../algebra/CostUnit.js";
import { MemoryReason } from "./MemoryExplanations.js";
import { MemoryName } from "./MemoryNames.js";

/** Pueden terminar en el primer elemento: al encontrar una diferencia o el valor, o si el bloque crece donde está. */
const MAY_END_EARLY = new Set([M.COMPARE, M.FIND, M.RESIZE]);
const COUNT_PARAMETER = "cantidad";
const FREE = Cost.constant(0);

/**
 * Trabajo propio de una función de `clrs.lib.mem`, según su contrato. Lo que además libera es otra llamada.
 *
 * @param {any} call
 * @param {{ valueOf: (argument: any, call: any) => any }} facts `valueOf`: lo que vale un argumento, en función de la entrada
 * @returns {{ low: object, high: object, at?: (oracle: any) => { low: object, high: object } }}
 */
export function memoryCallContract(call, { valueOf }) {
    const own = ownWork(call, valueOf);

    if (call.reason === undefined) { return own; }

    const released = Cost.unknown(call.reason, MemoryReason.RELEASED);
    // Si tampoco se conoce lo demás, esto lo explica mejor.
    const withReleased = cost => cost === FREE || cost.kind === CostExpressionKind.UNKNOWN ? released : Cost.sum([cost, released]);
    const high = withReleased(own.high);

    // Además libera algo, y no se sabe cuánto.
    return { low: own.low === own.high ? high : withReleased(own.low), high };
}

function ownWork(call, valueOf) {
    const { name } = call.identifier;

    if (name === MemoryName.WRITE || name === MemoryName.RELEASE) { return exact(FREE); }

    switch (getStandardLibraryContract(name).cost) {
        case StandardLibraryCost.LINEAR_K: {
            const high = elements(countArgument(call), call, valueOf);

            return !MAY_END_EARLY.has(name) ? exact(high) : { low: COST_UNIT, high, at: oracle => ofWitness(call, oracle, high) };
        }
        case StandardLibraryCost.LINEAR_N:
            return exact(elements(call.arguments[1], call, valueOf));
        default:
            return exact(COST_UNIT);
    }
}

/** Si se conoce lo que hay en el bloque, dónde termina. */
function ofWitness(call, oracle, high) {
    const { identifier: { name }, arguments: values } = call;
    const isFound = name === M.FIND ? oracle.lookup?.(call) ?? null : name === M.COMPARE && oracle.hasSameContents?.(values) ? false : null;

    return isFound === null ? { low: COST_UNIT, high } : exact(isFound ? COST_UNIT : high);
}

/** Con cuántos elementos trabaja, si su costo depende de ello. */
export function countArgument({ identifier, arguments: values }) {
    const { cost, parameters } = getStandardLibraryContract(identifier.name) ?? {};

    return cost === StandardLibraryCost.LINEAR_K ? values[parameters.findIndex(({ name }) => name === COUNT_PARAMETER)] : undefined;
}

const exact = cost => ({ low: cost, high: cost });

/** Un paso por elemento. Sin `cantidad`, sólo hay uno. */
function elements(argument, call, valueOf) {
    if (argument === undefined) { return COST_UNIT; }

    const count = valueOf(argument, call);

    if (count.kind === CostExpressionKind.CONSTANT) { return count.value <= 1 ? COST_UNIT : count; }

    return someCostPart(count, part => part.kind === CostExpressionKind.UNKNOWN)
        ? Cost.unknown(`No se conoce con cuántos elementos trabaja «${call.identifier.name}».`, MemoryReason.COUNT)
        : Cost.maximum([Cost.constant(0), count]);
}
