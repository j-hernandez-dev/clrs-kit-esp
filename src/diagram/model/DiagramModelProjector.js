import { DiagramGenerationError } from "../../errors/DiagramGenerationError.js";
import { LanguageError } from "../../errors/LanguageError.js";
import { createDefaultDiagram } from "./DefaultDiagram.js";
import { DiagramVisitor } from "./DiagramVisitor.js";

/** AST → modelo, sin lexer, parser, estado de editor ni DOM. `sourceCode` es el texto del que salió el árbol. */
export class DiagramModelProjector {
    constructor({ diagramVisitorFactory = options => new DiagramVisitor(options), defaultDiagramFactory = createDefaultDiagram } = {}) {
        this.createVisitor = diagramVisitorFactory;
        this.createDefault = defaultDiagramFactory;
    }

    build(ast, { sourceCode = null, sourceOrigin = null, empty = false } = {}) {
        try {
            return empty ? this.createDefault() : this.createVisitor({ sourceCode, sourceOrigin }).build(ast);
        } catch (error) {
            if (error instanceof LanguageError) { throw error; }
            throw new DiagramGenerationError(error instanceof Error ? error.message : "Unknown diagram generation error.", null, { cause: error });
        }
    }
}
