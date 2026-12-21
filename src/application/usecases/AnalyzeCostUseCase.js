import {
    ApplicationError
} from "../../errors/ApplicationError.js";
import {
    applicationFailure,
    tryApplicationOperationSync
} from "../ApplicationResult.js";
import {
    requirePort
} from "../ports/ApplicationPorts.js";

export class AnalyzeCostUseCase {

    constructor(options = {}) {
        this.compilationService =
            requirePort(
                options.compilationService,
                "compilationService",
                ["analyzeSource"]
            );
    }

    /** `sourcePath` es necesaria si el archivo incluye otros. */
    execute(request = {}) {
        const { sourceCode, sourcePath = null } = request;

        if (typeof sourceCode !== "string") {
            return applicationFailure(
                ApplicationError.invalidRequest(
                    "AnalyzeCostUseCase requiere código fuente."
                )
            );
        }

        return tryApplicationOperationSync(
            () =>
                this.compilationService
                    .analyzeSource(sourceCode, sourcePath),
            { useCase: "analyze-cost" }
        );
    }
}
