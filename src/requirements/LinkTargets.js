import { analyzeTolerantSource } from "../language/intelligence/TolerantSourceAnalyzer.js";
import { scanIncludeHeader } from "../language/linking/IncludeHeader.js";
import { maskComments } from "../language/SourceComments.js";
import { SourceText } from "../language/CommentLines.js";

/**
 * Localiza el código al que se refiere un comentario de `#implementa` o
 * `#verifica`: la primera línea de código que sigue, sin contar comentarios,
 * líneas vacías ni la cabecera de inclusiones. No necesita un programa válido.
 *
 * @param {string} source
 * @returns {(commentEndOffset: number) => Readonly<{
 *   functionName: string|null, code: string, location: object
 * }>|null}
 *   `functionName` es la función declarada en esa línea o la que la contiene.
 */
export function createTargetLocator(source) {
    const text = new SourceText(source);
    const code = maskComments(source);
    const headerEnd = scanIncludeHeader(source).at(-1)?.endOffset ?? 0;
    const { findFunction } = analyzeTolerantSource(source);

    return commentEndOffset => {
        const nextCode = /\S[^\r\n]*/gu;
        nextCode.lastIndex = Math.max(commentEndOffset, headerEnd);
        const match = nextCode.exec(code);

        if (match == null) {
            return null;
        }

        const line = match[0].trimEnd();
        const location = text.locate(match.index, match.index + line.length);

        return Object.freeze({
            functionName: findFunction(location.startLine)?.name ?? null,
            code: line,
            location
        });
    };
}
