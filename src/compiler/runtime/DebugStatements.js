import { NodeTypes } from "../../ast/core/NodeTypes.js";

/**
 * Las instrucciones de un programa en las que el depurador puede detenerse, en el
 * orden del texto. Es lo mismo que marca `JavaScriptStatementVisitor`: una decisión
 * o un ciclo se detiene en su condición, y el encabezado de una función, en ningún sitio.
 *
 * @param {any} ast
 * @returns {{ startLine: number, endLine: number }[]}
 */
export function findDebugStatements(ast) {
    const found = [];
    const add = ({ startLine, endLine = startLine }) => found.push({ startLine, endLine });
    const visit = block => {
        for (const node of block?.statements ?? []) {
            switch (node.type) {
                case NodeTypes.FUNCTION_DECLARATION:
                    visit(node.body);
                    break;
                case NodeTypes.WHILE_STATEMENT:
                case NodeTypes.FOR_STATEMENT:
                    add((node.condition ?? node).location);
                    visit(node.body);
                    break;
                case NodeTypes.IF_STATEMENT:
                    add(node.condition.location);
                    visit(node.thenBlock);
                    for (const { condition, block: branch } of node.elseIfBranches ?? []) {
                        add(condition.location);
                        visit(branch);
                    }
                    visit(node.elseBlock);
                    break;
                default:
                    add(node.location);
            }
        }
    };

    visit(ast);

    return found;
}

/** Los nombres de todas las funciones que declara un archivo, también dentro de otras. */
export function findDeclaredFunctions(ast) {
    const names = new Set();
    const visit = block => {
        for (const node of block?.statements ?? []) {
            if (node.type === NodeTypes.FUNCTION_DECLARATION) { names.add(node.identifier.name); }
            for (const child of [node.body, node.thenBlock, ...(node.elseIfBranches ?? []).map(branch => branch.block), node.elseBlock]) {
                visit(child);
            }
        }
    };

    visit(ast);

    return names;
}
