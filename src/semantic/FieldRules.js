import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { unwrapGroup } from "../ast/expressions/GroupExpressionNode.js";
import { describeExpression } from "../ast/utils/ExpressionText.js";
import { SemanticError } from "../errors/SemanticError.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { findSimilarName } from "../text/SimilarName.js";
import { explainMethodArguments } from "./CallRules.js";
import { namesLibrary } from "./LibraryTypeRules.js";
import { isAmbiguousStructure, isStructure } from "./SemanticSymbol.js";
import { describeKinds, ValueType } from "./ValueTypes.js";

const fieldNames = ({ fields }) => fields.map(({ field }) => field.name);

/** Como se lee la longitud de un arreglo en el libro y en muchos lenguajes. */
const LENGTH_FIELDS = new Set(["longitud", "length"]);

/**
 * Busca los usos de `nodo.campo` y de `nodo.Metodo()` que fallarían siempre. Lo demás se comprueba al
 * ejecutar: una variable puede apuntar a una estructura u otra según el momento.
 *
 * @param {import("./ValueTypes.js").ValueTypes} types
 * @param {{
 *   librariesFrom: (sourceId: string|null) => ReadonlySet<string>,
 *   structuresFrom: (sourceId: string|null) => ReadonlyMap<any, any>,
 *   methodsOf: (structure: any) => ReadonlyMap<string, any>,
 *   methodsFrom: (sourceId: string|null, name: string) => readonly any[],
 *   findHidden: (field: string) => { name: string, file: string }|null,
 *   findHiddenMethod: (name: string) => { name: string, file: string }|null,
 *   findFunction: (name: string, sourceId: string|null) => any,
 *   report: (error: SemanticError) => void
 * }} context
 * `findHidden` y `findHiddenMethod`: una estructura con ese campo, o con ese método, en un
 * archivo que quien lo usa no ve. `findFunction`: si un archivo ve una función con ese nombre.
 */
export function checkFields(types, { librariesFrom, structuresFrom, methodsOf, methodsFrom, report, ...search }) {
    /** Lo que ve cada archivo: sus estructuras, y los campos y los métodos de todas ellas. */
    const views = new Map();
    const viewFrom = sourceId => {
        if (!views.has(sourceId)) {
            const structures = structuresFrom(sourceId);

            views.set(sourceId, {
                structures,
                names: new Set([...structures.values()].flatMap(fieldNames)),
                methods: new Set([...structures.keys()].flatMap(structure => [...methodsOf(structure).keys()])),
                hasLibrary: librariesFrom(sourceId).has(LibraryModule.MEMORY),
                methodsNamed: name => methodsFrom(sourceId, name).flatMap(symbol =>
                    types.functions.filter(({ identifier }) => types.getSymbol(identifier) === symbol)),
                hasFunction: name => search.findFunction(name, sourceId),
                ...search
            });
        }

        return views.get(sourceId);
    };

    for (const access of types.fieldAccesses) {
        const error = explainAccess(access, types, viewFrom(access.node.location?.sourceId ?? null));

        if (error !== null) { report(error); }
    }

    for (const call of types.methodCalls) {
        const error = explainCall(call, types, viewFrom(call.node.location?.sourceId ?? null));

        if (error !== null) { report(error); }
    }

    for (const call of types.calls) {
        const [field] = call.arguments;

        // De un argumento que falta avisa `checkCalls`.
        if (field !== undefined && namesLibrary(call.identifier, types.getSymbol, M.OFFSET) && !isFieldOfStructure(field, types)) {
            report(SemanticError.fieldExpected(field));
        }
    }
}

/** Por qué falla siempre un acceso, o null. */
function explainAccess({ node, parent }, types, { structures, names, methods, hasLibrary, findHidden }) {
    const { object, field, indexes } = node;
    const owner = describeExpression(unwrapGroup(object));

    if (LENGTH_FIELDS.has(field.name) && !names.has(field.name)) {
        return SemanticError.lengthIsFunction(node, owner);
    }

    if (!hasLibrary) {
        // En `a.b.c` se explica una vez, desde fuera.
        return isOwner(node, parent) ? null : SemanticError.fieldNotIncluded(node, describeExpression(node));
    }

    if (object.type === N.IDENTIFIER && isAmbiguousStructure(types.getSymbol(object))) {
        return null;
    }

    if (namesStructure(object, types)) {
        const own = fieldNames(structures.get(types.getSymbol(object)));

        if (methods.has(field.name) && !own.includes(field.name)) { return SemanticError.methodOfStructure(object, field.name); }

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
        if (methods.has(field.name)) { return SemanticError.methodIsNotValue(field, owner); }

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

/** Por qué falla siempre la llamada a un método, o null. */
function explainCall({ node, parent }, types, { names, methods, methodsNamed, hasLibrary, hasFunction, findHiddenMethod }) {
    const { object, method, arguments: values } = node;
    const owner = describeExpression(unwrapGroup(object));

    if (LENGTH_FIELDS.has(method.name) && !methods.has(method.name)) {
        return SemanticError.lengthIsFunction(node, owner);
    }

    if (!hasLibrary) {
        return isOwner(node, parent) ? null : SemanticError.methodCallNotIncluded(node, describeExpression(node));
    }

    if (object.type === N.IDENTIFIER && isAmbiguousStructure(types.getSymbol(object))) {
        return null;
    }

    if (namesStructure(object, types)) {
        return SemanticError.methodOfStructure(object, method.name, { isStatement: parent?.type === N.PROGRAM });
    }

    const type = types.typeOf(object);

    if (type !== 0 && !types.mayBePointer(type, true)) {
        return SemanticError.methodOfValue(node, owner, describeKinds(type));
    }

    if (methods.has(method.name)) { return explainMethodArguments(node, methodsNamed(method.name)); }
    if (names.has(method.name)) { return SemanticError.fieldIsNotMethod(method, owner); }

    const hidden = findHiddenMethod(method.name);

    return hidden !== null
        ? SemanticError.hiddenMethod(method, hidden)
        : SemanticError.unknownMethod(method, {
            similar: findSimilarName(method.name, methods),
            call: hasFunction(method.name) ? `${method.name}(${[owner, ...values.map(describeExpression)].join(", ")})` : null
        });
}

/** Si algo va antes de un punto: en `a.F().G()` se explica una vez, desde fuera. */
const isOwner = (node, parent) => (parent?.type === N.FIELD_ACCESS || parent?.type === N.METHOD_CALL) && parent.object === node;

const namesStructure = (node, types) => node.type === N.IDENTIFIER && isStructure(types.getSymbol(node));

const isFieldOfStructure = (node, types) =>
    node.type === N.FIELD_ACCESS && node.indexes.length === 0 && namesStructure(node.object, types);
