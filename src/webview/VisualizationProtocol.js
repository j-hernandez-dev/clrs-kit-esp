// @ts-check
import { DIAGRAM_DELETE_IMPACTS, DIAGRAM_EDIT_FIELD_SCHEMA } from "../diagram/editing/DiagramEditSchema.js";
import { isDiagramModelPacket } from "../diagram/model/DiagramModelPacket.js";
import { fitsWebviewData, isWebviewRecord, isWebviewText } from "./WebviewData.js";

export const WebviewMode = Object.freeze({ DIAGRAM: "diagram", REPORT: "complexity-report", REQUIREMENTS: "requirements" });
export const WebviewDirection = Object.freeze({ REQUEST: "webview_to_host", RESPONSE: "host_to_webview" });
const VISUALIZATION_PROTOCOL_VERSION = 1;
export const MAX_DIAGRAM_SOURCE_UNITS = 512 * 1024;
export const MAX_DIAGRAM_SVG_UNITS = 8 * 1024 * 1024;
// En base64.
export const MAX_REPORT_PDF_UNITS = 16 * 1024 * 1024;

/** @typedef {"diagram"|"complexity-report"|"requirements"} VisualizationView */
/** @typedef {"webview_to_host"|"host_to_webview"} VisualizationDirection */
/** @typedef {Record<string, unknown> & {type: string}} VisualizationMessage */
/** @typedef {(payload: Record<string, unknown>) => boolean} PayloadCheck */

export class WebviewProtocolError extends Error {
    /** @param {"WEBVIEW_ENVELOPE"|"WEBVIEW_PAYLOAD"|"WEBVIEW_SIZE"} code */
    constructor(code) {
        super("El mensaje de la vista no es válido o supera sus límites.");
        this.name = "WebviewProtocolError";
        this.code = code;
    }
}

/** @param {VisualizationView} protocol @param {VisualizationDirection} direction @param {VisualizationMessage} message */
export function createVisualizationMessage(protocol, direction, { type, ...payload }) {
    const envelope = { protocol, protocolVersion: VISUALIZATION_PROTOCOL_VERSION, direction, type, payload };
    decodeVisualizationMessage(protocol, direction, envelope);
    return envelope;
}

/** @param {VisualizationView} protocol @param {VisualizationDirection} direction @param {unknown} envelope @returns {VisualizationMessage} */
export function decodeVisualizationMessage(protocol, direction, envelope) {
    if (!Object.hasOwn(schemas, protocol) ||
        (direction !== WebviewDirection.REQUEST && direction !== WebviewDirection.RESPONSE) ||
        !isWebviewRecord(envelope) || !keys(envelope, ["protocol", "protocolVersion", "direction", "type", "payload"]) ||
        envelope.protocol !== protocol || envelope.protocolVersion !== VISUALIZATION_PROTOCOL_VERSION ||
        envelope.direction !== direction || typeof envelope.type !== "string" || !isWebviewRecord(envelope.payload)) {
        throw new WebviewProtocolError("WEBVIEW_ENVELOPE");
    }
    const { type, payload } = envelope;
    const schema = schemas[protocol][direction].get(type);
    if (schema === undefined) { throw new WebviewProtocolError("WEBVIEW_PAYLOAD"); }
    const request = direction === WebviewDirection.REQUEST;
    const file = !request ? 0
        : protocol === WebviewMode.DIAGRAM && type === "svg" ? MAX_DIAGRAM_SVG_UNITS
            : protocol !== WebviewMode.DIAGRAM && type === "pdf" ? MAX_REPORT_PDF_UNITS : 0;
    if (!fitsWebviewData(payload, request
        ? { units: file > 0 ? file + 1024 : 96 * 1024, items: 512, depth: 12 }
        : { units: 16 * 1024 * 1024, items: 1_000_000, depth: 64 })) {
        throw new WebviewProtocolError("WEBVIEW_SIZE");
    }
    if (!schema(payload)) { throw new WebviewProtocolError("WEBVIEW_PAYLOAD"); }
    return { ...payload, type };
}

