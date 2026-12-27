import { ASTNode } from "../core/ASTNode.js";
import { NodeTypes } from "../core/NodeTypes.js";

/**
 * Una estructura: qué campos tiene cada bloque que se reserva con su nombre.
 *
 *     Nodo
 *         clave: Entero32
 *         siguiente: Puntero
 *
 * No es una instrucción: vive en `ProgramNode.structures`, fuera de `statements`,
 * así que quien recorre lo que se ejecuta no la encuentra.
 */
export class StructureDeclarationNode extends ASTNode {

    /**
     * @param {import("../expressions/IdentifierNode.js").IdentifierNode} identifier
     * @param {StructureFieldNode[]} fields en el orden en que se escribieron, que es el de la memoria
     * @param {any} location
     */
    constructor(identifier, fields, location) {
        super(NodeTypes.STRUCTURE_DECLARATION, location);
        this.identifier = identifier;
        this.fields = fields;
    }
}

/** `clave: Entero32` */
export class StructureFieldNode extends ASTNode {

    /**
     * @param {import("../expressions/FieldAccessNode.js").FieldNameNode} field
     * @param {import("../expressions/IdentifierNode.js").IdentifierNode} valueType
     * @param {any} location
     */
    constructor(field, valueType, location) {
        super(NodeTypes.STRUCTURE_FIELD, location);
        this.field = field;
        this.valueType = valueType;
    }
}
