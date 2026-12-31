import { ASTVisitor } from "../../ast/visitors/ASTVisitor.js";
import { DiagramGenerationError } from "../../errors/DiagramGenerationError.js";

/** Recorre un árbol para hacer su diagrama. */
export class DiagramASTVisitor extends ASTVisitor {
    visitUnsupported(node) {
        throw DiagramGenerationError.unsupportedNode(node);
    }
}
