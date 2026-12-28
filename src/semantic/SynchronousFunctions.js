import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { canInvokeStandardSynchronously } from "../standard-library/StandardLibraryInvocation.js";
import { resolvedGuiDefinition } from "./gui/GuiUsageDetector.js";
import { SemanticSymbolKind as Kind } from "./SemanticSymbol.js";

/**
 * Las funciones del programa que nunca esperan: no leen de la consola ni usan
 * archivos o diálogos, y sólo llaman a otras iguales. JavaScript las ejecuta mucho
 * más rápido, y algunos eventos gráficos no admiten otras.
 *
 * @param {any} ast
 * @param {{ getSymbol: (node: any) => any, methodsNamed: (name: string) => any[] }} model
 * @param {{ usesGui?: boolean }} [options] `usesGui`: si pueden llamar a las funciones gráficas que no esperan
 * @returns {Map<any, { calls: Set<any> }>} por símbolo, las funciones propias a las que llama cada una
 */
export function findSynchronousFunctions(ast, model, { usesGui = true } = {}) {
    const functions = new Map();

    walkAST(ast, node => {
        if (node.type === N.FUNCTION_DECLARATION && isOnlyFunction(model.getSymbol(node.identifier))) {
            functions.set(model.getSymbol(node.identifier), { calls: new Set() });
        }
    });

    walkAST(ast, (node, owner) => {
        const own = model.getSymbol(owner?.identifier);

        if (node.type === N.READ_STATEMENT) {
            functions.delete(own);
        } else if (node.type === N.METHOD_CALL && functions.has(own)) {
            // Podría ser cualquiera de los que se llaman así.
            for (const symbol of model.methodsNamed(node.method.name)) { functions.get(own).calls.add(symbol); }
        } else if (node.type === N.FUNCTION_CALL && functions.has(own)) {
            const symbol = model.getSymbol(node.identifier);
            const gui = resolvedGuiDefinition(node, model);

            if (isOnlyFunction(symbol)) {
                functions.get(own).calls.add(symbol);
            } else if (gui == null ? !isSynchronousLibraryFunction(symbol) : gui.asynchronous || !usesGui) {
                functions.delete(own);
            }
        }
    });

    // Quien llama a una función que espera también espera.
    for (let size = 0; size !== functions.size;) {
        size = functions.size;

        for (const [symbol, { calls }] of functions) {
            if (![...calls].every(called => functions.has(called))) {
                functions.delete(symbol);
            }
        }
    }

    return functions;
}

/** Una función de biblioteca, y no una propia con su nombre, que termina sin esperar. */
export function isSynchronousLibraryFunction(symbol) {
    return symbol?.library != null && symbol.declarations.length === 0 && canInvokeStandardSynchronously(symbol.name);
}

/** Un nombre que siempre es esa función: ninguna asignación lo cambia. */
export function isOnlyFunction(symbol) {
    return symbol?.hasKind(Kind.FUNCTION) === true && !symbol.hasKind(Kind.VARIABLE) && !symbol.hasKind(Kind.PARAMETER);
}
