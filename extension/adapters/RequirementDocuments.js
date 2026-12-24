import path from "node:path";

/** Un documento CLRS del disco o sin guardar; no la versión de Git de una comparación. */
export function isRequirementDocument(document, languageId) {
    return document?.languageId === languageId && ["file", "untitled"].includes(document.uri.scheme);
}

/**
 * Un documento del editor como lo recibe `RequirementProjectService`. Sin
 * guardar no tiene ruta, y su proyecto es sólo él mismo.
 */
export function describeRequirementDocument(document) {
    return {
        sourceCode: document.getText(),
        documentName: path.basename(document.fileName),
        sourcePath: document.uri.scheme === "file" ? document.uri.fsPath : null
    };
}
