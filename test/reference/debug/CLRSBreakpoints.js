import { sourcePathKey } from "../../../src/api/host/language.js";

/**
 * Los puntos de interrupción de una sesión: los que pide VS Code y los que
 * entiende el programa. Se guardan por archivo, porque VS Code envía todos los de
 * uno cada vez que cambia alguno.
 */
export class CLRSBreakpoints {
    #bySource = new Map();
    #ids = new Map();

    /** @param {import("./BreakpointExpressionCompiler.js").BreakpointExpressionCompiler} compiler */
    constructor(compiler) {
        this.compiler = compiler;
    }

    /** Los que recibe el programa. */
    get active() {
        return [...this.#bySource.values()].flat();
    }

    /** Si alguno detiene el programa: uno de registro sólo escribe. */
    get canStop() {
        return this.active.some(({ logSegments }) => logSegments == null);
    }

    /**
     * Sustituye los de un archivo. Al empezar, VS Code reenvía los de todos los
     * documentos: los de un archivo que no es del programa se responden, pero no
     * cambian nada.
     *
     * @param {string|undefined} sourcePath
     * @param {readonly any[]} requested
     * @param {import("./CLRSDebugSources.js").CLRSDebugSources|null} sources
     * @returns {{ breakpoints: any[], isChanged: boolean }} la respuesta para VS Code
     */
    replace(sourcePath, requested, sources) {
        const target = sources?.lookup(sourcePath) ?? null;
        const ownFunctions = target == null ? null : sources.findFunctions(target.sourceIndex);
        const active = [];
        const breakpoints = requested.map(request => {
            const id = this.#identify(sourcePath, request);
            const { line, message, value } = this.#resolve(request, target, sources, ownFunctions);

            if (message != null) { return { id, verified: false, line: request.line, message }; }

            active.push({ id, line, ...value, ...(target.sourceIndex == null ? {} : { sourceIndex: target.sourceIndex }) });

            return { id, verified: true, line };
        });

        if (target != null) { this.#bySource.set(sourcePathKey(sourcePath), active); }

        return { breakpoints, isChanged: target != null };
    }

    #resolve(request, target, sources, ownFunctions) {
        if (target == null) { return { message: "El archivo no forma parte del programa iniciado." }; }
        if (!Number.isInteger(request.line) || request.line < 1) {
            return { message: "El punto de interrupción no tiene una línea válida." };
        }

        const line = sources.findLine(target.sourceIndex, request.line);

        if (line == null) { return { message: "Desde esta línea no hay ninguna instrucción en la que detenerse." }; }

        const { ok, value, error } = this.compiler.compileBreakpoint(request, { ownFunctions });

        return ok ? { line, value } : { message: error };
    }

    /** El mismo punto conserva su identificador aunque VS Code lo vuelva a enviar. */
    #identify(sourcePath, { line, column = 0 }) {
        const key = `${sourcePath == null ? "" : sourcePathKey(sourcePath)}:${line}:${column}`;

        if (!this.#ids.has(key)) { this.#ids.set(key, this.#ids.size + 1); }

        return this.#ids.get(key);
    }
}
