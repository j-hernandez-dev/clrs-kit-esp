import { NodeTypes as T } from "../ast/core/NodeTypes.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { LibraryModule } from "../standard-library/LibraryNames.js";
import { POINTER_ACCESS } from "./LibraryCallContracts.js";
import { unwrapGroup } from "./ir/SemanticExpression.js";

/**
 * Programa que analiza el motor de costos cuando hay punteros. Escribir en `*p`
 * cambia bloques que otras variables nombran, y `p + 1` es otro nombre del mismo
 * bloque: el motor no sigue esos cambios, así que no debe afirmar nada de una
 * función que los hace.
 *
 * Cada operación con punteros pasa a ser una llamada a `POINTER_ACCESS`, de costo
 * desconocido. Sin ellas es el mismo árbol; el del documento no se modifica.
 *
 * @param {any} ast Programa.
 * @param {import("../semantic/SemanticModel.js").SemanticModel|null} [semanticModel]
 */
export function isolatePointers(ast, semanticModel = null) {
    const hasLibrary = semanticModel?.librariesFrom?.().has(LibraryModule.MEMORY) ??
        ast.includes?.some(({ path }) => path?.value === LibraryModule.MEMORY);
    const pointers = hasLibrary ? pointersByFunction(ast) : new Map();
    let found = false;

    const call = (node, ...values) => {
        found = true;

        return {
            type: T.FUNCTION_CALL,
            identifier: { type: T.IDENTIFIER, name: POINTER_ACCESS, location: node.location },
            arguments: values.map(value => rebuild(value)).filter(value => value != null),
            location: node.location
        };
    };
    let owner = null;

    function rebuild(node) {
        if (Array.isArray(node)) { return node.map(rebuild); }
        if (node == null || typeof node !== "object") { return node; }
        if (node.type === T.DEREFERENCE) { return call(node, node.pointer); }
        if (node.type === T.ASSIGNMENT && node.left.type === T.DEREFERENCE) { return call(node, node.left.pointer, node.right); }
        if (node.type === T.READ_STATEMENT && node.identifiers.some(({ type }) => type === T.DEREFERENCE)) {
            return call(node, ...node.identifiers.map(target => target.type === T.DEREFERENCE ? target.pointer : target));
        }
        if (node.type === T.BINARY_EXPRESSION && "+-".includes(node.operator) &&
            [node.left, node.right].some(side => pointers.get(owner)?.has(unwrapGroup(side)?.name))) {
            return call(node, node.left, node.right);
        }

        const previous = owner;

        if (node.type === T.FUNCTION_DECLARATION) { owner = node; }

        const copy = Object.assign(Object.create(Object.getPrototypeOf(node)), node);

        for (const key of Object.keys(node)) {
            if (key !== "location") { copy[key] = rebuild(node[key]); }
        }
        owner = previous;

        return copy;
    }

    const isolated = rebuild(ast);

    return found ? isolated : ast;
}

/** Los nombres que cada función usa con `[ ]`: si además se les suma algo, son punteros. */
function pointersByFunction(ast) {
    const names = new Map();

    walkAST(ast, (node, owner) => {
        if (node.type === T.ACCESS) {
            names.set(owner, (names.get(owner) ?? new Set()).add(node.identifier.name));
        }
    });

    return names;
}
