import {
    NodeTypes
} from "../ast/core/NodeTypes.js";
import {
    SemanticError
} from "../errors/SemanticError.js";
import {
    programOrder
} from "../language/SourceOrder.js";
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
import { checkCalls } from "./CallRules.js";
import { checkIndexing } from "./IndexingRules.js";
import { checkLibraryTypes } from "./LibraryTypeRules.js";
import { checkPointers } from "./PointerRules.js";
import { checkFields } from "./FieldRules.js";
import { LibraryModule } from "../standard-library/LibraryNames.js";
import { ValueTypes } from "./ValueTypes.js";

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
        const getSymbol = node => context.symbolByNode.get(node) ?? null;

        context.valueTypes = new ValueTypes(ast, getSymbol, { hasPointers: context.librariesFrom().has(LibraryModule.MEMORY) });
        checkIndexing(context.valueTypes, error => context.report(error));
        checkLibraryTypes(ast, getSymbol, error => context.report(error));
        const scope = {
            librariesFrom: sourceId => context.librariesFrom(sourceId),
            report: error => context.report(error)
        };

        checkCalls(context.valueTypes, scope.report);
        checkPointers(context.valueTypes, scope);
        checkFields(context.valueTypes, {
            ...scope,
            structuresFrom: sourceId => context.structuresFrom(sourceId),
            methodsOf: structure => context.methods.get(structure) ?? new Map(),
            methodsFrom: (sourceId, name) => context.methodsFrom(sourceId, name),
            findHidden: field => context.findStructureWith(field),
            findHiddenMethod: name => context.findStructureWithMethod(name),
            findFunction: (name, sourceId) => context.hasFunction(name, sourceId)
        });

        const inOrder = programOrder(context.linkage);

        return {
            model: new SemanticModel(context),
            // Los cuerpos de las funciones se analizan al final, pero sus
            // errores se leen en el orden del archivo.
            errors: [...context.errors].sort((left, right) => inOrder(left.location, right.location))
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
