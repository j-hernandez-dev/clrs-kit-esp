import { DiagramModelProjector } from "../../src/diagram/model/DiagramModelProjector.js";
import { parseSource } from "./ProgramReader.js";

/** El modelo del diagrama de un texto, sin documento ni mensajes. Falla si el texto no se puede leer. */
export function readDiagram(sourceCode, { sourceOrigin = null } = {}) {
    const empty = sourceCode.trim() === "";

    return new DiagramModelProjector().build(empty ? null : parseSource(sourceCode).ast, { sourceCode, sourceOrigin, empty });
}
