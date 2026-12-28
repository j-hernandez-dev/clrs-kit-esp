import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { parseSource } from "../../language/LanguageFrontend.js";
import { freezeDeep } from "../model/DiagramImmutability.js";
import { DiagramModelProjector } from "../model/DiagramModelProjector.js";
import { getProgramStatements } from "../model/ProgramPaths.js";
import { validateIntent, validateValues, validateVersion } from "./DiagramEditIntent.js";
import { DIAGRAM_NODE_EDIT_OPERATIONS, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";
import { requireDeletion, requireNewName, requireWholeDocument, resolveInsertion, resolveStatement } from "./DiagramEditTargets.js";
import { createFieldsEdit } from "./DiagramFieldEdits.js";
import { addsFunction, keepsFunctions, keepsStructures, updatesFunction } from "./DiagramFunctionEnvelope.js";
import { createDeletion, createFunction, createInsertion } from "./DiagramStructureEdits.js";
import { applyEdits, SourceLayout } from "./SourceLayout.js";
import { planStructure, visibleStructures } from "./StructurePlan.js";

const { CREATE_FUNCTION, CREATE_STRUCTURE, INSERT, DELETE } = DIAGRAM_NODE_EDIT_OPERATIONS;

/** Planifica offsets; el adaptador sigue siendo el único que modifica el documento. */
export class DiagramSourceEditService {

    constructor({ parse = parseSource } = {}) {
        this.parse = parse;
    }

    /** Conveniencia para quien no tiene una captura del Host: dibuja el programa para encontrar sus figuras. */
    plan(request = {}) {
        const intent = requireRequest(request, request.intent);
        const { sourceCode, sourceOrigin = null, wholeDocument = false } = request;
        const ast = this.#parse(sourceCode, wholeDocument, intent.source?.location);
        const model = new DiagramModelProjector().build(ast, { sourceCode, sourceOrigin, empty: sourceCode.trim() === "" });

        return this.#plan({ ...request, ast, model }, intent);
    }

    /** Sólo el Host proporciona la captura; el Webview nunca proporciona un AST. */
    planFromProjection(capture, { intent: input, expectedDocumentVersion }) {
        const intent = requireRequest({ ...capture, expectedDocumentVersion }, input);

        if (capture.ast == null || capture.model == null) {
            throw DiagramEditingError.invalidResult(capture.syntaxErrors, intent.source?.location ?? null);
        }

        return this.#plan(capture, intent);
    }

    #plan(request, intent) {
        const { sourceCode, wholeDocument } = request;
        const sourceOrigin = normalizeOrigin(request.sourceOrigin);
        const layout = new SourceLayout(sourceCode);
        const { edit = null, edits = edit === null ? [] : [edit], isExpected, location = null } =
            createEdit(layout, { ...request, isAligned: request.isAligned ?? sourceOrigin.startColumn === 1 }, intent);

        if (edits.length > 0) {
            const edited = applyEdits(sourceCode, edits);
            const after = this.#parse(edited, wholeDocument, location);

            if (!isExpected(after)) { throw DiagramEditingError.scopeChanged(location); }
            this.#requireValidDocument(request, edited, after, location);
        }

        return freezeDeep({
            schemaVersion: 1,
            operation: intent.operation,
            identityId: intent.identityId,
            expectedDocumentVersion: request.documentVersion,
            sourceOrigin,
            // Vacía si se aceptó sin cambiar nada. Si son varias, de la última a la primera: se
            // pueden aplicar una tras otra, y VS Code las deshace a la vez.
            edits: edits.map(item => ({ ...item, expectedText: sourceCode.slice(item.startOffset, item.endOffset) }))
        });
    }

    /**
     * Un fragmento válido puede romper su archivo: por ejemplo, al borrar la
     * única instrucción de un ciclo. Si el archivo ya tenía errores no se exige.
     */
    #requireValidDocument({ sourceCode, surroundings }, edited, after, location) {
        const parse = fragment => this.#parse(surroundings.before + fragment + surroundings.after, true, location);

        if (surroundings == null) { return; }
        try { parse(sourceCode); } catch { return; }
        try { parse(edited); } catch (error) {
            throw after.statements.length === 0 ? DiagramEditingError.emptyRequiredBlock(location) : error;
        }
    }

    #parse(sourceCode, wholeDocument, location) {
        try {
            return this.parse(sourceCode, { isFragment: wholeDocument !== true }).ast;
        } catch (error) {
            throw DiagramEditingError.invalidResult([error], location ?? null);
        }
    }
}

/** Lo que cambia una intención y cómo deben quedar las funciones y las estructuras del programa. */
function createEdit(layout, capture, intent) {
    const { ast } = capture;
    const { figure, values } = intent;
    const included = capture.includes?.functions ?? [];
    const statements = getProgramStatements(ast);
    // Sólo una estructura cambia las estructuras.
    const expecting = (isExpected = after => keepsFunctions(ast, after)) => after => isExpected(after) && keepsStructures(ast, after);

    if (intent.operation === CREATE_FUNCTION) {
        requireWholeDocument(capture);
        validateValues(figure, values);
        requireNewName(values.identifier.trim(), ast.statements, { included, structures: visibleStructures(capture) });

        return { edit: createFunction(layout, statements, values), isExpected: expecting(after => addsFunction(ast, after, values)) };
    }

    if (intent.operation === CREATE_STRUCTURE) {
        validateValues(figure, values);

        return planStructure(layout, capture, { values });
    }

    if (intent.operation === INSERT) {
        const target = resolveInsertion(capture, intent);

        validateValues(figure, values);

        return { edit: createInsertion(layout, statements, target, intent), isExpected: expecting() };
    }

    const target = resolveStatement(capture, intent);
    const { statement, part, siblings, identity } = target;
    const { location } = identity.source;

    if (intent.operation === DELETE) {
        requireDeletion(capture, target, intent);

        if (figure === DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION) { return planStructure(layout, capture, { declaration: statement, values: null }); }

        const removed = part > 0 ? statement.elseIfBranches[part - 1].block.statements : [statement];

        return { edit: createDeletion(layout, target, target.block), isExpected: expecting(after => keepsFunctions(ast, after, removed)), location };
    }

    validateValues(figure, values, { previous: identity.editor, location });

    if (figure === DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION) { return planStructure(layout, capture, { declaration: statement, values }); }

    const edit = createFieldsEdit(layout, figure, target, identity.editor, values);

    if (target.block != null) { return { edit, isExpected: expecting(), location }; }

    const name = values.identifier.trim();

    if (name !== statement.identifier.name) {
        requireNewName(name, siblings, { included: siblings === ast.statements ? included : [], structures: visibleStructures(capture) });
    }

    return { edit, isExpected: expecting(after => updatesFunction(ast, after, statement, values)), location };
}

function requireRequest(request, input) {
    const intent = validateIntent(input);

    if (typeof request.sourceCode !== "string") { throw DiagramEditingError.invalidIntent("La fuente debe ser una cadena."); }
    validateVersion(request);

    return intent;
}

function normalizeOrigin(origin) {
    const normalize = value => Number.isInteger(value) && value > 0 ? value : 1;

    return { startLine: normalize(origin?.startLine), startColumn: normalize(origin?.startColumn) };
}
