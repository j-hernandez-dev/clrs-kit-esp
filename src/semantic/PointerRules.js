import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { describeExpression } from "../ast/utils/ExpressionText.js";
import { SemanticError } from "../errors/SemanticError.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { namesLibrary } from "./LibraryTypeRules.js";
import { describeKinds, ValueType } from "./ValueTypes.js";

/** Lo que nombra un sitio de la memoria. */
const POSITIONS = [N.ACCESS, N.DEREFERENCE, N.FIELD_ACCESS];

/**
 * Busca los usos de `*`, de `Direccion` y de `Transferir` que fallarían siempre. Lo
 * demás se comprueba al ejecutar.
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

        if (namesLibrary(call.identifier, types.getSymbol, M.ADDRESS) && !POSITIONS.includes(place?.type)) {
            report(SemanticError.placeExpected(place ?? call, place?.type === N.IDENTIFIER ? place.name : null));
        } else if (namesLibrary(call.identifier, types.getSymbol, M.TRANSFER)) {
            const error = explainTransfer(call, types);

            if (error !== null) { report(error); }
        }
    }
}

/** Por qué falla siempre un `Transferir`, o null. */
function explainTransfer(call, types) {
    const [place] = call.arguments;

    if (place?.type !== N.IDENTIFIER && !POSITIONS.includes(place?.type)) {
        return SemanticError.ownerExpected(place ?? call, place?.type === N.FUNCTION_CALL ? place.identifier.name : null);
    }

    const type = types.typeOf(place);

    // De `NULO` no hay nada que transferir, pero no es un error.
    return type === 0 || (type & ValueType.NULL) !== 0 || types.mayBePointer(type, true)
        ? null
        : SemanticError.valueNotOwned(place, describeExpression(place), describeKinds(type));
}
