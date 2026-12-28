import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";

/**
 * `nodo.clave`, o `pila.datos[0]`: un campo de la estructura a la que apunta un
 * puntero, para leerlo o para guardar un valor en él.
 */
export class FieldAccessNode extends ASTNode {

    /**
     * @param {any} object expresión que da el puntero; en `nodos[2].clave`, el elemento del bloque
     * @param {FieldNameNode} field
     * @param {any[]} indexes los de `pila.datos[0]`, que son del campo
     * @param {any} location
     */
    constructor(object, field, indexes, location) {
        super(NodeTypes.FIELD_ACCESS, location);
        this.object = object;
        this.field = field;
        this.indexes = indexes;
    }
}

/** El nombre de un campo o de un método. No es un `IdentifierNode`: no se refiere a ninguna variable. */
export class FieldNameNode extends ASTNode {

    /**
     * @param {string} name
     * @param {any} location
     */
    constructor(name, location) {
        super(NodeTypes.FIELD_NAME, location);
        this.name = name;
    }
}
