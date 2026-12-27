import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { unwrapGroup } from "../ast/expressions/GroupExpressionNode.js";
import { describeExpression } from "../ast/utils/ExpressionText.js";
import { SemanticError } from "../errors/SemanticError.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { findSimilarName } from "../text/SimilarName.js";
import { namesLibrary } from "./LibraryTypeRules.js";
import { isAmbiguousStructure, isStructure } from "./SemanticSymbol.js";
import { describeKinds, ValueType } from "./ValueTypes.js";

const fieldNames = ({ fields }) => fields.map(({ field }) => field.name);

/** Como se lee la longitud de un arreglo en el libro y en muchos lenguajes. */
const LENGTH_FIELDS = new Set(["longitud", "length"]);

/**
 * Busca los usos de `nodo.campo` que fallarían siempre. Lo demás se comprueba al
 * ejecutar: una variable puede apuntar a una estructura u otra según el momento.
 *
 * @param {import("./ValueTypes.js").ValueTypes} types
 * @param {{
 *   librariesFrom: (sourceId: string|null) => ReadonlySet<string>,
 *   structuresFrom: (sourceId: string|null) => ReadonlyMap<any, any>,
 *   findHidden: (field: string) => { name: string, file: string }|null,
 *   report: (error: SemanticError) => void
 * }} context
 * `findHidden`: una estructura con ese campo en un archivo que quien lo usa no ve.
 */
export function checkFields(types, { librariesFrom, structuresFrom, findHidden, report }) {
    /** Lo que ve cada archivo: sus estructuras y los campos de todas ellas. */
    const views = new Map();
    const viewFrom = sourceId => {
        if (!views.has(sourceId)) {
            const structures = structuresFrom(sourceId);

            views.set(sourceId, {
                structures,
                names: new Set([...structures.values()].flatMap(fieldNames)),
                hasLibrary: librariesFrom(sourceId).has(LibraryModule.MEMORY),
                findHidden
            });
        }

        return views.get(sourceId);
    };

    for (const access of types.fieldAccesses) {
        const error = explainAccess(access, types, viewFrom(access.node.location?.sourceId ?? null));

        if (error !== null) { report(error); }
    }

    for (const call of types.calls) {
        if (namesLibrary(call.identifier, types.getSymbol, M.OFFSET) && !isFieldOfStructure(call.arguments[0], types)) {
            report(SemanticError.fieldExpected(call.arguments[0] ?? call));
        }
    }
}

/** Por qué falla siempre un acceso, o null. */
function explainAccess({ node, parent }, types, { structures, names, hasLibrary, findHidden }) {
    const { object, field, indexes } = node;
    const owner = describeExpression(unwrapGroup(object));

    if (LENGTH_FIELDS.has(field.name) && !names.has(field.name)) {
        return SemanticError.lengthIsFunction(node, owner);
    }

    if (!hasLibrary) {
        // En `a.b.c` se explica una vez, desde fuera.
        return parent?.type === N.FIELD_ACCESS ? null : SemanticError.fieldNotIncluded(node, describeExpression(node));
    }

    if (object.type === N.IDENTIFIER && isAmbiguousStructure(types.getSymbol(object))) {
        return null;
    }

    if (namesStructure(object, types)) {
        const own = fieldNames(structures.get(types.getSymbol(object)));

        // Lo que no es `Desplazamiento(Nodo.campo)` intenta usar la estructura como si fuera un puntero.
        return parent?.type !== N.FUNCTION_CALL || !namesLibrary(parent.identifier, types.getSymbol, M.OFFSET)
            ? SemanticError.structureIsNotPointer(object, field.name)
            : own.includes(field.name) ? null : SemanticError.unknownField(field, findSimilarName(field.name, own), object.name);
    }

    const type = types.typeOf(object);

    if (type !== 0 && !types.mayBePointer(type, true)) {
        return SemanticError.fieldOfValue(node, owner, describeKinds(type));
    }

    if (!names.has(field.name)) {
        const hidden = findHidden(field.name);

        return hidden === null
            ? SemanticError.unknownField(field, findSimilarName(field.name, names))
            : SemanticError.hiddenField(field, hidden);
    }

    const kinds = types.typeOfField(field.name);
    const isWrite = parent?.type === N.READ_STATEMENT || (parent?.type === N.ASSIGNMENT && parent.left === node);

    // Tiene posiciones un puntero a otro bloque. Un carácter es una cadena: la suya se puede leer.
    return indexes.length > 0 && (kinds & (ValueType.POINTER | (isWrite ? 0 : ValueType.STRING))) === 0
        ? SemanticError.fieldNotIndexable(node, `${describeExpression(object)}.${field.name}`, describeKinds(kinds))
        : null;
}

const namesStructure = (node, types) => node.type === N.IDENTIFIER && isStructure(types.getSymbol(node));

const isFieldOfStructure = (node, types) =>
    node?.type === N.FIELD_ACCESS && node.indexes.length === 0 && namesStructure(node.object, types);
