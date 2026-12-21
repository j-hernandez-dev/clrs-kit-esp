import { EMPTY_FUNCTION_BODY_COMMENT } from "../../language/EmptyFunctionBody.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { DIAGRAM_EDITABLE_FIGURES, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";
import { statementSubtreeEndOffset, indentationWidth, lastCommentLine, commentBelongsToBlock } from "./DiagramTextLayout.js";
import { findCommentRanges } from "../../language/SourceComments.js";
import { isOnlyRootFunctionStatement, isSoleElseBranchStatement } from "./EditableDiagramStructure.js";

export function createUpdateEdit(
    sourceCode,
    lines,
    lineIndex,
    entity,
    intent
) {
    const line = lines[lineIndex];
    const endLine = lines[
        updateEndLine(entity) - 1
    ];

    if (!line || !endLine) {
        throw DiagramEditingError
            .entityNotFound(
                entity.location
            );
    }

    // Un comentario de bloque que empieza en la instrucción y sigue en
    // otras líneas se conserva: quitar su apertura dejaría el resto suelto.
    const trailingComment =
        endLine === lastCommentLine(lines, updateEndLine(entity) - 1)
            ? null
            : findCommentRanges(sourceCode).find(comment =>
                comment.kind === "block" &&
                comment.startOffset >= line.startOffset &&
                comment.startOffset < endLine.contentEndOffset &&
                comment.endOffset > endLine.contentEndOffset
            ) ?? null;
    const contentEnd =
        trailingComment?.startOffset ??
        endLine.contentEndOffset;
    const content = sourceCode.slice(
        line.startOffset,
        contentEnd
    );
    const indentation =
        content.match(/^[\t ]*/u)?.[0] ?? "";
    const statement = buildStatement(
        entity.figure,
        intent.values,
        content.slice(
            indentation.length
        )
    );

    return {
        startOffset:
            line.startOffset +
            indentation.length,
        endOffset:
            endLine.contentEndOffset,
        newText: trailingComment == null
            ? statement
            : statement + "  " +
                sourceCode.slice(
                    trailingComment.startOffset,
                    endLine.contentEndOffset
                )
    };
}

function updateEndLine(entity) {
    const multilineFigures = [
        DIAGRAM_EDITABLE_FIGURES.RETURN,
        DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT,
        DIAGRAM_EDITABLE_FIGURES.READ,
        DIAGRAM_EDITABLE_FIGURES.WRITE,
        DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL
    ];
    const startLine =
        entity.localLocation.startLine;

    return multilineFigures.includes(
        entity.figure
    )
        ? entity.statement?.location
            ?.endLine ?? startLine
        : startLine;
}

export function buildStatement(
    figure,
    values,
    oldStatement
) {
    const value = name =>
        values[name].trim();

    switch (figure) {
        case DIAGRAM_EDITABLE_FIGURES.RETURN:
            return `retornar ${value("expression")}`;
        case DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT:
            return `${value("target")} = ${value("expression")}`;
        case DIAGRAM_EDITABLE_FIGURES.READ:
            return `leer ${value("variables")}`;
        case DIAGRAM_EDITABLE_FIGURES.WRITE:
            return `escribir ${value("expressions")}`;
        case DIAGRAM_EDITABLE_FIGURES.IF:
            return (
                /^sino\s+si\b/iu.test(
                    oldStatement.trim()
                )
                    ? "sino si "
                    : "si "
            ) + value("condition");
        case DIAGRAM_EDITABLE_FIGURES.WHILE:
            return `mientras ${value("condition")}`;
        case DIAGRAM_EDITABLE_FIGURES.FOR_TO:
            return buildFor(values, "hasta");
        case DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO:
            return buildFor(values, "bajahasta");
        case DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL:
            return `${value("identifier")}(${value("arguments")})`;
        case DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION:
            return `${value("identifier")}(${value("parameters")})`;
        default:
            throw DiagramEditingError
                .invalidIntent(
                    "La figura no admite edición."
                );
    }
}

function buildFor(values, direction) {
    const step = (values.step ?? "").trim();

    return (
        `para ${values.variable.trim()} = ` +
        `${values.initialValue.trim()} ` +
        `${direction} ` +
        values.finalValue.trim() +
        (step === "" ? "" : ` paso ${step}`)
    );
}

