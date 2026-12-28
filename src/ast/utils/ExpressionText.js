import { NodeTypes as N } from "../core/NodeTypes.js";

const LOGICAL_WORDS = Object.freeze({ "&&": "y", "||": "o" });

/** Una expresión como se escribe en CLRS, para nombrarla en un mensaje. */
export function describeExpression(node) {
    const list = nodes => nodes.map(describeExpression).join(", ");

    switch (node?.type) {
        case N.IDENTIFIER:
            return node.name;
        case N.NUMBER_LITERAL:
        case N.SCIENTIFIC_LITERAL:
            return String(node.value);
        case N.STRING_LITERAL:
            return `"${node.value}"`;
        case N.BOOLEAN_LITERAL:
            return node.value === true || node.value === "TRUE" ? "VERDAD" : "FALSO";
        case N.NULL_LITERAL:
            return "NULO";
        case N.ACCESS:
            return node.identifier.name + node.indexes.map(index => `[${describeExpression(index)}]`).join("");
        case N.FIELD_ACCESS:
            return `${describeExpression(node.object)}.${node.field.name}` +
                node.indexes.map(index => `[${describeExpression(index)}]`).join("");
        case N.DEREFERENCE:
            return `*${describeExpression(node.pointer)}`;
        case N.GROUP_EXPRESSION:
            return `(${describeExpression(node.expression)})`;
        case N.FUNCTION_CALL:
            return `${node.identifier.name}(${list(node.arguments)})`;
        case N.METHOD_CALL:
            return `${describeExpression(node.object)}.${node.method.name}(${list(node.arguments)})`;
        case N.ARRAY_EXPRESSION:
            return `[${list(node.elements)}]`;
        case N.UNARY:
            return node.operator + describeExpression(node.operand);
        case N.LOGICAL_NOT:
            return `no ${describeExpression(node.operand)}`;
        case N.BINARY_EXPRESSION:
        case N.LOGICAL_EXPRESSION:
            return `${describeExpression(node.left)} ${LOGICAL_WORDS[node.operator] ?? node.operator} ${describeExpression(node.right)}`;
        default:
            return "…";
    }
}
