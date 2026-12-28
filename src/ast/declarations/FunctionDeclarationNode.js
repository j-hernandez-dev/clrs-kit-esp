/**
 * 
 * FunctionDeclarationNode.js
 * 
 * ==================================
 * FUNCTION DECLARATION NODE
 * ==================================
 *
 * Representa una declaración de función
 * dentro del AST.
 *
 * Ejemplo:
 *
 * Funcion Sumar(a Entero, b Entero) Como Entero
 *
 *     Retornar a + b
 *
 * Fin Funcion
 *
 * Contiene:
 *
 * - nombre de la función
 * - parámetros
 * - cuerpo de instrucciones
 * - retorno
 *
 * ==================================
 */


import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";


export class FunctionDeclarationNode extends ASTNode {


    /**
     * Crea un nodo de declaración
     * de función.
     *
     * @param {string} identifier
     * Nombre de la función.
     *
     * @param {any[]} parameters
     * Lista de parámetros.
     * 
     * @param {any} returnType
     * Tipo de retorno.
     *
     * @param {any} body
     * Bloque de instrucciones.
     * 
     * @param {any} location
     *
     * @param {import("./MethodHeaderNode.js").MethodHeaderNode|null} [method]
     * De qué estructura es, o null si es una función normal. El nombre de un método es
     * el completo, `Persona.CumplirAnios`, que ninguna otra cosa puede tener.
     */
    constructor(
        identifier,
        parameters = [],
        body,
        location,
        method = null
    ) {

        super(NodeTypes.FUNCTION_DECLARATION, location);


        this.identifier = identifier;

        this.parameters = parameters;

        this.body = body;

        this.method = method;

    }

}
