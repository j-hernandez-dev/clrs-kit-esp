import { indentationWidth } from "../../lexer/Indentation.js";
import { scanTokens } from "../../lexer/Lexer.js";
import { Assignment, Colon, Comma, Dot, Identifier, LBracket, LParen, RBracket, RParen } from "../../lexer/tokens/Index.js";

const CLOSINGS = new Map([[LParen, RParen], [LBracket, RBracket]]);

/**
 * @typedef {object} SourceStatement
 * @property {number} index su posición en el documento
 * @property {import("chevrotain").IToken[]} tokens
 * @property {number} indent columnas de sangría de su línea
 */

/**
 * Las instrucciones y los encabezados de un texto, aunque tenga errores.
 *
 * Dentro de `()` y `[]` una instrucción continúa en la línea siguiente. Si falta
 * el cierre, termina en su línea: no arrastra al resto del documento.
 *
 * @param {string} sourceCode
 */
export function readStatements(sourceCode) {
    const lines = sourceCode.split("\n");
    const { tokens, comments } = scanTokens(sourceCode);
    const closings = matchDelimiters(tokens);
    /** @type {SourceStatement[]} */
    const statements = [];
    let joinedUntil = -1;

    tokens.forEach((token, index) => {
        if (index > joinedUntil && startsLine(tokens, index)) {
            statements.push({
                index: statements.length,
                tokens: [],
                indent: indentationWidth(lines[token.startLine - 1])
            });
        }

        statements.at(-1).tokens.push(token);
        joinedUntil = Math.max(joinedUntil, closings.get(index) ?? -1);
    });

    return { lines, tokens, comments, statements };
}

/**
 * Las llamadas que hay en unos símbolos, en orden, con el primer símbolo de cada
 * argumento. `open` son las que siguen abiertas al final, de fuera hacia dentro,
 * y su `position` es el argumento que se está escribiendo.
 *
 * @param {readonly import("chevrotain").IToken[]} tokens
 */
export function readCalls(tokens) {
    const calls = [];
    const open = [];
    const startArgument = token => {
        const call = open.at(-1)?.call;

        if (call != null) {
            call.arguments[call.position] ??= token;
        }
    };

    tokens.forEach((token, index) => {
        const type = token.tokenType;

        if (CLOSINGS.has(type)) {
            startArgument(token);
            const callee = type === LParen && tokens[index - 1]?.tokenType === Identifier ? tokens[index - 1] : null;
            const call = callee == null ? null : { callee, arguments: [], position: 0 };

            if (call != null) {
                calls.push(call);
            }

            open.push({ closing: CLOSINGS.get(type), call });
        } else if (type === RParen || type === RBracket) {
            const opening = open.findLastIndex(({ closing }) => closing === type);

            if (opening >= 0) {
                open.length = opening;
            }
        } else if (type !== Comma) {
            startArgument(token);
        } else if (open.at(-1)?.call != null) {
            open.at(-1).call.position += 1;
        }
    });

    return { calls, open: open.map(({ call }) => call).filter(call => call != null) };
}

/** `nombre =`, al comienzo de una instrucción. Escribir en una posición no declara el arreglo. */
export function isAssignment(tokens) {
    return tokens[0]?.tokenType === Identifier && tokens[1]?.tokenType === Assignment;
}

/** `nombre:`, al comienzo de una línea: el campo de una estructura. */
export function isField(tokens) {
    return tokens[0]?.tokenType === Identifier && tokens[1]?.tokenType === Colon;
}

/** `Persona.`, al comienzo de una línea que podría declarar un método. */
export function isMethodHeader(tokens) {
    return [Identifier, Dot, Identifier, LParen].every((type, index) => tokens[index]?.tokenType === type);
}

/**
 * Los parámetros de `Nombre(…)`, o de `Estructura.Nombre(…)`, si ocupa toda la instrucción,
 * o null. Con un bloque debajo es la declaración de una función; sin él, una llamada.
 */
export function readParameters(tokens) {
    const opening = isMethodHeader(tokens) ? 3 : 1;

    if (tokens[0]?.tokenType !== Identifier || tokens[opening]?.tokenType !== LParen ||
        closingIndex(tokens, opening) !== tokens.length - 1) {
        return null;
    }

    const parameters = [];
    let group = [];

    for (const token of tokens.slice(opening + 1)) {
        if (token.tokenType !== Comma && token !== tokens.at(-1)) {
            group.push(token);
            continue;
        }

        const [name, ...brackets] = group;

        if (name?.tokenType === Identifier && brackets.every(({ tokenType }) => tokenType === LBracket || tokenType === RBracket)) {
            parameters.push({ token: name, label: name.image + "[]".repeat(brackets.length / 2) });
        }

        group = [];
    }

    return parameters;
}

/** La posición de cada apertura que se cierra y la de su cierre. */
function matchDelimiters(tokens) {
    const matches = new Map();
    const open = [];

    tokens.forEach((token, index) => {
        const type = token.tokenType;

        if (CLOSINGS.has(type)) {
            open.push(index);
        } else if (type === RParen || type === RBracket) {
            const opening = open.findLastIndex(candidate => CLOSINGS.get(tokens[candidate].tokenType) === type);

            if (opening >= 0) {
                matches.set(open[opening], index);
                open.length = opening;
            }
        }
    });

    return matches;
}

/** Dónde se cierra la apertura de `start`, o -2 si no se cierra. */
function closingIndex(tokens, start) {
    return matchDelimiters(tokens.slice(start)).get(0) + start || -2;
}

function startsLine(tokens, index) {
    return index === 0 || tokens[index].startLine !== tokens[index - 1].endLine;
}
