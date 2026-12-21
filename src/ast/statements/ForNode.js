/**
 * 
 * ForNode.js
 * 
 * ==================================
 * FOR NODE
 * ==================================
 *
 * Representa una estructura repetitiva
 * Para dentro del AST.
 *
 * Ejemplo:
 *
 * para i = 1 hasta 10 paso 2
 *     escribir(i)
 *
 * El ciclo se guarda ya desazucarado:
 *
 * - initializer: i = inicio
 * - condition:   i <= límite (hasta) o i >= límite (bajahasta)
 * - increment:   i = i + paso (hasta) o i = i - paso (bajahasta)
 * - body:        bloque de instrucciones
 *
 * explicitStep indica si el usuario escribió la cláusula paso.
 * Sin ella el paso es el literal 1 implícito. La expresión del
 * paso vive sólo en increment.right.right (ver forLoopStep), para
 * que los recorridos genéricos del AST no la visiten dos veces.
 *
 * ==================================
 */

import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";


export class ForNode extends ASTNode {


    /**
     * Crea un nodo Para.
     *
     * @param {any} initializer
     *
     * @param {any} condition
     *
     * @param {any} increment
     *
     * @param {any} body
     * 
     * @param {any} location
     *
     * @param {boolean} [explicitStep]
     */
    constructor(
        initializer,
        condition,
        increment,
        body,
        location,
        explicitStep = false
    ) {

        super(NodeTypes.FOR_STATEMENT, location);


        this.initializer = initializer;

        this.condition = condition;

        this.increment = increment;

        this.body = body;

        this.explicitStep = explicitStep === true;

    }

}


/**
 * Devuelve la expresión del paso que escribió el usuario
 * o null si el ciclo usa el paso implícito 1.
 *
 * Funciona también con copias planas del nodo (sin prototipo).
 *
 * @param {any} node
 * @returns {any|null}
 */
export function forLoopStep(node) {

    if (node?.explicitStep !== true) {
        return null;
    }

    return node.increment?.right?.right ?? null;

}

/**
 * Indica si el ciclo es descendente (bajahasta).
 *
 * @param {any} node
 * @returns {boolean}
 */
export function isDescendingForLoop(node) {

    return node?.increment?.right?.operator === "-";

}

const NON_NUMERIC_LITERALS = Object.freeze({
    [NodeTypes.STRING_LITERAL]: "string",
    [NodeTypes.BOOLEAN_LITERAL]: "boolean",
    [NodeTypes.NULL_LITERAL]: "null",
    [NodeTypes.ARRAY_EXPRESSION]: "array"
});

/**
 * Evalúa un paso escrito como literal, sin ejecutar nada.
 *
 * Reconoce números con signo y entre paréntesis (`2`, `-1`, `(+0.5)`)
 * y literales que no son números (cadena, lógico, nulo, arreglo).
 *
 * @param {any} expression
 * @returns {{ kind: "number", value: number }
 *     | { kind: "non-number", literal: string }
 *     | null} null si el paso no es un literal y sólo se conoce al ejecutar.
 */
export function evaluateLiteralStep(expression) {

    let node = expression;
    let sign = 1;

    for (;;) {

        if (node?.type === NodeTypes.GROUP_EXPRESSION) {
            node = node.expression;
            continue;
        }

        if (
            node?.type === NodeTypes.UNARY &&
            (node.operator === "-" || node.operator === "+")
        ) {
            sign = node.operator === "-" ? -sign : sign;
            node = node.operand;
            continue;
        }

        break;
    }

    if (node?.type === NodeTypes.NUMBER_LITERAL && typeof node.value === "number") {
        return {
            kind: "number",
            value: sign * node.value
        };
    }

    const literal = NON_NUMERIC_LITERALS[node?.type];

    return literal
        ? { kind: "non-number", literal }
        : null;

}
