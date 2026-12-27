import { tryParseSource } from "../../src/language/LanguageFrontend.js";
import { DiagramModelProjector } from "../../src/diagram/model/DiagramModelProjector.js";

/** El modelo del diagrama de un texto, sin documento ni mensajes. Falla si el texto no se puede leer. */
export function readDiagram(sourceCode, { sourceOrigin = null } = {}) {
    const empty = sourceCode.trim() === "";
    const read = empty ? null : tryParseSource(sourceCode);

    if (read?.ok === false) {
        throw read.errors[0];
    }

    return new DiagramModelProjector().build(read?.value.ast ?? null, { sourceCode, sourceOrigin, empty });
}
