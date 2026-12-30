import { includesFiles } from "../../ast/core/IncludeNode.js";
import { SemanticAnalyzer } from "../../semantic/SemanticAnalyzer.js";
import { AddedGuiFunctionName } from "../../standard-library/LibraryNames.js";
import { LinkedProgram } from "../linking/LinkedProgram.js";

const ANALYZER = new SemanticAnalyzer({ globalNames: Object.values(AddedGuiFunctionName) });

/**
 * Lo que dice CLRS SDK de un programa, con la forma que usan los diagramas y la complejidad.
 *
 * El SDK da el árbol de cada archivo, qué ve cada uno y los errores. A qué se refiere cada nombre se calcula aquí y sólo si
 * alguien lo pregunta: el costo lo necesita también de los programas que él mismo transforma.
 *
 * @typedef {{ code: string, message: string, location: any|null }} ProgramProblem
 * @typedef {{
 *   path: string|null, name: string, tree: any|null, sees: readonly number[], libraries: readonly string[]
 * }} ProgramFile `path` es null si el documento no está guardado; `tree`, si tiene un error de sintaxis. `sees` son los
 *   archivos cuyos nombres puede usar, y él mismo.
 */
export class ProgramAnalysis {
    #semanticModel = null;

    /**
     * @param {{
     *   isCorrect: boolean, problems: readonly ProgramProblem[], files: readonly ProgramFile[], order: readonly number[]
     * }} program El primer archivo es el documento; no hay ninguno si no se pudo leer. `order` es en el que se ejecutan.
     */
    constructor({ isCorrect, problems, files, order }) {
        const ast = files[0]?.tree ?? null;

        this.ok = isCorrect;
        this.diagnostics = Object.freeze(problems.map(problem => Object.freeze(problem)));
        this.ast = ast;
        // Sin saber dónde está el documento no se pueden buscar los demás.
        this.linked = ast != null && files[0].path != null && includesFiles(ast) ? link(files, order) : null;

        Object.freeze(this);
    }

    /** null si el documento no se pudo leer. También existe con errores, para saber qué declara cada nombre. */
    get semanticModel() {
        if (this.#semanticModel == null && this.ast != null) {
            this.#semanticModel = ANALYZER.collect(this.linked?.ast ?? this.ast, { linkage: this.linked }).model;
        }

        return this.#semanticModel;
    }
}

function link(files, order) {
    return new LinkedProgram({
        rootId: files[0].path,
        units: order.map(position => {
            const { path, tree, sees, libraries } = files[position];

            return Object.freeze({
                id: path, ast: tree, includes: [], visible: new Set(sees.map(other => files[other].path)), libraries: new Set(libraries)
            });
        }),
        errors: []
    });
}
