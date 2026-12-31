import { LibraryModule } from "../standard-library/LibraryNames.js";
import { SemanticBinder } from "./SemanticBinder.js";
import { SemanticContext } from "./SemanticContext.js";
import { SemanticModel } from "./SemanticModel.js";
import { ValueTypes } from "./ValueTypes.js";

/**
 * A qué se refiere cada nombre de un programa. No busca errores: eso lo hace CLRS SDK al leerlo.
 *
 * @param {any} ast
 * @param {{ linkage?: import("../language/linking/LinkedProgram.js").LinkedProgram|null, libraries?: Iterable<string> }} [options]
 * `linkage`: el programa enlazado, si el árbol reúne varios archivos. `libraries`: las bibliotecas que puede usar, en lugar de las
 * de su cabecera.
 */
export function createSemanticModel(ast, options = {}) {
    const context = new SemanticBinder(new SemanticContext(ast, options)).bind(ast);

    return new SemanticModel(context, new ValueTypes(ast, node => context.symbolByNode.get(node) ?? null, {
        hasPointers: context.librariesFrom().has(LibraryModule.MEMORY)
    }));
}
