import { sourcePathKey } from "../../src/api/host/language.js";

/**
 * Posiciones y rangos entre el lenguaje y VS Code. El lenguaje cuenta líneas y
 * columnas desde 1, y su última columna es la del último carácter; VS Code
 * cuenta desde 0 y su final es exclusivo.
 */

export function toLanguagePosition(position) {
    return { line: (position?.line ?? -1) + 1, column: (position?.character ?? -1) + 1 };
}

/** Un rango dentro del documento, con al menos un carácter para que se vea. */
export function createVSCodeRange(vscode, document, location) {
    const lengthOf = line => document.lineAt(line).text.length;
    const lastLine = Math.max((document.lineCount ?? 1) - 1, 0);
    const startLine = clamp((location?.startLine ?? 1) - 1, 0, lastLine);
    const endLine = clamp((location?.endLine ?? location?.startLine ?? 1) - 1, startLine, lastLine);
    let startColumn = clamp((location?.startColumn ?? 1) - 1, 0, lengthOf(startLine));
    let endColumn = clamp(
        location?.endColumn ?? location?.startColumn ?? 1,
        endLine === startLine ? startColumn : 0,
        lengthOf(endLine)
    );

    if (startLine === endLine && startColumn === endColumn) {
        if (endColumn < lengthOf(startLine)) {
            endColumn += 1;
        } else if (startColumn > 0) {
            startColumn -= 1;
        }
    }

    return new vscode.Range(startLine, startColumn, endLine, endColumn);
}

/** Rango entre dos desplazamientos del texto; puede estar vacío. */
export function createVSCodeOffsetRange(vscode, document, startOffset, endOffset) {
    const start = document.positionAt(startOffset);
    const end = document.positionAt(endOffset);

    return new vscode.Range(start.line, start.character, end.line, end.character);
}

/** Rango en un archivo que quizá no está abierto: no se puede ajustar a su texto. */
export function createForeignRange(vscode, location) {
    const startLine = Math.max((location.startLine ?? 1) - 1, 0);

    return new vscode.Range(
        startLine,
        Math.max((location.startColumn ?? 1) - 1, 0),
        Math.max((location.endLine ?? location.startLine ?? 1) - 1, startLine),
        Math.max(location.endColumn ?? location.startColumn ?? 1, 0)
    );
}

/** La URI y el rango de una ubicación, en el documento o en el archivo incluido donde está. */
export function resolveVSCodeLocation(vscode, document, location) {
    const sourceId = location?.sourceId;
    const own = document?.uri?.scheme === "file" ? sourcePathKey(document.uri.fsPath) : null;

    return sourceId == null || sourcePathKey(sourceId) === own
        ? { uri: document.uri, range: createVSCodeRange(vscode, document, location) }
        : { uri: vscode.Uri.file(sourceId), range: createForeignRange(vscode, location) };
}

export function createVSCodeLocation(vscode, document, location) {
    const { uri, range } = resolveVSCodeLocation(vscode, document, location);

    return new vscode.Location(uri, range);
}

function clamp(value, minimum, maximum) {
    return Math.min(Math.max(Number.isFinite(value) ? value : minimum, minimum), maximum);
}
