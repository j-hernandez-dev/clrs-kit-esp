import { parseSource } from "../../language/LanguageFrontend.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { DIAGRAM_NODE_EDIT_OPERATIONS, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";
import { freezeDiagramModel } from "../model/DiagramModelPacket.js";
import { findDiagramEntityByIdentity } from "../model/DiagramEditableIdentity.js";
import { validateIntent, validateVersion } from "./DiagramEditIntent.js";
import { collectEditableStructure, resolveEntity, resolveFunctionCreation, resolveInsertionPoint } from "./EditableDiagramStructure.js";
import { createSourceEdit } from "./DiagramTextEdits.js";
import { applyEdit, indexLines } from "./DiagramTextLayout.js";
import { sameFunctionEnvelope, hasCreatedFunctionEnvelope, hasUpdatedFunctionEnvelope, hasDeletedFunctionEnvelope } from "./DiagramFunctionEnvelope.js";

const { CREATE_FUNCTION, INSERT, DELETE, UPDATE } = DIAGRAM_NODE_EDIT_OPERATIONS;

/** Planifica offsets; el adaptador sigue siendo el único que modifica el documento. */
export class DiagramSourceEditService {
    #editableStructures = new WeakMap();

    constructor({ parse = parseSource } = {}) { this.parse = parse; }

    /** Conveniencia para consumidores independientes del editor. */
    plan(request = {}) {
        const intent = requireRequest(request);
        const ast = this.#parse(request.sourceCode, intent.source?.location);
        return this.#plan(request, intent, ast, null);
    }

    /** Sólo el Host proporciona la captura; el Webview nunca proporciona un AST. */
    planFromProjection(capture, { intent: input, expectedDocumentVersion }) {
        const request = {
            sourceCode: capture.sourceCode,
            sourceOrigin: capture.sourceOrigin,
            wholeDocument: capture.wholeDocument,
            documentVersion: capture.documentVersion,
            expectedDocumentVersion,
            intent: input
        };
        const intent = requireRequest(request);
        if (capture.ast == null || capture.model == null) {
            throw DiagramEditingError.invalidResult(capture.syntaxErrors, intent.source?.location ?? null);
        }
        validateModelTarget(capture.model, intent);
        validateIncludedNames(capture, intent);
        return this.#plan(request, intent, capture.ast, capture);
    }

    #plan(request, intent, ast, capture) {
        const { sourceCode, expectedDocumentVersion } = request;
        const sourceOrigin = normalizeOrigin(request.sourceOrigin);
        const { operation } = intent;
        let target;
        if (operation === CREATE_FUNCTION) {
            target = resolveFunctionCreation(ast, sourceOrigin, request, intent);
        } else {
            let structure = capture == null ? null : this.#editableStructures.get(capture);
            if (structure == null) {
                structure = collectEditableStructure(ast, sourceOrigin);
                if (capture != null) { this.#editableStructures.set(capture, structure); }
            }
            target = operation === INSERT ? resolveInsertionPoint(structure, sourceOrigin, intent) : resolveEntity(structure, intent);
        }
        const edit = createSourceEdit(sourceCode, indexLines(sourceCode), target, intent);
        const nextAst = this.#parse(applyEdit(sourceCode, edit), target.location ?? null);

        const declaration = target.figure === DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION;
        const valid = operation === CREATE_FUNCTION ? hasCreatedFunctionEnvelope(ast, nextAst, intent.values.identifier)
            : operation === DELETE && declaration ? hasDeletedFunctionEnvelope(ast, nextAst, target)
            : operation === UPDATE && declaration ? hasUpdatedFunctionEnvelope(ast, nextAst, target, intent.values)
            : sameFunctionEnvelope(ast, nextAst);
        if (!valid) {
            throw DiagramEditingError.invalidResult([{
                code: "CLRS_DIAGRAM_EDIT_SCOPE_CHANGED",
                publicMessage: "La edición cambiaría la declaración o el ámbito de una función."
            }], target.location ?? null);
        }
        return freezeDiagramModel({
            schemaVersion: 1, operation, identityId: intent.identityId, expectedDocumentVersion, sourceOrigin,
            edits: [{ ...edit, expectedText: sourceCode.slice(edit.startOffset, edit.endOffset) }]
        });
    }

    #parse(sourceCode, location) {
        try { return this.parse(sourceCode).ast; }
        catch (error) { throw DiagramEditingError.invalidResult([error], location); }
    }
}

function requireRequest(request) {
    const intent = validateIntent(request.intent);
    if (typeof request.sourceCode !== "string") { throw DiagramEditingError.invalidIntent("La fuente debe ser una cadena."); }
    validateVersion(request);
    return intent;
}

/** Una función nueva o renombrada tampoco puede llamarse como una incluida. */
function validateIncludedNames(capture, intent) {
    if (intent.operation === DELETE || intent.figure !== DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION) { return; }
    const name = String(intent.values?.identifier ?? "").trim();
    const included = (capture.includes?.functions ?? []).find(item => item.file != null && item.name === name);
    if (included != null) { throw DiagramEditingError.duplicateFunction(name, included.file); }
}

function validateModelTarget(model, intent) {
    if (intent.operation === CREATE_FUNCTION) { return; }
    const entity = findDiagramEntityByIdentity(model, intent.identityId);
    const identity = entity?.identity;
    if (intent.operation === INSERT) {
        const materializing = intent.materialization === "implicit-return";
        const materialization = identity?.materialization;
        const actual = materializing ? materialization?.insertion : identity?.insertion;
        const relation = materializing ? materialization?.relation : identity?.relation;
        const id = materializing ? intent.nodeId : intent.edgeId;
        if (!actual || identity.modelId !== id || relation !== intent.relation ||
            (materializing && (materialization.kind !== "implicit-return" || identity.figure !== intent.figure)) ||
            ["scopeId", "containerId", "branch", "index", "position"].some(field => actual[field] !== intent.insertion[field])) {
            throw DiagramEditingError.insertionNotFound();
        }
    } else if (identity?.modelId !== intent.nodeId || identity.figure !== intent.figure) {
        throw DiagramEditingError.entityNotFound(intent.source?.location ?? null);
    }
}

function normalizeOrigin(origin) {
    const normalize = value => Number.isInteger(value) && value > 0 ? value : 1;
    return { startLine: normalize(origin?.startLine), startColumn: normalize(origin?.startColumn) };
}
