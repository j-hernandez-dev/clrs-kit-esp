import { EMPTY_FUNCTION_BODY_COMMENT } from "../../language/EmptyFunctionBody.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { DIAGRAM_EDITABLE_FIGURES } from "./DiagramEditSchema.js";
import { lineStartOffset, statementSubtreeEndOffset, blockIndentation, inferIndentationUnit } from "./DiagramTextLayout.js";
import { buildStatement } from "./DiagramReplacementEdits.js";

export function createFunctionEdit(
    sourceCode,
    lines,
    target,
    intent
) {
    const eol = sourceCode.includes("\r\n")
        ? "\r\n"
        : "\n";
    const identifier =
        intent.values.identifier.trim();
    const parameters =
        intent.values.parameters.trim();
    const indentationUnit =
        inferIndentationUnit(
            sourceCode,
            ""
        );
    const rendered = [
        `${identifier}(${parameters})`,
        `${indentationUnit}retornar 0`
    ].join(eol);
    const offset = target.principal
        ? lineStartOffset(
            lines,
            target.principal
        )
        : sourceCode.length;
    const prefix = sourceCode.slice(0, offset);
    const needsLeadingSeparator =
        prefix.length > 0 &&
        !prefix.endsWith(eol + eol);
    const leading = needsLeadingSeparator
        ? prefix.endsWith(eol)
            ? eol
            : eol + eol
        : "";
    const trailing = target.principal
        ? eol + eol
        : sourceCode.length === 0
            ? eol
            : "";

    return {
        startOffset: offset,
        endOffset: offset,
        newText:
            leading + rendered + trailing
    };
}

export function createInsertEdit(
    sourceCode,
    lines,
    block,
    intent
) {
    if (block.missingElseOwner != null) {
        return createMissingElseInsertEdit(
            sourceCode,
            lines,
            block,
            intent
        );
    }

    if (block.statements.length === 0) {
        return createEmptyBlockInsertEdit(
            sourceCode,
            lines,
            block,
            intent
        );
    }

    const offset = block.index <
        block.statements.length
        ? lineStartOffset(
            lines,
            block.statements[
                block.index
            ]
        )
        : statementSubtreeEndOffset(
            sourceCode,
            lines,
            block.statements.at(-1)
        );
    const indentation = blockIndentation(
        sourceCode,
        lines,
        block.statements
    );
    const indentationUnit =
        inferIndentationUnit(
            sourceCode,
            indentation
        );
    const eol = sourceCode.includes("\r\n")
        ? "\r\n"
        : "\n";
    const statementLines =
        buildInsertedStatementLines(
            intent.figure,
            intent.values,
            indentationUnit
        );
    const rendered = statementLines
        .map(line => indentation + line)
        .join(eol);
    const atEnd = offset === sourceCode.length;
    let newText;

    if (!atEnd) {
        newText = rendered + eol;
    } else if (
        sourceCode.endsWith("\n") ||
        sourceCode === ""
    ) {
        newText = rendered + eol;
    } else {
        newText = eol + rendered;
    }

    return {
        startOffset: offset,
        endOffset: offset,
        newText
    };
}

function createMissingElseInsertEdit(
    sourceCode,
    lines,
    block,
    intent
) {
    const owner = block.missingElseOwner;
    const headerLine = lines[
        owner?.location?.startLine - 1
    ];

    if (!headerLine) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    const header = sourceCode.slice(
        headerLine.startOffset,
        headerLine.contentEndOffset
    );
    const indentation =
        header.match(/^[\t ]*/u)?.[0] ?? "";
    const indentationUnit =
        inferIndentationUnit(
            sourceCode,
            indentation
        );
    const eol = sourceCode.includes("\r\n")
        ? "\r\n"
        : "\n";
    const statementLines =
        buildInsertedStatementLines(
            intent.figure,
            intent.values,
            indentationUnit
        );
    const rendered = [
        `${indentation}sino`,
        ...statementLines.map(line =>
            indentation + indentationUnit + line
        )
    ].join(eol);
    const offset = statementSubtreeEndOffset(
        sourceCode,
        lines,
        owner
    );
    const atEnd = offset === sourceCode.length;
    let newText;

    if (!atEnd) {
        newText = rendered + eol;
    } else if (
        sourceCode.endsWith("\n") ||
        sourceCode === ""
    ) {
        newText = rendered + eol;
    } else {
        newText = eol + rendered;
    }

    return {
        startOffset: offset,
        endOffset: offset,
        newText
    };
}

function createEmptyBlockInsertEdit(
    sourceCode,
    lines,
    block,
    intent
) {
    if (
        String(block.scopeId)
            .startsWith("function_") &&
        block.containerId ===
            `${block.scopeId}/body`
    ) {
        return createEmptyFunctionInsertEdit(
            sourceCode,
            lines,
            block,
            intent
        );
    }

    const rootContainer =
        block.containerId ===
            "top_level/body" ||
        block.containerId ===
            "__main__/body";

    if (!rootContainer) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    const eol = sourceCode.includes("\r\n")
        ? "\r\n"
        : "\n";
    const rendered = buildInsertedStatementLines(
        intent.figure,
        intent.values,
        inferIndentationUnit(sourceCode, "")
    ).join(eol);
    const offset = block.emptyInsertionAnchor
        ? lineStartOffset(
            lines,
            block.emptyInsertionAnchor
        )
        : sourceCode.length;
    const prefix = sourceCode.slice(0, offset);
    const suffix = sourceCode.slice(offset);
    const leading =
        prefix.length > 0 &&
        !prefix.endsWith("\n")
            ? eol
            : "";
    const trailing = suffix.length > 0
        ? eol + eol
        : eol;

    return {
        startOffset: offset,
        endOffset: offset,
        newText:
            leading + rendered + trailing
    };
}

function createEmptyFunctionInsertEdit(
    sourceCode,
    lines,
    block,
    intent
) {
    const headerLineIndex =
        block.emptyInsertionAnchor
            ?.location?.startLine - 1;
    const markerLine =
        lines[headerLineIndex + 1];

    if (!markerLine) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    const markerText = sourceCode.slice(
        markerLine.startOffset,
        markerLine.contentEndOffset
    );
    const indentation =
        markerText.match(/^[\t ]*/u)?.[0] ??
        "";

    if (
        markerText.trim() !==
            EMPTY_FUNCTION_BODY_COMMENT ||
        indentation === ""
    ) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    const eol = sourceCode.includes("\r\n")
        ? "\r\n"
        : "\n";
    const indentationUnit =
        inferIndentationUnit(
            sourceCode,
            indentation
        );
    const rendered = buildInsertedStatementLines(
        intent.figure,
        intent.values,
        indentationUnit
    )
        .map(line => indentation + line)
        .join(eol);

    return {
        startOffset: markerLine.startOffset,
        endOffset: markerLine.contentEndOffset,
        newText: rendered
    };
}

function buildInsertedStatementLines(
    figure,
    values,
    indentationUnit
) {
    const header = buildStatement(
        figure,
        values,
        ""
    );

    switch (figure) {
        case DIAGRAM_EDITABLE_FIGURES.IF:
        case DIAGRAM_EDITABLE_FIGURES.WHILE:
            return [
                header,
                `${indentationUnit}escribir resultado`
            ];

        case DIAGRAM_EDITABLE_FIGURES.FOR_TO:
        case DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO:
            return [
                header,
                `${indentationUnit}escribir ${values.variable.trim()}`
            ];

        default:
            return [header];
    }
}
