import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";

/** Cómo se llama, dentro de un método, la estructura con la que se le llamó. */
export const RECEIVER_NAME = "este";

/**
 * Lo que tiene un método además de lo que tiene una función: en `Persona.CumplirAnios()`,
 * la estructura y su propio nombre.
 */
export class MethodHeaderNode extends ASTNode {

    /**
     * @param {import("../expressions/IdentifierNode.js").IdentifierNode} structure
     * @param {import("../expressions/FieldAccessNode.js").FieldNameNode} name
     * @param {import("./ParameterNode.js").ParameterNode} receiver `este`. No está en los
     * parámetros de la función, porque no se escribe: su ubicación es la de la estructura
     * @param {any} location
     */
    constructor(structure, name, receiver, location) {
        super(NodeTypes.METHOD_HEADER, location);
        this.structure = structure;
        this.name = name;
        this.receiver = receiver;
    }
}

/** Todo lo que recibe una función al llamarla: en un método, primero `este`. */
export function receivedParameters({ method, parameters = [] }) {
    return method == null ? parameters : [method.receiver, ...parameters];
}