export function createDeleteEdit(
    sourceCode,
    lines,
    lineIndex,
    entity
) {
    const line = lines[lineIndex];
    const lineText = sourceCode.slice(
        line.startOffset,
        line.contentEndOffset
    );

    if (
        entity.figure ===
            DIAGRAM_STRUCTURAL_FIGURES
                .FUNCTION_DECLARATION
    ) {
        return createFunctionDeclarationDeleteEdit(
            sourceCode,
            lines,
            entity
        );
    }

    if (isOnlyRootFunctionStatement(entity)) {
        const indentation =
            lineText.match(/^[\t ]*/u)?.[0] ??
            "";

        return {
            startOffset: line.startOffset,
            endOffset:
                lastCommentLine(lines, lineIndex)
                    .contentEndOffset,
            newText:
                `${indentation}` +
                EMPTY_FUNCTION_BODY_COMMENT
        };
    }

    if (isSoleElseBranchStatement(entity)) {
        return createSoleElseBranchDeleteEdit(
            sourceCode,
            lines,
            entity
        );
    }

    const isControl = [
        DIAGRAM_EDITABLE_FIGURES.IF,
        DIAGRAM_EDITABLE_FIGURES.WHILE,
        DIAGRAM_EDITABLE_FIGURES.FOR_TO,
        DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO
    ].includes(entity.figure);

    // El comentario que abre la línea se borra completo con ella.
    if (!isControl) {
        return {
            startOffset: line.startOffset,
            endOffset:
                lastCommentLine(lines, lineIndex)
                    .endOffset,
            newText: ""
        };
    }

    const header = sourceCode.slice(
        line.startOffset,
        line.contentEndOffset
    );
    const baseIndent = indentationWidth(
        header
    );
    const deletingElseIf =
        /^\s*sino\s+si\b/iu.test(header);
    let endOffset = line.endOffset;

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

        // El interior de un comentario se borra con la línea que lo abre.
        if (candidate.continuesComment) {
            endOffset = candidate.endOffset;
            continue;
        }

        const belongs = line => {
            const indent = indentationWidth(line);
            const isIfContinuation =
                entity.figure ===
                    DIAGRAM_EDITABLE_FIGURES.IF &&
                !deletingElseIf &&
                indent === baseIndent &&
                /^\s*sino(?:\s+si\b)?/iu.test(line);

            return indent > baseIndent || isIfContinuation;
        };

        if (
            belongs(text) ||
            commentBelongsToBlock(sourceCode, lines, index, belongs)
        ) {
            endOffset = candidate.endOffset;
            continue;
        }

        break;
    }

    return {
        startOffset: line.startOffset,
        endOffset,
        newText: ""
    };
}

function createFunctionDeclarationDeleteEdit(
    sourceCode,
    lines,
    entity
) {
    const startLineIndex =
        entity.statement?.location
            ?.startLine - 1;
    const startLine = lines[startLineIndex];

    if (!startLine) {
        throw DiagramEditingError
            .entityNotFound(entity.location);
    }

    return {
        startOffset: startLine.startOffset,
        endOffset: statementSubtreeEndOffset(
            sourceCode,
            lines,
            entity.statement
        ),
        newText: ""
    };
}

function createSoleElseBranchDeleteEdit(
    sourceCode,
    lines,
    entity
) {
    const headerLineIndex =
        entity.branchHeaderLocation.startLine - 1;
    const headerLine = lines[headerLineIndex];

    if (!headerLine) {
        throw DiagramEditingError
            .entityNotFound(entity.location);
    }

    const header = sourceCode.slice(
        headerLine.startOffset,
        headerLine.contentEndOffset
    );

    if (!/^\s*sino\s*$/iu.test(header)) {
        throw DiagramEditingError
            .invalidResult(
                [],
                entity.location
            );
    }

    const baseIndent = indentationWidth(header);
    let endOffset = headerLine.endOffset;

    for (
        let index = headerLineIndex + 1;
        index < lines.length;
        index += 1
    ) {
        const candidate = lines[index];
        const text = sourceCode.slice(
            candidate.startOffset,
            candidate.contentEndOffset
        );

        if (
            text.trim() === "" ||
            candidate.continuesComment
        ) {
            endOffset = candidate.endOffset;
            continue;
        }

        const belongs = line =>
            indentationWidth(line) > baseIndent;

        if (
            !belongs(text) &&
            !commentBelongsToBlock(sourceCode, lines, index, belongs)
        ) {
            break;
        }

        endOffset = candidate.endOffset;
    }

    return {
        startOffset: headerLine.startOffset,
        endOffset,
        newText: ""
    };
}
