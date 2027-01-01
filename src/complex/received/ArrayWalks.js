import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { access, call, identifier, number, parameter } from "../ir/SyntaxNodes.js";

/** Para que cada nodo tenga su lugar: ninguna línea de un programa es tan larga. */
const FIRST_COLUMN = 5000;

/** Cuántos argumentos se dan a la función recibida: el elemento y, en `Reducir`, antes lo acumulado. */
export const argumentsGiven = walker => walker === S.REDUCE ? 2 : 1;

/**
 * La función que hace lo mismo que una que recorre un arreglo, escrita en CLRS. La de `Filtrar`:
 *
 *     Filtrar(arreglo[])
 *         resultado = []
 *         total = Longitud(arreglo)
 *         para i = 0 hasta total - 1
 *             elemento = arreglo[i]
 *             si EsPar(elemento)
 *                 Agregar(resultado, elemento)
 *         retornar resultado
 *
 * @param {string} walker
 * @param {{ name: string, received: import("./ReceivedFunctions.js").Value, rank: number, location: any }} options
 * `name`: cómo se llama. `rank`: cuántos niveles de arreglos tiene el que recorre.
 */
export function arrayWalk(walker, { name, received, rank, location }) {
    const taken = new Set(received.extra.map(item => item.name));
    const own = text => {
        let free = text;

        while (taken.has(free)) { free += "'"; }

        return free;
    };
    const [array, initial, result, total, index, item] = ["arreglo", "inicial", "resultado", "total", "i", "elemento"].map(own);
    let column = FIRST_COLUMN;
    const here = () => ({ location: { ...location, startColumn: column += 1 } });
    const the = variable => identifier(variable, here());
    const assign = (variable, right) => ({ type: N.ASSIGNMENT, left: the(variable), right, ...here() });
    const binary = (operator, left, right) => ({ type: N.BINARY_EXPRESSION, operator, left, right, ...here() });
    const block = statements => ({ type: N.BLOCK, statements, ...here() });
    const give = expression => ({ type: N.RETURN_STATEMENT, expression, ...here() });
    const truth = value => ({ type: N.BOOLEAN_LITERAL, value: value ? "TRUE" : "FALSE", ...here() });
    const not = operand => ({ type: N.LOGICAL_NOT, operator: "!", operand, ...here() });
    const when = (condition, statements) => ({ type: N.IF_STATEMENT, condition, thenBlock: block(statements), elseIfBranches: [], elseBlock: null, ...here() });
    const visited = () => access(array, [the(index)], here());
    const ask = (...values) => call(received.name, [...values, ...received.extra.map(extra => the(extra.name))], here());
    const each = statements => ({
        type: N.FOR_STATEMENT,
        initializer: assign(index, number(0, here())),
        condition: binary("<=", the(index), binary("-", the(total), number(1, here()))),
        increment: assign(index, binary("+", the(index), number(1, here()))),
        body: block(statements), explicitStep: false, ...here()
    });
    const gather = statements => [assign(result, { type: N.ARRAY_EXPRESSION, elements: [], ...here() }), turns(statements), give(the(result))];
    const look = (condition, found, missing) => [turns([when(condition, [give(found)])]), give(missing)];
    const turns = statements => each(statements);
    const body = {
        [S.MAP]: () => gather([call(S.APPEND, [the(result), ask(visited())], here())]),
        [S.FILTER]: () => gather([
            assign(item, visited()),
            when(ask(the(item)), [call(S.APPEND, [the(result), the(item)], here())])
        ]),
        [S.REDUCE]: () => [assign(result, the(initial)), turns([assign(result, ask(the(result), visited()))]), give(the(result))],
        [S.ANY]: () => look(ask(visited()), truth(true), truth(false)),
        [S.ALL]: () => look(not(ask(visited())), truth(false), truth(true)),
        [S.INDEX_WHERE]: () => look(ask(visited()), the(index), number(-1, here()))
    }[walker]();

    return {
        type: N.FUNCTION_DECLARATION, identifier: identifier(name, { location }), method: null, location,
        parameters: [
            { name: array, dimensions: rank }, ...(walker === S.REDUCE ? [{ name: initial, dimensions: 0 }] : []),
            ...received.extra.map(extra => ({ name: extra.name, dimensions: extra.rank }))
        ].map(described => parameter(described, { location })),
        // El número de elementos es el que había al empezar.
        body: block([assign(total, call(S.LENGTH, [the(array)], here())), ...body])
    };
}