/** @param {Record<string, unknown>} value @param {readonly string[]} required @param {readonly string[]} [optional] */
function keys(value, required, optional = []) {
    for (const key in value) {
        const field = Object.getOwnPropertyDescriptor(value, key);
        if (!field || !("value" in field) || !(required.includes(key) || optional.includes(key))) { return false; }
    }
    return required.every(key => Object.getOwnPropertyDescriptor(value, key)?.enumerable === true);
}

/** @param {unknown} value @returns {value is number} */
function index(value) { return typeof value === "number" && Number.isSafeInteger(value) && value >= 0; }
/** @param {unknown} value @returns {value is number} */
function position(value) { return index(value) && value > 0 && value <= 2_147_483_647; }
/** @param {unknown} value */
function documentVersion(value) { return value === null || index(value); }
/** @param {unknown} value */
function requestId(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value); }
/** @param {unknown} value */
function location(value) {
    // `sourceId`: archivo incluido de un programa enlazado, en el informe.
    if (!isWebviewRecord(value) || !keys(value, ["startLine", "startColumn"], ["endLine", "endColumn", "sourceId"])) { return false; }
    if (value.sourceId !== undefined && !isWebviewText(value.sourceId, 4096)) { return false; }
    const { startLine, startColumn, endLine = startLine, endColumn = startColumn } = value;
    return position(startLine) && position(startColumn) && position(endLine) && position(endColumn) &&
        (endLine > startLine || (endLine === startLine && endColumn >= startColumn));
}
/** @param {unknown} value */
function nullableLocation(value) { return value === null || location(value); }
/** @param {unknown} value */
function origin(value) {
    return value === null || (isWebviewRecord(value) && keys(value, ["startLine", "startColumn"]) &&
        position(value.startLine) && position(value.startColumn));
}
/** @param {unknown} value @param {number} maximum */
function identifier(value, maximum) { return isWebviewText(value, maximum) && value.length > 0; }
/** @param {unknown} value @param {number} maximum */
function nullableIdentifier(value, maximum) { return value === null || identifier(value, maximum); }

/** @param {unknown} intent */
function editIntent(intent) {
    if (!isWebviewRecord(intent) || intent.schemaVersion !== 1 || !identifier(intent.identityId, 2048) ||
        typeof intent.figure !== "string" || !Object.hasOwn(DIAGRAM_EDIT_FIELD_SCHEMA, intent.figure)) { return false; }
    const fields = DIAGRAM_EDIT_FIELD_SCHEMA[intent.figure] ?? [];
    const common = ["schemaVersion", "operation", "identityId", "figure", "values"];
    const node = ["nodeId", "source", "context"];
    if (intent.operation !== "delete-node" && (!isWebviewRecord(intent.values) ||
        !keys(intent.values, fields.map(field => field.name)) ||
        !Object.values(intent.values).every(text => isWebviewText(text, 16 * 1024)))) { return false; }
    switch (intent.operation) {
        case "create-function": return keys(intent, common) && intent.figure === "function-declaration";
        case "create-structure": return keys(intent, common) && intent.figure === "structure-declaration";
        case "update-node":
        case "delete-node": {
            const deleting = intent.operation === "delete-node";
            if (!keys(intent, [...common, ...node, ...(deleting ? ["confirmation"] : [])]) ||
                typeof intent.nodeId !== "string" || !/^N\d+$/u.test(intent.nodeId) ||
                !isWebviewRecord(intent.source) || !location(intent.source.location) ||
                !isWebviewRecord(intent.context)) { return false; }
            const confirmation = intent.confirmation;
            return !deleting || (intent.values === null && isWebviewRecord(confirmation) &&
                keys(confirmation, ["acknowledged", "impact"]) && confirmation.acknowledged === true &&
                Object.values(DIAGRAM_DELETE_IMPACTS).some(impact => impact === confirmation.impact));
        }
        case "insert-node":
            return keys(intent, [...common, "relation", "insertion"], ["edgeId", "nodeId", "materialization"]) &&
                identifier(intent.relation, 32) && isWebviewRecord(intent.insertion) && index(intent.insertion.index) &&
                identifier(intent.insertion.containerId, 2048) && identifier(intent.insertion.scopeId, 256) &&
                identifier(intent.insertion.branch, 32) && identifier(intent.insertion.position, 32) &&
                (intent.materialization === "implicit-return" ? typeof intent.nodeId === "string" &&
                    /^N\d+$/u.test(intent.nodeId) && !Object.hasOwn(intent, "edgeId") :
                    typeof intent.edgeId === "string" && /^E\d+$/u.test(intent.edgeId) &&
                    !Object.hasOwn(intent, "nodeId") && !Object.hasOwn(intent, "materialization"));
        default: return false;
    }
}

