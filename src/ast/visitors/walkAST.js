import { NodeTypes } from "../core/NodeTypes.js";

/**
 * Recorre un árbol y llama a `visit(nodo, función, padre)` antes de entrar en cada
 * nodo. `función` es la declaración que lo contiene, o null en el programa.
 *
 * @param {any} value un nodo o una lista de nodos
 * @param {(node: any, owner: any, parent: any) => void} visit
 */
export function walkAST(value, visit, owner = null, parent = null) {
    if (value == null || typeof value !== "object") {
        return;
    }

    if (Array.isArray(value)) {
        for (const child of value) {
            walkAST(child, visit, owner, parent);
        }

        return;
    }

    if (value.type) {
        visit(value, owner, parent);
    }

    const childOwner = value.type === NodeTypes.FUNCTION_DECLARATION ? value : owner;

    for (const key of Object.keys(value)) {
        if (key !== "location") {
            walkAST(value[key], visit, childOwner, value);
        }
    }
}
