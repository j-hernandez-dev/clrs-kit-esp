import { findCommentRanges } from "../../language/SourceComments.js";
import { scanIncludeHeader } from "../../language/linking/IncludeHeader.js";
import { LibraryModule } from "../../standard-library/LibraryNames.js";
import { isTestFile } from "../../standard-library/testing/TestConventions.js";
import { foldText } from "../../text/TextSearch.js";
import { readTestTags, TEST_TAGS_LABEL } from "./TestTags.js";

// Los tipos estándar de VS Code que ya usan los comentarios de requisitos.
const TOKEN_TYPES = Object.freeze({ label: "keyword", symbol: "operator", tag: "enumMember" });

const LABEL_HELP =
    "Etiquetas de la prueba que sigue, separadas por comas: `@etiquetas lenta, examen`. " +
    "Agrupan pruebas para ejecutar sólo esas. Puedes usar cualquier palabra.";

/** Tokens semánticos de las etiquetas, con la forma de `SemanticTokenService`. */
export function getTestTagTokens(sourceCode) {
    return readTestTags(sourceCode).marks.map(({ kind, location }) => Object.freeze({
        type: TOKEN_TYPES[kind],
        modifiers: Object.freeze([]),
        location
    }));
}

/**
 * Lo que se puede escribir en una posición de un comentario de bloque: la marca
 * `@etiquetas` o una etiqueta. Sólo en los archivos de pruebas, o en los que
 * incluyen la biblioteca mientras no tienen ese nombre.
 *
 * @param {{ sourceCode: string, sourcePath?: string|null }} document
 * @param {number} offset
 * @returns {readonly {
 *   kind: "label"|"tag", label: string, documentation: string, insertText: string,
 *   startOffset: number, endOffset: number, suggestNext: boolean
 * }[]}
 */
export function getTestTagCompletions({ sourceCode, sourcePath = null }, offset) {
    const comment = findCommentRanges(sourceCode).find(({ kind, startOffset, endOffset, terminated }) =>
        kind === "block" && offset >= startOffset + 2 && offset <= (terminated ? endOffset - 2 : endOffset));

    if (comment == null || !isAboutTests(sourceCode, sourcePath)) {
        return [];
    }

    const start = Math.max(comment.startOffset + 2, sourceCode.lastIndexOf("\n", offset - 1) + 1);
    const written = sourceCode.slice(start, offset);
    const mark = /^[\s*]*(@\p{L}*)$/u.exec(written)?.[1];

    if (mark != null) {
        return TEST_TAGS_LABEL.startsWith(mark) ? [{
            kind: "label", label: TEST_TAGS_LABEL, documentation: LABEL_HELP, insertText: TEST_TAGS_LABEL,
            startOffset: offset - mark.length, endOffset: offset, suggestNext: true
        }] : [];
    }

    const [, previous, typed] = /^[\s*]*@etiquetas\s+(?:(.*),)?\s*([^,\s]*)$/u.exec(written) ?? [];

    if (typed == null) {
        return [];
    }

    // Las que ya usan otras pruebas del archivo, para repetirlas igual.
    const used = new Set((previous ?? "").split(",").map(tag => foldText(tag.trim())));
    const own = readTestTags(sourceCode).lines
        .filter(({ location }) => location.startLine !== lineOf(sourceCode, offset))
        .flatMap(({ tags }) => tags);

    return [...new Set(own)]
        .filter(tag => !used.has(tag))
        .map(tag => ({
            kind: "tag", label: tag, documentation: "Etiqueta de otra prueba de este archivo.", insertText: tag,
            startOffset: offset - typed.length, endOffset: offset, suggestNext: false
        }));
}

/**
 * La ayuda de `@etiquetas`. Las palabras que le siguen las define quien las usa.
 *
 * @param {string} sourceCode
 * @param {{ line: number, column: number }} position
 */
export function getTestTagHover(sourceCode, { line, column }) {
    const mark = readTestTags(sourceCode).marks.find(({ location }) =>
        location.startLine === line && column >= location.startColumn && column <= location.endColumn);

    return mark?.kind === "label"
        ? { title: TEST_TAGS_LABEL, documentation: LABEL_HELP, location: mark.location }
        : null;
}

function isAboutTests(sourceCode, sourcePath) {
    return isTestFile(sourcePath) || scanIncludeHeader(sourceCode).some(({ path }) => path === LibraryModule.TESTING);
}

function lineOf(sourceCode, offset) {
    return sourceCode.slice(0, offset).split(/\r\n?|\n/u).length;
}