/** @type {PayloadCheck} */
const ready = p => keys(p, []);
/** @type {PayloadCheck} */
const revision = p => keys(p, ["documentVersion"]) && documentVersion(p.documentVersion);
/** @type {PayloadCheck} */
const exportTicket = p => keys(p, ["documentVersion", "requestId"]) && documentVersion(p.documentVersion) && requestId(p.requestId);
/** Sin motivo no había un dibujo de esa revisión. @type {PayloadCheck} */
const exportFailure = p => keys(p, ["documentVersion", "requestId"], ["reason"]) && documentVersion(p.documentVersion) &&
    requestId(p.requestId) && (p.reason === undefined || p.reason === "too-large");
/** @param {unknown} value */
function coverage(value) {
    return value === null || (isWebviewRecord(value) && Array.isArray(value.points) &&
        value.points.every(point => isWebviewRecord(point) && identifier(point.pointId, 4096) &&
            nullableLocation(point.location) && index(point.hitCount)));
}
/** @param {unknown} value */
function step(value) {
    return isWebviewRecord(value) && index(value.index) && nullableLocation(value.location) &&
        (value.sourceName === undefined || identifier(value.sourceName, 4096)) &&
        (!Object.hasOwn(value, "flow") || (isWebviewRecord(value.flow) && identifier(value.flow.kind, 64)));
}
/** @param {unknown} value */
function trace(value) {
    return isWebviewRecord(value) && identifier(value.traceId, 256) && Array.isArray(value.steps) && value.steps.every(step);
}
/** @param {unknown} value */
function event(value) {
    if (!isWebviewRecord(value) || typeof value.type !== "string") { return false; }
    switch (value.type) {
        case "start": return trace(value.trace);
        case "steps": return identifier(value.traceId, 256) && Array.isArray(value.steps) && value.steps.every(step);
        case "step": return identifier(value.traceId, 256) && step(value.step);
        case "end": case "truncated": case "cancelling": case "continued": case "stopped": case "output":
            return identifier(value.traceId, 256);
        default: return false;
    }
}

/** Una prueba de la lista, con su último resultado. @param {unknown} value */
function diagramTest(value) {
    return isWebviewRecord(value) && keys(value, ["id", "name", "label", "status", "message", "hasSteps"]) &&
        identifier(value.id, 4096) && identifier(value.name, 4096) && isWebviewText(value.label, 4096) &&
        typeof value.status === "string" && ["idle", "passed", "failed", "errored", "timed-out", "skipped"].includes(value.status) &&
        (value.message === null || isWebviewText(value.message, 256 * 1024)) && typeof value.hasSteps === "boolean";
}

/** @type {PayloadCheck} */
const includeReference = p => keys(p, ["documentVersion", "index", "path"]) && documentVersion(p.documentVersion) &&
    index(p.index) && isWebviewText(p.path, 4096);
