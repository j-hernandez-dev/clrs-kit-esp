import { LanguageError } from "../errors/LanguageError.js";
import { parseSource } from "../language/LanguageFrontend.js";
import { readTestProgram } from "./TestProgramReader.js";

/**
 * Las pruebas de un archivo a partir de su texto, sin analizar los que incluye.
 * Es lo que necesita una lista de pruebas mientras se escribe.
 *
 * @param {string} sourceCode
 * @returns {{ tests: readonly import("./TestProgramReader.js").ProgramTest[]|null, error: LanguageError|null }}
 *   `tests` es null si el archivo tiene un error de sintaxis: no se sabe qué hay.
 */
export function discoverTests(sourceCode) {
    try {
        const { ast } = parseSource(sourceCode);

        return { tests: readTestProgram({ ast, sourceCode }).tests, error: null };
    } catch (error) {
        if (!(error instanceof LanguageError)) { throw error; }

        return { tests: null, error };
    }
}
