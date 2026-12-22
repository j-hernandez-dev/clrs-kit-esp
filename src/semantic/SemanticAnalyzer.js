import {
    NodeTypes
} from "../ast/core/NodeTypes.js";
import {
    SemanticError
} from "../errors/SemanticError.js";
import {
    DEFAULT_GLOBAL_SYMBOLS
} from "./StandardSymbols.js";
import {
    SemanticContext
} from "./SemanticContext.js";
import {
    SemanticModel
} from "./SemanticModel.js";
import {
    SemanticBinder
} from "./visitors/SemanticBinder.js";
import { analyzeGuiSemantics } from "./gui/GuiSemanticAnalysis.js";

/**
 * Analizador semántico con ámbito de bloque.
 */
export class SemanticAnalyzer {

    constructor(options = {}) {
        this.globalNames =
            Object.freeze([
                ...DEFAULT_GLOBAL_SYMBOLS,
                ...(options.globalNames ?? [])
            ]);
    }

    /**
     * @param {any} ast
     * @param {{ linkage?: object|null, libraries?: Iterable<string> }} [options]
     * `linkage`: programa enlazado cuando el AST reúne varios archivos.
     * `libraries`: bibliotecas disponibles en lugar de las de la cabecera.
     */
    analyze(ast, options = {}) {
        const { model, errors } = this.collect(ast, options);

        if (errors.length === 1) {
            throw errors[0];
        }

        if (errors.length > 1) {
            throw SemanticError.aggregate(errors);
        }

        return model;
    }

    /**
     * Como `analyze`, pero devuelve los errores del usuario en lugar de
     * lanzarlos, junto con el modelo construido.
     */
    collect(ast, options = {}) {
        if (ast == null) {
            throw SemanticError.astRequired();
        }

        if (ast.type !== NodeTypes.PROGRAM) {
            throw SemanticError
                .programRequired(ast);
        }

        const context =
            bindSemanticContext(
                ast,
                this.globalNames,
                options
            );

        context.gui = analyzeGuiSemantics(ast, context);

        return {
            model: new SemanticModel(context),
            errors: [...context.errors]
        };
    }
}

/**
 * Construye el contexto semántico sin lanzar los errores del usuario: quien
 * llama decide si los informa.
 */
export function bindSemanticContext(ast, globalNames = DEFAULT_GLOBAL_SYMBOLS, options = {}) {
    const context =
        new SemanticContext(
            ast,
            globalNames,
            options
        );

    new SemanticBinder(context).bind(ast);

    return context;
}
