import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";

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

        if (text.trim() === "") {
            continue;
        }

        const indent = indentationWidth(text);
        const continuation =
            statement.type ===
                NodeTypes.IF_STATEMENT &&
            indent === baseIndent &&
            /^\s*sino(?:\s+si\b)?/iu.test(text);

        if (indent <= baseIndent && !continuation) {
            return candidate.startOffset;
        }
    }

    return sourceCode.length;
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
    const candidates = sourceCode
        .split(/\r?\n/u)
        .filter(line => line.trim() !== "")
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
                    : index
        });
        startOffset = index + 1;
    }

    return lines;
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
