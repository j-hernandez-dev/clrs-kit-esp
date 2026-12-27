import {
    ApplicationError
} from "../../errors/ApplicationError.js";
import {
    applicationFailure
} from "../ApplicationResult.js";
import {
    requirePort
} from "../ports/ApplicationPorts.js";
import { isTestFile } from "../../standard-library/testing/TestConventions.js";

export class GenerateJavaScriptUseCase {

    constructor(options = {}) {
        this.compilationService =
            requirePort(
                options.compilationService,
                "compilationService",
                ["tryCompileSource"]
            );
    }

    async execute(request = {}) {
        const {
            sourceCode,
            sourcePath
        } = request;

        if (
            typeof sourceCode !== "string" ||
            typeof sourcePath !== "string" ||
            sourcePath.length === 0
        ) {
            return applicationFailure(
                ApplicationError.invalidRequest(
                    "GenerateJavaScriptUseCase requiere código y ruta de origen."
                )
            );
        }

        // Como programa no ejecuta ninguna: terminaría bien aunque todas fallaran.
        if (isTestFile(sourcePath)) {
            return applicationFailure(ApplicationError.invalidRequest(
                `«${sourcePath.split(/[\\/]/u).at(-1)}» es un archivo de pruebas, y un proyecto exportado no las ejecuta. ` +
                "Genera el código JavaScript desde el programa que prueba."));
        }

        return this.compilationService
            .tryCompileSource(
                sourceCode,
                sourcePath,
                { temporary: false, exportProject: true,
                    ...(request.signal ? { signal: request.signal } : {}) }
            );
    }
}
