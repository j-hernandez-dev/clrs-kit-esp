import {
    LanguageError
} from "../../../src/api/shared/diagnostics.js";
import {
    DiagramGenerationError,
    DiagramModelProjector,
    createDefaultDiagram
} from "../../../src/api/shared/visualization.js";
import {
    tryParseSource
} from "../../../src/api/shared/language.js";

/**
 * Convierte código fuente en AST y modelo de diagrama sin depender de React.
 */
export class DiagramService {

    constructor(options = {}) {
        this.parseSource =
            options.parseSource ??
            tryParseSource;
        this.projector = new DiagramModelProjector({
            diagramVisitorFactory: options.diagramVisitorFactory,
            defaultDiagramFactory: options.defaultDiagramFactory ?? createDefaultDiagram
        });
    }

    buildFromSource(
        sourceCode,
        options = {}
    ) {
        if (
            typeof sourceCode === "string" &&
            sourceCode.trim() === ""
        ) {
            return success({
                sourceCode,
                ast: null,
                diagram:
                    this.projector.build(null, { empty: true }),
                empty: true
            });
        }

        try {
            const frontendResult =
                this.parseSource(sourceCode);

            if (!frontendResult.ok) {
                return failure(
                    frontendResult.errors
                );
            }

            const ast =
                frontendResult.value.ast;
            const diagram =
                this.projector.build(ast, {
                    sourceCode,
                    sourceOrigin:
                        options.sourceOrigin ??
                        null
                });

            return success({
                sourceCode,
                tokens:
                    frontendResult.value.tokens,
                cst:
                    frontendResult.value.cst,
                ast,
                diagram,
                empty: false
            });
        } catch (error) {
            return failure([
                normalizeDiagramError(error)
            ]);
        }
    }
}

function success(value) {
    return {
        ok: true,
        value,
        errors: []
    };
}

function failure(errors) {
    return {
        ok: false,
        value: null,
        errors
    };
}

function normalizeDiagramError(error) {
    if (error instanceof LanguageError) {
        return error;
    }

    return new DiagramGenerationError(
        error instanceof Error
            ? error.message
            : "Unknown diagram generation error.",
        null,
        { cause: error }
    );
}
