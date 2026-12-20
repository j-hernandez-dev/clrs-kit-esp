import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { findBlockCommentContinuationLines, maskComments } from "../../language/SourceComments.js";

export function lineStartOffset(lines, statement) {
    const line = lines[
        statement?.location?.startLine - 1
    ];

    if (!line) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    return line.startOffset;
}

export function statementSubtreeEndOffset(
    sourceCode,
    lines,
    statement
) {
    const lineIndex =
        statement?.location?.startLine - 1;
    const line = lines[lineIndex];

    if (!line) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    const header = sourceCode.slice(
        line.startOffset,
        line.contentEndOffset
    );
    const baseIndent = indentationWidth(
        header
    );

    for (
        let index = lineIndex + 1;
        index < lines.length;
        index += 1
    ) {
        const candidate = lines[index];
        const text = sourceCode.slice(
            candidate.startOffset,
            candidate.contentEndOffset
        );

        // El interior de un comentario de bloque sigue a la línea que lo
        // abre: nunca termina un bloque ni recibe una inserción.
        if (
            text.trim() === "" ||
            candidate.continuesComment
        ) {
            continue;
        }

        const belongs = line => {
            const indent = indentationWidth(line);
            const continuation =
                statement.type ===
                    NodeTypes.IF_STATEMENT &&
                indent === baseIndent &&
                /^\s*sino(?:\s+si\b)?/iu.test(line);

            return indent > baseIndent || continuation;
        };

        if (
            !belongs(text) &&
            !commentBelongsToBlock(
                sourceCode,
                lines,
                index,
                belongs
            )
        ) {
            return candidate.startOffset;
        }
    }

    return sourceCode.length;
}

/**
 * La sangría de un comentario no tiene significado: uno escrito más a la
 * izquierda que su bloque sigue perteneciendo a él si la siguiente línea de
 * código también pertenece. Sólo aplica a líneas que contienen únicamente
 * comentarios.
 */
export function commentBelongsToBlock(
    sourceCode,
    lines,
    index,
    belongs
) {
    if (!lines[index]?.commentOnly) {
        return false;
    }

    for (
        let next = index + 1;
        next < lines.length;
        next += 1
    ) {
        const line = lines[next];
        const text = sourceCode.slice(
            line.startOffset,
            line.contentEndOffset
        );

        if (
            text.trim() === "" ||
            line.continuesComment ||
            line.commentOnly
        ) {
            continue;
        }

        return belongs(text);
    }

    return false;
}

export function blockIndentation(
    sourceCode,
    lines,
    statements
) {
    const line = lines[
        statements[0]?.location
            ?.startLine - 1
    ];

    if (!line) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    return sourceCode.slice(
        line.startOffset,
        line.contentEndOffset
    ).match(/^[\t ]*/u)?.[0] ?? "";
}

export function inferIndentationUnit(
    sourceCode,
    baseIndentation
) {
    // Las líneas interiores de un comentario (por ejemplo, ` * nota`) no
    // indican la sangría del programa.
    const continuations =
        findBlockCommentContinuationLines(
            sourceCode
        );
    const candidates = sourceCode
        .split(/\r?\n/u)
        .filter((line, index) =>
            line.trim() !== "" &&
            !continuations.has(index + 1)
        )
        .map(line =>
            line.match(/^[\t ]*/u)?.[0] ?? ""
        )
        .filter(indentation =>
            indentation.startsWith(
                baseIndentation
            ) &&
            indentation.length >
                baseIndentation.length
        )
        .map(indentation =>
            indentation.slice(
                baseIndentation.length
            )
        )
        .sort(
            (left, right) =>
                indentationWidth(left) -
                indentationWidth(right)
        );

    return candidates[0] ?? "    ";
}

export function indexLines(sourceCode) {
    const lines = [];
    const continuations =
        findBlockCommentContinuationLines(
            sourceCode
        );
    const withoutComments =
        maskComments(sourceCode);
    let startOffset = 0;

    for (
        let index = 0;
        index <= sourceCode.length;
        index += 1
    ) {
        if (
            index < sourceCode.length &&
            sourceCode[index] !== "\n"
        ) {
            continue;
        }

        let contentEndOffset = index;

        if (
            contentEndOffset > startOffset &&
            sourceCode[contentEndOffset - 1] ===
                "\r"
        ) {
            contentEndOffset -= 1;
        }

        lines.push({
            startOffset,
            contentEndOffset,
            endOffset:
                index < sourceCode.length
                    ? index + 1
                    : index,
            continuesComment:
                continuations.has(
                    lines.length + 1
                ),
            commentOnly:
                sourceCode
                    .slice(startOffset, contentEndOffset)
                    .trim() !== "" &&
                withoutComments
                    .slice(startOffset, contentEndOffset)
                    .trim() === ""
        });
        startOffset = index + 1;
    }

    return lines;
}

/**
 * Última línea de un comentario de bloque que empieza en `lineIndex` y sigue
 * en las siguientes; la propia línea si no abre ninguno.
 */
export function lastCommentLine(lines, lineIndex) {
    let index = lineIndex;

    while (lines[index + 1]?.continuesComment) {
        index += 1;
    }

    return lines[index];
}

export function applyEdit(sourceCode, edit) {
    return (
        sourceCode.slice(0, edit.startOffset) +
        edit.newText +
        sourceCode.slice(edit.endOffset)
    );
}

export function indentationWidth(text) {
    const indentation =
        text.match(/^[\t ]*/u)?.[0] ?? "";

    return [...indentation].reduce(
        (width, character) =>
            width +
            (character === "\t" ? 4 : 1),
        0
    );
}
