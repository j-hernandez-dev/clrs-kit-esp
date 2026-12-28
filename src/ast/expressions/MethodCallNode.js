import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";

/**
 * `p.CumplirAnios(2)`: la llamada a un método de la estructura a la que apunta un puntero.
 *
 * No es un `FunctionCallNode`: su nombre no dice qué función es, porque varias estructuras
 * pueden tener un método que se llame igual. Se sabe al ejecutar.
 */
export class MethodCallNode extends ASTNode {

    /**
     * @param {any} object expresión que da el puntero; en `nodos[2].Mostrar()`, el elemento del bloque
     * @param {import("./FieldAccessNode.js").FieldNameNode} method
     * @param {any[]} argumentsList
     * @param {any} location
     */
    constructor(object, method, argumentsList, location) {
        super(NodeTypes.METHOD_CALL, location);
        this.object = object;
        this.method = method;
        this.arguments = argumentsList;
    }
}
