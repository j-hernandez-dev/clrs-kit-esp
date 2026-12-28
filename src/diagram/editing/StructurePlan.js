import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { LanguageAnalysis } from "../../language/analysis/LanguageAnalysis.js";
import { mergeEdits, MethodLinking } from "../../language/refactoring/MethodLinking.js";
import { describeMethodLinks, readMethodNames } from "../model/MethodLinkPreview.js";
import { getProgramStatements } from "../model/ProgramPaths.js";
import { requireNewStructureName, requireWholeDocument } from "./DiagramEditTargets.js";
import { DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";
import { changesHeaders, keepsStructures } from "./DiagramFunctionEnvelope.js";
import { findFirstLine, findIndentationUnit } from "./DiagramStructureEdits.js";
import { createStructure, readFieldLines, removeStructure, updateStructure } from "./StructureDeclarationEdits.js";

/**
 * Crear, cambiar o eliminar una estructura, con todo lo que cambia a la vez en el archivo: su
 * declaración, la firma de las funciones que se enlazan o se sueltan, y sus llamadas.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {any} capture
 * @param {{ declaration?: any, values: Record<string, string>|null }} change
 * `declaration`: la que se edita; sin ella se crea otra. `values`: null si se elimina.
 */
export function planStructure(layout, capture, { declaration = null, values }) {
    requireWholeDocument(capture, DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION);

    const { ast, sourceCode, snapshot } = capture;
    const location = declaration?.location ?? null;
    const written = values === null ? null : {
        name: values.identifier.trim(), fields: readFieldLines(values.fields, location)
    };
    const structure = declaration?.identifier.name ?? null;

    if (written !== null && written.name !== structure) { requireFreeName(capture, written.name); }

    const linking = new MethodLinking({
        ast, sourceCode, semanticModel: snapshot?.semanticModel ?? new LanguageAnalysis().collectAST(ast).model
    });
    const chosen = readMethodNames(values?.methods ?? "").filter(name => name !== "");
    const links = describeMethodLinks({
        functions: linking.describe(), structure, name: written?.name ?? structure, methods: chosen,
        fields: written?.fields.map(({ name }) => name) ?? []
    });
    const problem = [...links.rows, ...links.released].find(row => row.problem !== null);

    if (problem !== undefined) { throw DiagramEditingError.invalidMethodLink(problem.problem, location); }

    const { edits, headers } = linking.plan({ structure, name: written?.name ?? structure, methods: new Set(chosen) });

    return {
        edits: mergeEdits([...edits, ...declarationEdits(layout, ast, declaration, written)]),
        isExpected: after => changesHeaders(ast, after, headers) && keepsStructures(ast, after, { declaration, written }),
        location
    };
}

function declarationEdits(layout, ast, declaration, written) {
    if (written === null) { return [removeStructure(layout, declaration)]; }
    if (declaration !== null) { return updateStructure(layout, declaration, written); }

    const statements = getProgramStatements(ast);

    return [createStructure(layout, ast, written, {
        unit: findIndentationUnit(layout, statements), firstLine: statement => findFirstLine(layout, statements, statement)
    })];
}

/** Cada nombre es de una sola cosa, también entre los archivos que ve el documento. */
export function requireFreeName(capture, name) {
    const { ast, includes } = capture;

    requireNewStructureName(name, ast.statements, { included: includes?.functions ?? [], structures: visibleStructures(capture) });
}

/** Las estructuras del documento y las de los archivos que incluye. */
export const visibleStructures = ({ ast, snapshot }) => snapshot?.linked?.ast.structures ?? ast.structures;
