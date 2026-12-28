import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { describeExpression } from "../ast/utils/ExpressionText.js";
import { SemanticError } from "../errors/SemanticError.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { namesLibrary } from "./LibraryTypeRules.js";
import { describeKinds, ValueType } from "./ValueTypes.js";

const LOANS = [M.LEND, M.LEND_MUTABLE, M.END_LOAN];
const SHARING = [M.SHARE, M.COUNT_OWNERS, M.WEAKEN, M.IS_ALIVE];
/** Lo que nombra un sitio de la memoria. */
const POSITIONS = [N.ACCESS, N.DEREFERENCE, N.FIELD_ACCESS];

/**
 * Busca los usos de `*`, de `Direccion`, de `Transferir`, de los préstamos y de los
 * bloques compartidos que fallarían siempre. Lo demás se comprueba al ejecutar.
 *
 * @param {import("./ValueTypes.js").ValueTypes} types
 * @param {{
 *   librariesFrom: (sourceId: string|null) => ReadonlySet<string>,
 *   report: (error: SemanticError) => void
 * }} context
 */
export function checkPointers(types, { librariesFrom, report }) {
    for (const { node, parent } of types.dereferences) {
        // En `**q` se explica una vez, desde fuera.
        if (parent?.type === N.DEREFERENCE) { continue; }

        const type = types.typeOf(node.pointer);
        const isPower = parent?.type === N.BINARY_EXPRESSION && parent.operator === "*" && parent.right === node;

        if (type !== 0 && !types.mayBePointer(type, true)) {
            report(SemanticError.pointerExpected(node, describeExpression(node.pointer), describeKinds(type), { isPower }));
        } else if (!librariesFrom(node.location?.sourceId ?? null).has(LibraryModule.MEMORY)) {
            report(SemanticError.pointerNotIncluded(node, describeExpression(node), { isPower }));
        }
    }

    for (const call of types.calls) {
        const [place] = call.arguments;

        // De un argumento que falta avisa `checkCalls`.
        if (place === undefined) { continue; }

        if (namesLibrary(call.identifier, types.getSymbol, M.ADDRESS) && !POSITIONS.includes(place.type)) {
            report(SemanticError.placeExpected(place, place.type === N.IDENTIFIER ? place.name : null));
        } else if (namesLibrary(call.identifier, types.getSymbol, M.TRANSFER)) {
            const error = explainTransfer(call, types);

            if (error !== null) { report(error); }
        } else if (!mayBeBlock(place, types)) {
            const isAny = names => names.some(name => namesLibrary(call.identifier, types.getSymbol, name));

            if (isAny(LOANS) || isAny(SHARING)) {
                report(SemanticError.valueNotLent(place, describeExpression(place), describeKinds(types.typeOf(place)), { isSharing: isAny(SHARING) }));
            }
        }
    }
}

/** Por qué falla siempre un `Transferir`, o null. */
function explainTransfer(call, types) {
    const [place] = call.arguments;

    if (place.type !== N.IDENTIFIER && !POSITIONS.includes(place.type)) {
        return SemanticError.ownerExpected(place,
            place.type === N.FUNCTION_CALL ? place.identifier.name : place.type === N.METHOD_CALL ? place.method.name : null);
    }

    return mayBeBlock(place, types)
        ? null
        : SemanticError.valueNotOwned(place, describeExpression(place), describeKinds(types.typeOf(place)));
}

/** De `NULO` no hay nada que transferir ni que prestar, pero no es un error. */
function mayBeBlock(node, types) {
    const type = types.typeOf(node);

    return type === 0 || (type & ValueType.NULL) !== 0 || types.mayBePointer(type, true);
}