/** @param {unknown} value */
function include(value) {
    return isWebviewRecord(value) && keys(value, ["index", "path", "name", "library", "status", "message"]) &&
        index(value.index) && typeof value.library === "boolean" && isWebviewText(value.path, 4096) && isWebviewText(value.name, 4096) &&
        typeof value.status === "string" && ["ok", "missing", "error", "unchecked"].includes(value.status) &&
        (value.message === null || isWebviewText(value.message, 16 * 1024));
}
/** Paso de la ruta de migas. @param {unknown} value */
function trailStep(value) {
    return isWebviewRecord(value) && keys(value, ["step", "name", "path"]) && index(value.step) &&
        isWebviewText(value.name, 4096) && isWebviewText(value.path, 4096);
}
/** @param {unknown} value */
function callableFunction(value) {
    return isWebviewRecord(value) && keys(value, ["name", "parameters", "file"]) && identifier(value.name, 1024) &&
        Array.isArray(value.parameters) && value.parameters.every(name => identifier(name, 1024)) &&
        nullableIdentifier(value.file, 4096);
}

/** Una función que puede ser un método; ver `MethodLinking`. @param {unknown} value */
function linkableFunction(value) {
    /** @param {unknown} lines */
    const lineList = lines => Array.isArray(lines) && lines.every(position);

    return isWebviewRecord(value) &&
        keys(value, ["name", "structure", "method", "parameters", "callLines", "keptLines", "receiver", "obstacles"]) &&
        identifier(value.name, 1024) && nullableIdentifier(value.structure, 1024) && nullableIdentifier(value.method, 1024) &&
        Array.isArray(value.parameters) && value.parameters.every(name => identifier(name, 1024)) &&
        lineList(value.callLines) && lineList(value.keptLines) && nullableIdentifier(value.receiver, 1024) &&
        Array.isArray(value.obstacles) && value.obstacles.every(obstacle => isWebviewRecord(obstacle) && keys(obstacle, ["kind", "line"]) &&
            typeof obstacle.kind === "string" && ["value", "receiver", "assigned", "taken"].includes(obstacle.kind) &&
            (obstacle.line === null || position(obstacle.line)));
}

