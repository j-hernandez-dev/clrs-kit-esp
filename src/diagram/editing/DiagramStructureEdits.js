import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { EMPTY_FUNCTION_BODY_COMMENT } from "../../language/EmptyFunctionBody.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";
import { getChildBlocks, walkStatements } from "../model/ProgramPaths.js";
import { DIAGRAM_EDITABLE_FIGURES, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";

const DEFAULT_INDENTATION = "    ";
// Cuerpo de una estructura recién insertada: no puede quedar vacío, y no usa
// ninguna variable que el programa quizá no tenga.
const PLACEHOLDER = "escribir \"Pendiente\"";

/**
 * Inserta una figura. Va justo después de la instrucción anterior de su bloque;
 * si es la primera, antes de la que lo era y de los comentarios de ésta.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {readonly any[]} statements las del programa
 * @param {{ block: import("../model/ProgramPaths.js").ProgramBlock, index: number }} target
 * @param {{ figure: string, values: Record<string, string> }} intent
 */
export function createInsertion(layout, statements, { block, index }, { figure, values }) {
    const unit = findIndentationUnit(layout, statements);
    const write = indentation => writeStatement(figure, values, unit).map(line => indentation + line);
    const { owner } = block;

    if (block.isMissing) {
        const indentation = layout.indentation(layout.startLine(owner));

        return layout.insertAfter(layout.endLine(owner), [`${indentation}sino`, ...write(indentation + unit)]);
    }

    const previous = block.statements[index - 1];
    const next = block.statements[index];

    if (previous != null) {
        return layout.insertAfter(layout.endLine(previous), write(layout.indentation(layout.startLine(previous))));
    }

    if (next != null) {
        return layout.insertBefore(findFirstLine(layout, statements, next), write(layout.indentation(layout.startLine(next))));
    }

    if (owner != null) {
        // Una función sin instrucciones: sustituye al comentario que la marca.
        const marker = layout.markerLine(owner);

        return layout.replace(marker, marker, write(layout.indentation(marker)));
    }

    // Todavía no hay nada fuera de las funciones.
    return statements.length === 0
        ? layout.append(write(""))
        : layout.insertBefore(findFirstLine(layout, statements, statements[0]), [...write(""), ""]);
}

/** Crea una función antes de `Principal` o, si no está, al final del programa. */
export function createFunction(layout, statements, values) {
    const lines = [
        writeHeader(DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION, values),
        `${findIndentationUnit(layout, statements)}retornar 0`
    ];
    const entry = statements.findIndex(({ type, identifier }) =>
        type === NodeTypes.FUNCTION_DECLARATION && identifier?.name === ENTRY_FUNCTION_NAME);
    const previous = entry < 0 ? statements.at(-1) : statements[entry - 1];

    if (previous != null) {
        const line = layout.endLine(previous);

        return layout.insertAfter(line, ["", ...lines, ...(layout.isBlank(line + 1) ? [] : [""])]);
    }

    if (entry < 0) { return layout.append(lines); }

    const line = findFirstLine(layout, statements, statements[entry]);

    return layout.insertBefore(line, [...(layout.isBlank(line - 1) ? [] : [""]), ...lines, ""]);
}

/**
 * Elimina lo que representa una figura: la instrucción, el bloque con sus ramas,
 * una rama o la función.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {import("../model/ProgramPaths.js").ProgramStatement} target
 * @param {import("../model/ProgramPaths.js").ProgramBlock|null} block el que la contiene; null en una declaración
 */
export function createDeletion(layout, { statement, part, siblings }, block) {
    const start = layout.startLine(statement);

    if (statement.type === NodeTypes.FUNCTION_DECLARATION) {
        let end = layout.endLine(statement);

        // Con la función se va la separación que la seguía.
        while (end < layout.lineCount && layout.isBlank(end + 1)) { end += 1; }

        return layout.remove(start, end);
    }

    if (part > 0) {
        const { condition, block: branch } = statement.elseIfBranches[part - 1];

        return layout.remove(condition.location.startLine, layout.branchEndLine(condition.location.startLine, branch.statements));
    }

    if (isOnlyOfElse(block, siblings)) {
        const header = block.owner.elseBlock.location.startLine;

        return layout.remove(header, layout.branchEndLine(header, siblings));
    }

    if (isOnlyReturn(block, siblings)) {
        return markEmptyFunction(layout, start, layout.ownEndLine(statement), layout.markerLine(block.owner));
    }

    return layout.remove(start, getChildBlocks(statement).length > 0 ? layout.endLine(statement) : layout.ownEndLine(statement));
}

/** Un `sino` no puede quedar vacío: se va con su última instrucción. */
export function isOnlyOfElse(block, siblings) {
    return block?.branch === "else" && siblings.length === 1;
}

/** El retorno que es la única instrucción de una función: al quitarlo queda `Fin`. */
export function isOnlyReturn(block, siblings) {
    return block?.owner?.type === NodeTypes.FUNCTION_DECLARATION && siblings.length === 1 &&
        siblings[0].type === NodeTypes.RETURN_STATEMENT;
}

/** Una función sin instrucciones se reconoce por el comentario que sigue a su encabezado. */
function markEmptyFunction(layout, start, end, markerLine) {
    const marker = layout.indentation(start) + EMPTY_FUNCTION_BODY_COMMENT;
    const comments = start === markerLine ? "" : layout.slice(markerLine, start - 1);

    return layout.replace(markerLine, end, comments.trim() === "" ? [marker] : [marker, comments]);
}

/** Dónde empieza una instrucción, contando los comentarios pegados encima. */
export function findFirstLine(layout, statements, statement) {
    const position = statements.indexOf(statement);
    const previousEnd = position > 0 ? layout.endLine(statements[position - 1]) : 0;

    return Math.max(layout.commentLine(layout.startLine(statement)), previousEnd + 1);
}

/** Lo que añade un nivel a la sangría en este programa. */
export function findIndentationUnit(layout, statements) {
    for (const { statement } of walkStatements(statements)) {
        const firsts = [...getChildBlocks(statement).map(([, block]) => block?.statements?.[0]), statement.type === NodeTypes.STRUCTURE_DECLARATION ? statement.fields[0] : null];

        for (const first of firsts) {
            if (first == null) { continue; }

            const outer = layout.indentation(layout.startLine(statement));
            const inner = layout.indentation(layout.startLine(first));

            if (inner.startsWith(outer) && inner.length > outer.length) { return inner.slice(outer.length); }
        }
    }

    return DEFAULT_INDENTATION;
}

/** Las líneas de una instrucción nueva; una estructura lleva ya un cuerpo. */
function writeStatement(figure, values, unit) {
    const header = writeHeader(figure, values);

    switch (figure) {
        case DIAGRAM_EDITABLE_FIGURES.IF:
        case DIAGRAM_EDITABLE_FIGURES.WHILE:
            return [header, unit + PLACEHOLDER];
        case DIAGRAM_EDITABLE_FIGURES.FOR_TO:
        case DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO:
            return [header, `${unit}escribir ${values.variable.trim()}`];
        default:
            return [header];
    }
}

function writeHeader(figure, values) {
    const text = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()]));
    const loop = limit => `para ${text.variable} = ${text.initialValue} ${limit} ${text.finalValue}` +
        (text.step ? ` paso ${text.step}` : "");

    switch (figure) {
        case DIAGRAM_EDITABLE_FIGURES.RETURN: return `retornar ${text.expression}`;
        case DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT: return `${text.target} = ${text.expression}`;
        case DIAGRAM_EDITABLE_FIGURES.READ: return `leer ${text.variables}`;
        case DIAGRAM_EDITABLE_FIGURES.WRITE: return `escribir ${text.expressions}`;
        case DIAGRAM_EDITABLE_FIGURES.IF: return `si ${text.condition}`;
        case DIAGRAM_EDITABLE_FIGURES.WHILE: return `mientras ${text.condition}`;
        case DIAGRAM_EDITABLE_FIGURES.FOR_TO: return loop("hasta");
        case DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO: return loop("bajahasta");
        case DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL: return `${text.identifier}(${text.arguments})`;
        case DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION: return `${text.identifier}(${text.parameters})`;
        default: throw DiagramEditingError.invalidIntent("La figura no admite edición.");
    }
}
