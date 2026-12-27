import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";

/** `*p`: el elemento al que apunta un puntero, para leerlo o para guardar un valor en él. */
export class DereferenceNode extends ASTNode {

    /**
     * @param {any} pointer expresión que da el puntero
     * @param {any} location
     */
    constructor(pointer, location) {
        super(NodeTypes.DEREFERENCE, location);
        this.pointer = pointer;
    }
}