/** @type {Map<string, PayloadCheck>} */
const diagramRequests = new Map([
    ["webview-ready", ready],
    // Confirma el documento enlazado: antes, el host ignora la vista.
    ["document-ready", p => keys(p, ["bindingId"]) && index(p.bindingId)],
    ["trail-open", p => keys(p, ["bindingId", "step"]) && index(p.bindingId) && index(p.step)],
    ["include-add", revision], ["include-remove", includeReference], ["include-open", includeReference],
    ["navigate", p => keys(p, ["location", "nodeId", "documentVersion"]) && location(p.location) &&
        nullableIdentifier(p.nodeId, 256) && documentVersion(p.documentVersion)],
    ["diagram-edit", p => keys(p, ["requestId", "expectedDocumentVersion", "intent"]) && requestId(p.requestId) &&
        index(p.expectedDocumentVersion) && editIntent(p.intent)],
    ["save-document", revision], ["execute-document", revision], ["stop-document", revision],
    ["select-test", p => keys(p, ["documentVersion", "testId"]) && documentVersion(p.documentVersion) && identifier(p.testId, 4096)],
    ["request-export-svg", revision], ["svg-error", exportFailure],
    ["svg", p => keys(p, ["requestId", "documentVersion", "svg"]) && documentVersion(p.documentVersion) &&
        requestId(p.requestId) && identifier(p.svg, MAX_DIAGRAM_SVG_UNITS)]
]);
/** @type {Map<string, PayloadCheck>} */
const diagramResponses = new Map([
    ["diagram-document", p => keys(p, ["bindingId", "fileName", "trail"]) && index(p.bindingId) &&
        isWebviewText(p.fileName, 4096) && Array.isArray(p.trail) && p.trail.every(trailStep)],
    ["diagram-includes", p => keys(p, ["documentVersion", "editable", "includes", "functions", "libraries", "linkable"]) &&
        documentVersion(p.documentVersion) && typeof p.editable === "boolean" &&
        Array.isArray(p.includes) && p.includes.every(include) &&
        Array.isArray(p.functions) && p.functions.every(callableFunction) &&
        Array.isArray(p.libraries) && p.libraries.every(library => identifier(library, 1024)) &&
        Array.isArray(p.linkable) && p.linkable.every(linkableFunction)],
    ["diagram-model", p => keys(p, ["projection", "sourceOrigin", "documentVersion", "wholeDocument", "selection"]) &&
        isDiagramProjection(p.projection) && origin(p.sourceOrigin) && documentVersion(p.documentVersion) &&
        typeof p.wholeDocument === "boolean" && nullableLocation(p.selection)],
    ["selection", p => keys(p, ["location", "documentVersion"]) && nullableLocation(p.location) && documentVersion(p.documentVersion)],
    ["test-coverage", p => keys(p, ["coverage", "documentVersion"]) && coverage(p.coverage) && documentVersion(p.documentVersion)],
    ["execution-trace", p => keys(p, ["trace", "documentVersion"]) && (p.trace === null || trace(p.trace)) && documentVersion(p.documentVersion)],
    ["execution-event", p => keys(p, ["event", "documentVersion"]) && event(p.event) && documentVersion(p.documentVersion)],
    // Sin `trace`, la vista ya tiene los pasos de la prueba elegida.
    ["diagram-tests", p => keys(p, ["documentVersion", "isRunning", "selected", "tests"], ["trace"]) &&
        documentVersion(p.documentVersion) && typeof p.isRunning === "boolean" && nullableIdentifier(p.selected, 4096) &&
        Array.isArray(p.tests) && p.tests.every(diagramTest) &&
        (p.trace === undefined || p.trace === null || trace(p.trace))],
    ["diagram-edit-result", p => requestId(p.requestId) && (p.ok === true
        ? keys(p, ["requestId", "ok", "operation"]) && typeof p.operation === "string" &&
            ["update-node", "delete-node", "insert-node", "create-function", "create-structure"].includes(p.operation)
        : p.ok === false && keys(p, ["requestId", "ok", "code", "error"]) && nullableIdentifier(p.code, 128) && isWebviewText(p.error, 4096))],
    ["export-svg", exportTicket],
    ["source-unavailable", p => keys(p, ["documentVersion", "error"]) && documentVersion(p.documentVersion) && isWebviewText(p.error, 4096)]
]);
/** @param {unknown} value */
function isDiagramProjection(value) {
    return isWebviewRecord(value) && keys(value, ["status", "model", "errors", "semanticDiagnostics"], ["drift"]) &&
        (value.drift === undefined || (value.status === "error" && revisionDrift(value.drift))) &&
        (value.status === "error" ? value.model === null :
            (value.status === "ready" || value.status === "idle") && isDiagramModelPacket(value.model)) &&
        Array.isArray(value.errors) && value.errors.every(diagramDiagnostic) &&
        Array.isArray(value.semanticDiagnostics) && value.semanticDiagnostics.every(diagramDiagnostic);
}
/** Líneas que cambiaron desde la revisión que la vista sigue mostrando. @param {unknown} value */
function revisionDrift(value) {
    return isWebviewRecord(value) && keys(value, ["startLine", "removedLines", "addedLines"]) &&
        position(value.startLine) && index(value.removedLines) && index(value.addedLines);
}
/** @param {unknown} value */
function diagramDiagnostic(value) {
    return isWebviewRecord(value) && keys(value, ["code", "message", "phase", "severity", "location"]) &&
        identifier(value.code, 128) && isWebviewText(value.message, 8192) && identifier(value.phase, 48) &&
        typeof value.severity === "string" && ["error", "warning", "information", "hint"].includes(value.severity) &&
        (value.location === null || location(value.location));
}
/** @type {PayloadCheck} */
const functionReference = p => keys(p, ["functionId", "documentVersion"]) && identifier(p.functionId, 1024) &&
    documentVersion(p.documentVersion);
