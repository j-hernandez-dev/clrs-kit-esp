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

    analyze(ast) {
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
                this.globalNames
            );

        context.gui = analyzeGuiSemantics(ast, context);

        if (context.errors.length === 1) {
            throw context.errors[0];
        }

        if (context.errors.length > 1) {
            throw SemanticError.aggregate(
                context.errors
            );
        }

        return new SemanticModel(context);
    }
}

/**
 * Construye el contexto semántico sin lanzar los errores del usuario: quien
 * llama decide si los informa.
 */
export function bindSemanticContext(ast, globalNames = DEFAULT_GLOBAL_SYMBOLS) {
    const context =
        new SemanticContext(
            ast,
            globalNames
        );

    new SemanticBinder(context).bind(ast);

    return context;
}
