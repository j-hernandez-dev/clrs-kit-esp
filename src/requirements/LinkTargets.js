import { scanIncludeHeader } from "../language/linking/IncludeHeader.js";
import { maskComments } from "../language/SourceComments.js";
import { SourceText } from "../language/CommentLines.js";

/**
 * En qué función está el código de cada línea: `[línea, función]`, y vale hasta la siguiente. Fuera de todas es null. El
 * nombre de un método lleva delante el de su estructura.
 *
 * @typedef {readonly (readonly [line: number, functionName: string|null])[]} FunctionLines
 */

/**
 * Localiza el código al que se refiere un comentario de `#implementa` o
 * `#verifica`: la primera línea de código que sigue, sin contar comentarios,
 * líneas vacías ni la cabecera de inclusiones. No necesita un programa válido.
 *
 * @param {string} source
 * @param {FunctionLines} functions
 * @returns {(commentEndOffset: number) => Readonly<{
 *   functionName: string|null, code: string, location: object
 * }>|null}
 *   `functionName` es la función declarada en esa línea o la que la contiene.
 */
export function createTargetLocator(source, functions) {
    const text = new SourceText(source);
    const code = maskComments(source);
    const headerEnd = scanIncludeHeader(source).at(-1)?.endOffset ?? 0;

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
            functionName: functions.findLast(([first]) => first <= location.startLine)?.[1] ?? null,
            code: line,
            location
        });
    };
}