/** Código de una función, resaltado por tramos. @param {unknown} value */
function sourceExcerpt(value) {
    return value === null || (isWebviewRecord(value) && keys(value, ["startLine", "lines"]) && position(value.startLine) &&
        Array.isArray(value.lines) && value.lines.every(line => Array.isArray(line) && line.every(span =>
            isWebviewRecord(span) && keys(span, ["text", "kind"]) && typeof span.text === "string" && identifier(span.kind, 32))));
}
/** Nombre y versión de la extensión, para un PDF. @param {unknown} value */
function product(value) {
    return isWebviewRecord(value) && keys(value, ["name", "version"]) && identifier(value.name, 256) &&
        identifier(value.version, 64);
}
/** @type {Map<string, PayloadCheck>} */
const reportRequests = new Map([
    ["ready", ready],
    ["navigate", p => keys(p, ["location", "documentVersion"]) && location(p.location) && documentVersion(p.documentVersion)],
    ["select-function", functionReference], ["request-export-pdf", functionReference], ["pdf-error", exportTicket],
    ["pdf", p => keys(p, ["requestId", "documentVersion", "pdf"]) && documentVersion(p.documentVersion) &&
        requestId(p.requestId) && identifier(p.pdf, MAX_REPORT_PDF_UNITS)]
]);
/** @type {Map<string, PayloadCheck>} */
const reportResponses = new Map([
    ["export-pdf", p => keys(p, ["requestId", "documentVersion", "functionId", "source", "product"]) && requestId(p.requestId) &&
        documentVersion(p.documentVersion) && identifier(p.functionId, 1024) && sourceExcerpt(p.source) &&
        product(p.product)],
    ["complexity-report", p => keys(p, ["report", "selectedFunctionId", "documentVersion"]) && documentVersion(p.documentVersion) &&
        nullableIdentifier(p.selectedFunctionId, 1024) && isWebviewRecord(p.report) && p.report.kind === "complexity-report" &&
        isWebviewRecord(p.report.document) && p.report.document.version === p.documentVersion && Array.isArray(p.report.functions) &&
        p.report.functions.every(item => isWebviewRecord(item) && identifier(item.id, 1024))],
    ["report-error", p => keys(p, ["error", "documentVersion"]) && documentVersion(p.documentVersion) && isWebviewRecord(p.error) &&
        keys(p.error, ["code", "message", "location"]) && identifier(p.error.code, 128) && isWebviewText(p.error.message, 4096) &&
        nullableLocation(p.error.location)]
]);

