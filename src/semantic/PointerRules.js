import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { describeExpression } from "../ast/utils/ExpressionText.js";
import { SemanticError } from "../errors/SemanticError.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { describeKinds } from "./ValueTypes.js";

/**
 * Busca los usos de `*` y de `Direccion` que fallarían siempre. Lo demás se
 * comprueba al ejecutar.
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
        const symbol = types.getSymbol(call.identifier);

        if (call.identifier.name !== M.ADDRESS || symbol?.library == null || symbol.declarations.length > 0) { continue; }

        const [place] = call.arguments;

        if (place?.type !== N.ACCESS && place?.type !== N.DEREFERENCE) {
            report(SemanticError.placeExpected(place ?? call, place?.type === N.IDENTIFIER ? place.name : null));
        }
    }
}
