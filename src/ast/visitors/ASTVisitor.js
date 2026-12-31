import { ASTVisitorError } from "./ASTVisitorError.js";

/** Recorre un árbol: en cada nodo llama al método que se registró para su tipo. */
export class ASTVisitor {
    #handlers = new Map();

    /** @param {Record<string, (node: any, context?: any) => any>} handlers el método de cada tipo de nodo */
    registerHandlers(handlers) {
        for (const [type, handler] of Object.entries(handlers)) { this.#handlers.set(type, handler); }
    }

    /** @param {any} node */
    visit(node, context = undefined) {
        const handler = this.#handlers.get(node?.type);

        return handler === undefined ? this.visitUnsupported(node) : handler.call(this, node, context);
    }

    /** @param {readonly any[]} nodes */
    visitMany(nodes, context = undefined) {
        return nodes.map(node => this.visit(node, context));
    }

    /**
     * Lo que hace con un nodo sin método.
     *
     * @returns {never}
     */
    visitUnsupported(node) {
        throw new ASTVisitorError(node);
    }
}
