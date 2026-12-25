import { applicationSuccess } from "../ApplicationResult.js";
import { requirePort } from "../ports/ApplicationPorts.js";

/** Ejecuta las pruebas de un archivo `.prueba.clrs`. */
export class RunTestsUseCase {

    constructor({ compilationService, testExecutor }) {
        this.compilationService = requirePort(compilationService, "compilationService", ["tryPrepareTestProgram"]);
        this.testExecutor = requirePort(testExecutor, "testExecutor", ["execute"]);
    }

    /**
     * @param {{
     *   sourceCode: string, sourcePath: string, workingDirectory?: string|null, signal?: AbortSignal|null,
     *   onStart?: (test: object) => void, onResult?: (result: object) => void
     * }} request
     * @returns {Promise<any>} un fallo si el programa tiene errores; si no, el
     * valor son los resultados, hayan pasado las pruebas o no.
     */
    async execute({ sourceCode, sourcePath, ...options }) {
        const prepared = await this.compilationService.tryPrepareTestProgram(sourceCode, sourcePath);

        return prepared.ok
            ? applicationSuccess(await this.testExecutor.execute({ program: prepared.value, ...options }))
            : prepared;
    }
}
