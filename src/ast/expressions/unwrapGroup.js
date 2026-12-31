import { NodeTypes } from "../core/NodeTypes.js";

/** Una expresión sin los paréntesis que la rodean. */
export function unwrapGroup(node) {
    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }

    return node;
}
