import { LanguageError } from "../../errors/LanguageError.js";

/** Un nodo que quien recorre el árbol no conoce. */
export class ASTVisitorError extends LanguageError {
    constructor(node) {
        super(`The AST visitor does not support node ${node?.type}.`, "ASTVisitorError", node?.location ?? null, {
            phase: "ast-visitor", code: "CLRS_UNSUPPORTED_AST_NODE", audience: "developer", publicMessage: "Ocurrió un error interno al procesar el programa."
        });
    }
}
