import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { GIVING_ELEMENT, GIVING_SAME, STORED_ARGUMENT } from "../../standard-library/ArrayFunctions.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { givesSameBlock } from "../memory/MemoryNames.js";

/** Con más niveles no se distingue: así termina también si un arreglo se guarda dentro de sí mismo. */
const MAXIMUM_RANK = 4;

/**
 * Cuántos niveles de arreglos tiene al menos cada variable, por cómo se usa: uno si se lee `A[i]` y dos si se lee
 * `M[i][j]`.
 *
 * El lenguaje no comprueba los corchetes de un parámetro: `F(M[])` puede leer `M[i][j]`, o `M[i]` y pasárselo a quien
 * recorre una fila. Lo que se sabe de un nombre vale para aquellos con los que se intercambia un valor, también a través
 * de una función.
 *
 * @param {any} ast
 * @returns {(declaration: any, name: string) => number} de un parámetro o una variable de esa función
 */
export function arrayRanks(ast) {
    const ranks = new Map();
    /** Dos sitios que reciben el mismo valor. */
    const links = [];
    const functions = new Map();
    /** Los nombres propios de cada función; los demás son del programa. */
    const own = new Map();
    const literals = new Map();
    const variable = (owner, name) => `${owner !== null && own.get(owner)?.has(name) ? owner.identifier.name : ""}/${name}`;
    const resultOf = name => `${name}()`;
    const raise = (key, rank) => {
        const isHigher = rank > (ranks.get(key) ?? 0) && (ranks.get(key) ?? 0) < MAXIMUM_RANK;

        if (isHigher) { ranks.set(key, Math.min(rank, MAXIMUM_RANK)); }

        return isHigher;
    };
    /** Un sitio: el arreglo del que sale y cuántos niveles se baja en él; null si no sale de ninguno que se conozca. */
    const placeOf = (source, owner) => {
        const node = unwrapGroup(source);

        switch (node?.type) {
            case T.IDENTIFIER:
                return { key: variable(owner, node.name), depth: 0 };
            case T.ACCESS:
                return { key: variable(owner, node.identifier.name), depth: node.indexes.length };
            case T.ARRAY_EXPRESSION:
                if (!literals.has(node)) { literals.set(node, `[${literals.size}]`); }

                return { key: literals.get(node), depth: 0 };
            case T.BINARY_EXPRESSION:
                return node.movesPointer ? placeOf(node.left, owner) ?? placeOf(node.right, owner) : null;
            case T.FUNCTION_CALL: {
                const { name } = node.identifier;

                if (GIVING_ELEMENT.has(name) && !functions.has(name)) {
                    const array = placeOf(node.arguments[0], owner);

                    return array === null ? null : { ...array, depth: array.depth + 1 };
                }

                return functions.has(name) ? { key: resultOf(name), depth: 0 }
                    : name === S.COPY || GIVING_SAME.has(name) || givesSameBlock(name) ? placeOf(node.arguments[0], owner) : null;
            }
            default:
                return null;
        }
    };
    const link = (...places) => {
        if (places.every(place => place !== null)) { links.push(places); }
    };
    const collectCall = (node, owner) => {
        const { name } = node.identifier;
        const parameters = functions.get(name)?.parameters;

        node.arguments.forEach((argument, index) => {
            if (parameters?.[index] !== undefined) {
                link({ key: variable(functions.get(name), parameters[index].identifier.name), depth: 0 }, placeOf(argument, owner));
            }
        });

        const container = STORED_ARGUMENT.has(name) || GIVING_ELEMENT.has(name) || name === S.LENGTH ? placeOf(node.arguments[0], owner) : null;

        if (parameters === undefined && container !== null) {
            raise(container.key, container.depth + 1);

            if (STORED_ARGUMENT.has(name)) { link({ ...container, depth: container.depth + 1 }, placeOf(node.arguments[STORED_ARGUMENT.get(name)], owner)); }
        }
    };

    walkAST(ast, (node, owner) => {
        const names = own.get(owner) ?? new Set();

        if (node.type === T.FUNCTION_DECLARATION) { functions.set(node.identifier.name, node); }
        if (node.type === T.PARAMETER) { names.add(node.identifier.name); }
        if (node.type === T.ASSIGNMENT && node.left.type === T.IDENTIFIER) { names.add(node.left.name); }
        own.set(owner, names);
    });
    walkAST(ast, (node, owner) => {
        switch (node.type) {
            case T.PARAMETER:
                raise(variable(owner, node.identifier.name), node.dimensions?.length ?? 0);
                break;
            case T.ACCESS:
                raise(variable(owner, node.identifier.name), node.indexes.length);
                break;
            case T.ASSIGNMENT:
                link(placeOf(node.left, owner), placeOf(node.right, owner));
                break;
            case T.RETURN_STATEMENT:
                if (owner !== null) { link({ key: resultOf(owner.identifier.name), depth: 0 }, placeOf(node.expression, owner)); }
                break;
            case T.ARRAY_EXPRESSION: {
                const { key } = placeOf(node, owner);

                raise(key, 1);
                node.elements.forEach(element => link({ key, depth: 1 }, placeOf(element, owner)));
                break;
            }
            case T.FUNCTION_CALL:
                collectCall(node, owner);
        }
    });

    for (let changed = true; changed;) {
        changed = false;

        for (const places of links) {
            const value = Math.max(...places.map(({ key, depth }) => (ranks.get(key) ?? 0) - depth));

            // De un número no se sabe si alguna vez es un arreglo.
            if (value > 0) { places.forEach(({ key, depth }) => { changed = raise(key, value + depth) || changed; }); }
        }
    }

    return (declaration, name) => ranks.get(variable(declaration, name)) ?? 0;
}
