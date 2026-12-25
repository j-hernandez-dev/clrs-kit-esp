import { createTokenInstance } from "chevrotain";
import { Dedent, EndOfLine, Indent, LBracket, LParen, RBracket, RParen } from "./tokens/Index.js";

const OPENINGS = new Set([LParen, LBracket]);
const CLOSINGS = new Set([RParen, RBracket]);

/**
 * Los tokens como los lee el parser: agrega un `EndOfLine` donde termina cada
 * instrucción o encabezado. Dentro de `()` y `[]` la instrucción continúa en la
 * línea siguiente, igual que para la sangría.
 *
 * Un bloque termina con su último símbolo, no donde empieza la línea que lo
 * cierra: su `Dedent` se coloca ahí para que no alargue la ubicación del nodo.
 *
 * @param {readonly import("chevrotain").IToken[]} tokens
 * @returns {import("chevrotain").IToken[]}
 */
export function withLineEnds(tokens) {
    const result = [];
    let previous = null;
    let depth = 0;
    let structure = [];

    for (const token of tokens) {
        // La sangría pertenece a la línea que empieza: va después del final.
        if (token.tokenType === Indent || token.tokenType === Dedent) {
            structure.push(token.tokenType === Dedent && previous != null ? at(previous, Dedent) : token);
            continue;
        }

        if (previous != null && depth === 0 && token.startLine !== previous.endLine) {
            result.push(at(previous, EndOfLine));
        }

        if (structure.length > 0) {
            result.push(...structure);
            structure = [];
        }

        result.push(token);

        if (OPENINGS.has(token.tokenType)) {
            depth += 1;
        } else if (CLOSINGS.has(token.tokenType)) {
            depth = Math.max(0, depth - 1);
        }

        previous = token;
    }

    if (previous != null && depth === 0) {
        result.push(at(previous, EndOfLine));
    }

    result.push(...structure);
    return result;
}

/** Un token sin texto en el lugar de otro, que es donde se señalan sus errores. */
function at({ startOffset, endOffset, startLine, endLine, startColumn, endColumn }, type) {
    return createTokenInstance(
        type, `<${type.name}>`, startOffset, endOffset, startLine, endLine, startColumn, endColumn
    );
}
