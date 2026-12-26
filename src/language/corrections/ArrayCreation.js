import { Else, For, Identifier, LBracket, RBracket, While } from "../../lexer/tokens/Index.js";
import { isAssignment, readParameters, readStatements } from "../intelligence/SourceStatements.js";

/**
 * «A = []» en la línea anterior a la instrucción que necesita el arreglo.
 *
 * Crearlo dentro del ciclo que lo llena lo vaciaría en cada vuelta, y crear fuera la
 * fila de una matriz haría que todas fueran la misma. Por eso sale sólo de los ciclos
 * que recorren sus posiciones y de los bloques fuera de los cuales también se usa.
 *
 * @param {string} sourceCode
 * @param {string} name
 * @param {{ startLine: number, startColumn: number }} location dónde se escribe en una posición suya
 * @returns {{ startOffset: number, endOffset: number, newText: string } | null}
 */
export function arrayCreationEdit(sourceCode, name, { startLine, startColumn }) {
    const { statements } = readStatements(sourceCode);
    const position = statements.findLastIndex(({ tokens }) => tokens[0].startLine <= startLine);
    const written = statements[position]?.tokens.findIndex(token =>
        token.startLine === startLine && token.startColumn === startColumn && token.image === name) ?? -1;

    if (written < 0) {
        return null;
    }

    const indexNames = readIndexNames(statements[position].tokens.slice(written + 1));
    const region = { from: 0, to: statements.length };
    let target = position;

    for (const header of headersOf(statements, position)) {
        if (isFunction(statements, header)) {
            Object.assign(region, { from: header + 1, to: blockEnd(statements, header) });
            break;
        }
    }

    for (const header of headersOf(statements, position)) {
        const from = chainStart(statements, header);
        const to = blockEnd(statements, from);

        if (from < region.from) {
            break;
        }

        const isUsedOutside = statements.some(({ tokens }, index) => index >= region.from && index < region.to &&
            (index < from || index >= to) && !isInsideFunction(statements, index, region.from) &&
            tokens.some(token => token.tokenType === Identifier && token.image === name));

        if (isUsedOutside || visitsPositions(statements, header, indexNames)) {
            target = from;
        }
    }

    const [first] = statements[target].tokens;
    const lineStart = first.startOffset - first.startColumn + 1;
    const indentation = sourceCode.slice(lineStart, first.startOffset);

    return {
        startOffset: lineStart,
        endOffset: lineStart,
        newText: `${indentation}${name} = []${sourceCode.includes("\r\n") ? "\r\n" : "\n"}`
    };
}

/** Los nombres que hay en los índices que siguen a un arreglo. */
function readIndexNames(tokens) {
    const names = new Set();
    let depth = 0;

    for (const { tokenType, image } of tokens) {
        depth += tokenType === LBracket ? 1 : tokenType === RBracket ? -1 : 0;

        if (depth === 0 && tokenType !== RBracket) {
            break;
        }

        if (tokenType === Identifier) {
            names.add(image);
        }
    }

    return names;
}

/** Los encabezados que contienen una instrucción, de dentro hacia fuera. */
function* headersOf(statements, position) {
    let { indent } = statements[position];

    for (let index = position - 1; index >= 0; index -= 1) {
        if (statements[index].indent < indent) {
            ({ indent } = statements[index]);
            yield index;
        }
    }
}

/** El `si` al que pertenece un `sino`. */
function chainStart(statements, header) {
    const { indent } = statements[header];
    let start = header;

    while (statements[start].tokens[0].tokenType === Else && start > 0) {
        start = statements.findLastIndex((statement, index) => index < start && statement.indent <= indent);
    }

    return start;
}

/** Dónde termina lo que contiene un encabezado, también los `sino` de su `si`. */
function blockEnd(statements, header) {
    const { indent } = statements[header];
    const end = statements.findIndex((statement, index) => index > header &&
        (statement.indent < indent || (statement.indent === indent && statement.tokens[0].tokenType !== Else)));

    return end < 0 ? statements.length : end;
}

function isFunction(statements, header) {
    return readParameters(statements[header].tokens) != null && statements[header + 1]?.indent > statements[header].indent;
}

function isInsideFunction(statements, position, from) {
    return [...headersOf(statements, position)].some(header => header >= from && isFunction(statements, header));
}

/** ¿Cada vuelta del ciclo cambia un índice, sin volver a empezarlo dentro? */
function visitsPositions(statements, header, names) {
    const { tokens: [first, control] } = statements[header];

    if (first.tokenType !== For && first.tokenType !== While) {
        return false;
    }

    const body = statements.slice(header + 1, blockEnd(statements, header));

    return [...names].some(name => {
        const assignments = body.filter(({ tokens }) => isAssignment(tokens) && tokens[0].image === name);

        return (first.tokenType === For && control?.image === name) ||
            (assignments.length > 0 && assignments.every(({ tokens }) => tokens.slice(1).some(token => token.image === name)));
    });
}
