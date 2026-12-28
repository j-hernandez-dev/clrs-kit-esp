import { NodeTypes as T } from "../ast/core/NodeTypes.js";
import { receivedParameters } from "../ast/declarations/MethodHeaderNode.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { OwnerFlow } from "../semantic/OwnerFlow.js";
import { LibraryModule } from "../standard-library/LibraryNames.js";
import { AUTOMATIC_RELEASE, METHOD_CALL, POINTER_ACCESS } from "./LibraryCallContracts.js";
import { unwrapGroup } from "./ir/SemanticExpression.js";

/**
 * Programa que analiza el motor de costos cuando hay punteros. Escribir en `*p` o en
 * `p.campo` cambia bloques que otras variables nombran, y `p + 1` es otro nombre del
 * mismo bloque: el motor no sigue esos cambios, así que no debe afirmar nada de una
 * función que los hace.
 *
 * Cada operación con punteros pasa a ser una llamada a `POINTER_ACCESS`, de costo
 * desconocido, y la de un método, a `METHOD_CALL`. Un método es una función que recibe
 * también `este`. Sin nada de eso es el mismo árbol; el del documento no se modifica.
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

        return unknownWork(node.type === T.METHOD_CALL ? METHOD_CALL : POINTER_ACCESS, node,
            values.map(value => rebuild(value)).filter(value => value != null));
    };
    let owner = null;

    function rebuild(node) {
        if (Array.isArray(node)) { return node.map(rebuild); }
        if (node == null || typeof node !== "object") { return node; }
        if (node.type === T.METHOD_CALL) { return call(node, node.object, ...node.arguments); }
        if (isPointerPlace(node)) { return call(node, ...partsOf(node)); }
        if (node.type === T.ASSIGNMENT && isPointerPlace(node.left)) { return call(node, ...partsOf(node.left), node.right); }
        if (node.type === T.READ_STATEMENT && node.identifiers.some(isPointerPlace)) { return call(node, ...node.identifiers.flatMap(partsOf)); }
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

        if (node.method != null) {
            found = true;
            Object.assign(copy, { method: null, parameters: receivedParameters(copy) });
        }

        return copy;
    }

    const isolated = rebuild(ast);

    return found ? isolated : ast;
}

const unknownWork = (name, { location }, values = []) => ({
    type: T.FUNCTION_CALL,
    identifier: { type: T.IDENTIFIER, name, location },
    arguments: values,
    location
});

/**
 * Lo que se libera sin escribirlo tampoco se debe callar. Una función que recibe la propiedad
 * de un bloque lo libera al terminar, y con él, por ejemplo, el resto de una lista: se añade al
 * comienzo como una llamada a `AUTOMATIC_RELEASE`. Las demás variables dueñas reciben su bloque
 * de una operación cuyo costo ya se desconoce.
 *
 * Los nodos que no cambian son los mismos: el modelo semántico los sigue reconociendo.
 *
 * @param {any} ast Programa.
 * @param {import("../semantic/SemanticModel.js").SemanticModel|null} [semanticModel]
 */
export function exposeReleases(ast, semanticModel = null) {
    if (semanticModel?.usesMemory !== true) { return ast; }

    const flow = new OwnerFlow(ast, semanticModel);

    function rebuild(node) {
        if (node == null || typeof node !== "object") { return node; }

        const copy = Array.isArray(node) ? [...node] : Object.assign(Object.create(Object.getPrototypeOf(node)), node);
        let changed = false;

        for (const key of Object.keys(node)) {
            if (key !== "location") {
                copy[key] = rebuild(node[key]);
                changed ||= copy[key] !== node[key];
            }
        }

        const owner = node.type === T.FUNCTION_DECLARATION ? node.parameters.find(({ identifier }) => flow.isOwner(identifier)) : undefined;

        if (owner !== undefined) {
            copy.body = { ...copy.body, statements: [unknownWork(AUTOMATIC_RELEASE, owner), ...copy.body.statements] };
        }

        return changed || owner !== undefined ? copy : node;
    }

    return rebuild(ast);
}

/** `*p` o `p.campo`: lo que contiene no está en ninguna variable. */
function isPointerPlace({ type }) {
    return type === T.DEREFERENCE || type === T.FIELD_ACCESS;
}

/** Las expresiones que se evalúan para llegar a un sitio. */
function partsOf(node) {
    switch (node.type) {
        case T.DEREFERENCE: return [node.pointer];
        case T.FIELD_ACCESS: return [node.object, ...node.indexes];
        default: return [node];
    }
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
