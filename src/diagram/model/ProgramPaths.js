// @ts-check
import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";

/**
 * Dónde está cada instrucción de un programa, escrito como una ruta:
 * `function_F/body/statement:2/else-if:1/statement:0`. El modelo compone la de
 * cada figura al recorrer el árbol, y de ella salen su identidad y sus puntos de
 * inserción. Aquí se hace también lo contrario: encontrar lo que hay en una.
 *
 * @typedef {{ scopeId: string, branch: string, statements: readonly any[], owner: any|null, isMissing: boolean }} ProgramBlock
 *   `owner` es la función o la instrucción que lo contiene, o null en el flujo
 *   global. `isMissing`: la rama No de un `si` sin `sino`.
 * @typedef {{ statement: any, part: number, siblings: readonly any[] }} ProgramStatement
 *   `part` numera las decisiones `sino si` de un `si`, desde 1.
 */

const STATEMENT_PATH = /^node:(.+)\/statement:(\d+)(?:\/part:(\d+))?$/u;
const DECLARATION_PATH = /^node:([^/]+)\/declaration$/u;

/**
 * Los bloques de una instrucción, con el nombre de cada uno en una ruta.
 *
 * @param {any} statement
 * @returns {Array<[name: string, block: any]>}
 */
export function getChildBlocks(statement) {
    switch (statement?.type) {
        case NodeTypes.IF_STATEMENT:
            return [
                ["then", statement.thenBlock],
                ...(statement.elseIfBranches ?? []).map((/** @type {any} */ { block }, /** @type {number} */ index) =>
                    /** @type {[string, any]} */ ([`else-if:${index + 1}`, block])),
                ["else", statement.elseBlock]
            ];
        case NodeTypes.WHILE_STATEMENT:
            return [["body:while", statement.body]];
        case NodeTypes.FOR_STATEMENT:
            return [["body:for", statement.body]];
        case NodeTypes.FUNCTION_DECLARATION:
            return [["body", statement.body]];
        default:
            return [];
    }
}

/**
 * Lo que hay en el nivel principal de un programa, en el orden del archivo. El árbol
 * tiene aparte las estructuras, porque no se ejecutan; aquí ocupan su lugar.
 *
 * @param {{ statements?: readonly any[], structures?: readonly any[] }} ast
 * @returns {readonly any[]}
 */
export function getProgramStatements({ statements = [], structures = [] }) {
    if (structures.length === 0) { return statements; }

    return [...statements, ...structures].sort(({ location: left }, { location: right }) =>
        left.startLine - right.startLine || left.startColumn - right.startColumn);
}

/**
 * Todas las instrucciones en el orden del texto, con la lista de la que forman
 * parte y su profundidad.
 *
 * @param {readonly any[]|null|undefined} statements
 * @returns {Generator<{ statement: any, siblings: readonly any[], depth: number }>}
 */
export function* walkStatements(statements, depth = 0) {
    for (const statement of statements ?? []) {
        yield { statement, siblings: statements ?? [], depth };

        for (const [, block] of getChildBlocks(statement)) {
            yield* walkStatements(block?.statements, depth + 1);
        }
    }
}

/**
 * El ámbito de cada función del programa, también de las declaradas dentro de
 * otras, en el orden del texto. Un nombre se puede repetir en funciones
 * distintas, y mientras se corrige un error también en la misma: cada declaración
 * necesita el suyo. Un nombre CLRS no puede contener un guion.
 *
 * @param {readonly any[]|null|undefined} statements
 * @returns {Map<any, string>}
 */
export function getFunctionScopes(statements) {
    const scopes = new Map();
    const counts = new Map();

    for (const { statement } of walkStatements(statements)) {
        if (statement.type !== NodeTypes.FUNCTION_DECLARATION) { continue; }

        const name = statement.identifier?.name ?? "anonymous";
        const count = (counts.get(name) ?? 0) + 1;

        counts.set(name, count);
        scopes.set(statement, `function_${name}${count > 1 ? `-${count}` : ""}`);
    }

    return scopes;
}

/**
 * Lo que se ejecuta fuera de las funciones, y las estructuras. `Principal` se llama
 * donde se declara, así que ocupa su lugar entre las demás instrucciones.
 *
 * @param {readonly any[]} statements
 */
export function getGlobalFlow(statements) {
    const entry = statements.find(({ type, identifier }) =>
        type === NodeTypes.FUNCTION_DECLARATION && identifier?.name === ENTRY_FUNCTION_NAME);

    return statements.filter(statement => statement.type !== NodeTypes.FUNCTION_DECLARATION || statement === entry);
}

/**
 * El bloque de una ruta, o null si el programa no lo tiene.
 *
 * @param {readonly any[]} statements las del programa
 * @param {string} containerId
 * @returns {ProgramBlock|null}
 */
export function findBlock(statements, containerId) {
    const [scopeId, , ...steps] = containerId.split("/");
    const declaration = findDeclaration(statements, scopeId);
    /** @type {ProgramBlock} */
    let block = {
        scopeId, branch: "body", owner: declaration, isMissing: false,
        statements: declaration == null ? getGlobalFlow(statements) : declaration.body?.statements ?? []
    };

    for (let index = 0; index < steps.length; index += 2) {
        const owner = block.statements[Number(steps[index].replace("statement:", ""))];
        const [name, child] = getChildBlocks(owner).find(([candidate]) => candidate === steps[index + 1]) ?? [];

        if (name == null) { return null; }

        block = { scopeId, branch: name.split(":")[0], owner, isMissing: child == null, statements: child?.statements ?? [] };
    }

    return block;
}

/**
 * La instrucción que dibuja una figura, o null si no dibuja ninguna, como
 * `Inicio` o una unión.
 *
 * @param {readonly any[]} statements las del programa
 * @param {string} identityId
 * @returns {ProgramStatement|null}
 */
export function findStatement(statements, identityId) {
    const [, scopeId] = DECLARATION_PATH.exec(identityId) ?? [];

    if (scopeId != null) {
        const declaration = findDeclaration(statements, scopeId);
        const found = declaration == null ? null
            : [...walkStatements(statements)].find(({ statement }) => statement === declaration);

        return found == null ? null : { statement: declaration, part: 0, siblings: found.siblings };
    }

    const [, containerId, index, part = 0] = STATEMENT_PATH.exec(identityId) ?? [];
    const siblings = containerId == null ? [] : findBlock(statements, containerId)?.statements ?? [];
    const statement = siblings[Number(index)];

    return statement == null ? null : { statement, part: Number(part), siblings };
}

/** @param {readonly any[]} statements @param {string} scopeId */
function findDeclaration(statements, scopeId) {
    for (const [declaration, id] of getFunctionScopes(statements)) {
        if (id === scopeId) { return declaration; }
    }

    return null;
}