/** Texto del usuario o nombre de un archivo. @param {unknown} value */
function text(value) { return isWebviewText(value, 256 * 1024); }
/** @param {unknown} value */
function nullableText(value) { return value === null || text(value); }
/** @param {unknown} value @param {(item: unknown) => boolean} check */
function list(value, check) { return Array.isArray(value) && value.every(check); }
/** Párrafo o lista de un valor. @param {unknown} value */
function valueBlock(value) {
    return isWebviewRecord(value) && (value.kind === "paragraph"
        ? keys(value, ["kind", "text"]) && text(value.text)
        : value.kind === "list" && keys(value, ["kind", "items"]) && list(value.items, text));
}
// Un destino es su posición en la lista del Host, no una ruta.
const PLACE = ["fileName", "line", "target"];
/** @param {Record<string, unknown>} value */
function place(value) { return text(value.fileName) && position(value.line) && index(value.target); }
/** @param {unknown} value */
function requirementTable(value) {
    return isWebviewRecord(value) && keys(value, ["title", "columns", "rows"]) && nullableText(value.title) &&
        list(value.columns, text) && Array.isArray(value.columns) && value.columns.length === 2 &&
        list(value.rows, row => isWebviewRecord(row) && keys(row, ["label", "attribute", "value"]) &&
            identifier(row.label, 64) && text(row.attribute) && list(row.value, valueBlock));
}
/** @param {unknown} value */
function requirementLink(value) {
    return isWebviewRecord(value) && keys(value, ["relation", "name", "result", ...PLACE]) && place(value) && text(value.name) && nullableText(value.result) &&
        (value.relation === "implementa" || value.relation === "verifica");
}
/** @param {unknown} value */
function requirement(value) {
    return isWebviewRecord(value) && keys(value, ["key", "id", "type", "name", ...PLACE, "description", "tables", "links"]) &&
        place(value) && text(value.key) && nullableText(value.id) && nullableText(value.type) && nullableText(value.name) &&
        list(value.description, valueBlock) && list(value.tables, requirementTable) && list(value.links, requirementLink);
}
/** @param {unknown} value */
function requirementSpecification(value) {
    return isWebviewRecord(value) && keys(value, [
        "title", "isDeclared", "isPartial", "fileCount", "unreadable", "conflicts", "warnings", "requirements"
    ]) && text(value.title) && typeof value.isDeclared === "boolean" && typeof value.isPartial === "boolean" &&
        index(value.fileCount) && list(value.unreadable, text) &&
        list(value.conflicts, item => isWebviewRecord(item) && keys(item, ["title", ...PLACE]) && place(item) &&
            nullableText(item.title)) &&
        list(value.warnings, item => isWebviewRecord(item) && keys(item, ["severity", "message", ...PLACE]) && place(item) &&
            text(item.message) && (item.severity === "warning" || item.severity === "error")) &&
        list(value.requirements, requirement);
}
/** @param {unknown} value */
function requirementFilters(value) {
    return isWebviewRecord(value) && keys(value, ["text", "type", "coverage", "state", "priority", "file"]) && text(value.text) &&
        [value.type, value.coverage, value.state, value.priority, value.file].every(chosen => list(chosen, text));
}
/** @type {PayloadCheck} */
const filteredExport = p => keys(p, ["revision", "filters"]) && index(p.revision) && requirementFilters(p.filters);
/** @type {Map<string, PayloadCheck>} */
const requirementsRequests = new Map([
    ["ready", ready],
    ["open-target", p => keys(p, ["target", "revision"]) && index(p.target) && index(p.revision)],
    ["request-export-pdf", filteredExport], ["request-export-markdown", filteredExport],
    ["pdf", p => keys(p, ["requestId", "revision", "pdf"]) && requestId(p.requestId) && index(p.revision) &&
        identifier(p.pdf, MAX_REPORT_PDF_UNITS)],
    ["pdf-error", p => keys(p, ["requestId", "revision"]) && requestId(p.requestId) && index(p.revision)]
]);
/** @type {Map<string, PayloadCheck>} */
const requirementsResponses = new Map([
    ["requirements", p => keys(p, ["specification", "project", "revision"]) && index(p.project) && index(p.revision) &&
        requirementSpecification(p.specification)],
    ["requirements-error", p => keys(p, ["reason", "revision"]) && index(p.revision) &&
        (p.reason === "closed" || p.reason === "unreadable")],
    ["export-pdf", p => keys(p, ["requestId", "revision", "product", "filters"]) && requestId(p.requestId) &&
        index(p.revision) && product(p.product) && requirementFilters(p.filters)]
]);

/** @type {Record<VisualizationView, Record<VisualizationDirection, Map<string, PayloadCheck>>>} */
const schemas = {
    [WebviewMode.DIAGRAM]: { [WebviewDirection.REQUEST]: diagramRequests, [WebviewDirection.RESPONSE]: diagramResponses },
    [WebviewMode.REPORT]: { [WebviewDirection.REQUEST]: reportRequests, [WebviewDirection.RESPONSE]: reportResponses },
    [WebviewMode.REQUIREMENTS]: {
        [WebviewDirection.REQUEST]: requirementsRequests, [WebviewDirection.RESPONSE]: requirementsResponses
    }
};
