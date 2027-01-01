import { NodeTypes as N } from "../../ast/core/NodeTypes.js";

/** Los nodos que añade el analizador a un programa. Cada uno está en el lugar del código por el que existe. */

export const withChanges = (node, changes) => Object.assign(Object.create(Object.getPrototypeOf(node)), node, changes);

export const identifier = (name, { location }) => ({ type: N.IDENTIFIER, name, location });

export const number = (value, { location }) => ({ type: N.NUMBER_LITERAL, value, location });

export const access = (name, indexes, node) => ({
    type: N.ACCESS, identifier: identifier(name, node), indexes, location: node.location
});

export const call = (name, values, node) => ({ type: N.FUNCTION_CALL, identifier: identifier(name, node), arguments: values, location: node.location });

export const parameter = ({ name, dimensions }, node) => ({
    type: N.PARAMETER, identifier: identifier(name, node), dimensions: Array(dimensions).fill(null), location: node.location
});

/** Otro árbol igual, sin ningún nodo del primero. */
export function copyOf(node) {
    if (Array.isArray(node)) { return node.map(copyOf); }

    return node === null || typeof node !== "object" ? node
        : withChanges(node, Object.fromEntries(Object.keys(node).filter(key => key !== "location").map(key => [key, copyOf(node[key])])));
}
