// @ts-check
import { attachDiagramIdentity } from "./DiagramEditableIdentity.js";
import { DIAGRAM_EDIT_FIELD_SCHEMA } from "../editing/DiagramEditSchema.js";
import { freezeDeep } from "./DiagramImmutability.js";

const NODE_TYPES = new Set(["start", "return", "decision", "merge", "preparation", "process", "call", "read", "write", "structure"]);
const NODE_ID = /^N[1-9]\d*$/u;
const EDGE_ID = /^E[1-9]\d*$/u;
const NODE_FIELDS = new Set(["id", "type", "label", "sections", "reference", "location", "synthetic", "identity"]);
const EDGE_FIELDS = new Set(["source", "target", "label", "identity"]);
const IDENTITY_FIELDS = ["schemaVersion", "id", "modelId", "entityType", "editable"];
const NODE_IDENTITY_FIELDS = new Set([...IDENTITY_FIELDS, "readOnly", "deletable", "figure", "editor", "materialization", "role",
    "scopeId", "containerId", "branch", "blockStatementCount", "statementIndex", "source"]);
const EDGE_IDENTITY_FIELDS = new Set([...IDENTITY_FIELDS, "relation", "sourceNodeId", "targetNodeId", "insertion"]);
const INSERTION_FIELDS = new Set(["scopeId", "containerId", "branch", "index", "position"]);
const MODEL_FIELDS = new Set(["schemaVersion", "direction", "nodes", "edges", "subgraphs"]);
const SCOPE_FIELDS = new Set(["id", "title", "nodes", "edges"]);

/** @typedef {{nodes: any[], edges: any[]}} DiagramScope */
/** @typedef {DiagramScope & {direction: string, subgraphs: Array<DiagramScope & {id: string, title: string}>}} FlowModel */
/** @typedef {FlowModel & {schemaVersion: 1}} DiagramModelPacket */

/** La representación del canal es explícita; el JSON histórico del modelo no cambia. @param {FlowModel} diagram */
export function createDiagramModelPacket(diagram) {
    /** @param {DiagramScope} scope */
    const encode = scope => ({
        nodes: scope.nodes.map(node => ({ id: node.id, type: node.type, label: node.label,
            ...(node.sections && { sections: node.sections }), ...(node.reference && { reference: node.reference }), ...(node.location && { location: node.location }),
            ...(node.synthetic === true && { synthetic: true }), identity: node.identity })),
        edges: scope.edges.map(edge => ({ source: edge.source, target: edge.target, label: edge.label, identity: edge.identity }))
    });
    return freezeDeep({ schemaVersion: /** @type {const} */ (1), direction: diagram.direction,
        ...encode(diagram), subgraphs: diagram.subgraphs.map(scope => ({ id: scope.id, title: scope.title, ...encode(scope) })) });
}

/** @param {unknown} input @returns {input is DiagramModelPacket} */
export function isDiagramModelPacket(input) {
    if (!record(input) || !onlyKeys(input, MODEL_FIELDS) || input.schemaVersion !== 1 || (input.direction !== "TB" && input.direction !== "LR") ||
        !Array.isArray(input.subgraphs)) { return false; }
    const nodeIds = new Set();
    const edgeIds = new Set();
    const identities = new Set();
    const scopeIds = new Set();
    /** @type {Array<Record<string, unknown>>} */
    const edges = [];
    /** @type {string[]} */
    const referencedScopes = [];

    /** @param {Record<string, unknown>} scope */
    const validScope = scope => Array.isArray(scope.nodes) && Array.isArray(scope.edges) &&
        scope.nodes.every(node => {
            if (!record(node) || !onlyKeys(node, NODE_FIELDS) || !identifier(node.id, NODE_ID) || nodeIds.has(node.id) || typeof node.type !== "string" ||
                !NODE_TYPES.has(node.type) || !boundedText(node.label, 512 * 1024) || !validIdentity(node.identity, "node", node.id, identities) ||
                (node.synthetic !== undefined && node.synthetic !== true) || (node.location !== undefined && !validLocation(node.location))) {
                return false;
            }
            if (node.type === "structure" ? !validSections(node.sections, node.label) : node.sections !== undefined) { return false; }
            const reference = node.reference;
            if (reference !== undefined) {
                if (!record(reference) || Object.keys(reference).length !== 3 || reference.type !== "function" ||
                    !boundedText(reference.name, 1024) || !boundedText(reference.subgraphId, 2048)) { return false; }
                referencedScopes.push(reference.subgraphId);
            }
            nodeIds.add(node.id);
            return true;
        }) && scope.edges.every(edge => {
            if (!record(edge) || !onlyKeys(edge, EDGE_FIELDS) || !record(edge.identity) || !identifier(edge.identity.modelId, EDGE_ID) || edgeIds.has(edge.identity.modelId) ||
                !identifier(edge.source, NODE_ID) || !identifier(edge.target, NODE_ID) ||
                (edge.label !== null && !boundedText(edge.label, 1024)) || edge.identity.sourceNodeId !== edge.source ||
                edge.identity.targetNodeId !== edge.target || !validIdentity(edge.identity, "edge", edge.identity.modelId, identities)) {
                return false;
            }
            edgeIds.add(edge.identity.modelId);
            edges.push(edge);
            return true;
        });
    return validScope(input) && input.subgraphs.every(scope => {
        if (!record(scope) || !onlyKeys(scope, SCOPE_FIELDS) || !boundedText(scope.id, 2048) || !scope.id ||
            scopeIds.has(scope.id) || !boundedText(scope.title, 2048)) { return false; }
        scopeIds.add(scope.id);
        return validScope(scope);
    }) && edges.every(edge => nodeIds.has(edge.source) && nodeIds.has(edge.target)) && referencedScopes.every(id => scopeIds.has(id));
}

/** @param {DiagramModelPacket} packet */
export function restoreDiagramModel(packet) {
    /** @param {DiagramScope} scope */
    const read = scope => ({
        nodes: scope.nodes.map(({ location, synthetic, identity, ...node }) => {
            if (location !== undefined) { Object.defineProperty(node, "location", { value: freezeDeep(location) }); }
            if (synthetic === true) { Object.defineProperty(node, "synthetic", { value: true }); }
            return attachDiagramIdentity(node, identity);
        }),
        edges: scope.edges.map(({ identity, ...edge }) => attachDiagramIdentity(edge, identity))
    });
    return freezeDeep({ direction: packet.direction, ...read(packet),
        subgraphs: packet.subgraphs.map(scope => ({ id: scope.id, title: scope.title, ...read(scope) })) });
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) {
    return value != null && typeof value === "object" && !Array.isArray(value);
}
/** @param {Record<string, unknown>} value @param {Set<string>} allowed */
function onlyKeys(value, allowed) { return Object.keys(value).every(key => allowed.has(key)); }
/** @param {unknown} value @param {number} max @returns {value is string} */
function boundedText(value, max) { return typeof value === "string" && value.length <= max; }
/** @param {unknown} value @param {RegExp} syntax @returns {value is string} */
function identifier(value, syntax) { return boundedText(value, 32) && syntax.test(value); }
/** Los compartimentos de una estructura: entre todos tienen las líneas de su etiqueta. @param {unknown} value @param {string} label */
function validSections(value, label) {
    return Array.isArray(value) && value.length > 0 && value.length <= 3 &&
        value.every(count => Number.isSafeInteger(count) && count > 0) &&
        value.reduce((total, count) => total + count, 0) === label.split("\n").length;
}
/** @param {unknown} value */
function validLocation(value) {
    return record(value) && Object.keys(value).length === 4 && [value.startLine, value.startColumn, value.endLine, value.endColumn]
        .every(part => typeof part === "number" && Number.isSafeInteger(part) && part > 0);
}
/** @param {unknown} identity @param {"node"|"edge"} kind @param {string} modelId @param {Set<string>} identities */
function validIdentity(identity, kind, modelId, identities) {
    if (!record(identity) || identity.schemaVersion !== 1 || identity.entityType !== kind || identity.modelId !== modelId ||
        !boundedText(identity.id, 4096) || !identity.id.startsWith(`${kind}:`) || identities.has(identity.id) ||
        typeof identity.editable !== "boolean") { return false; }
    if (kind === "edge") {
        if (!onlyKeys(identity, EDGE_IDENTITY_FIELDS) || identity.id !== `edge:${modelId}` || !boundedText(identity.relation, 32) ||
            (identity.editable ? !validInsertion(identity.insertion) : identity.insertion != null)) { return false; }
    } else if (!onlyKeys(identity, NODE_IDENTITY_FIELDS) || !validNodeMetadata(identity)) { return false; }
    identities.add(identity.id);
    return true;
}

/** @param {unknown} value */
function validInsertion(value) {
    return record(value) && onlyKeys(value, INSERTION_FIELDS) && boundedText(value.scopeId, 2048) &&
        boundedText(value.containerId, 4096) && boundedText(value.branch, 32) && typeof value.index === "number" &&
        Number.isSafeInteger(value.index) && value.index >= 0 &&
        (value.position === "start" || value.position === "between" || value.position === "end");
}

/** @param {Record<string, unknown>} identity */
function validNodeMetadata(identity) {
    const { source, editor, materialization, figure } = identity;
    if (identity.editable && (typeof figure !== "string" || !Object.hasOwn(DIAGRAM_EDIT_FIELD_SCHEMA, figure) || !record(editor))) { return false; }
    if (editor != null) {
        if (!record(editor) || typeof figure !== "string") { return false; }
        const fields = DIAGRAM_EDIT_FIELD_SCHEMA[figure] ?? [];
        if (!Object.entries(editor).every(([key, value]) => fields.some(field => field.name === key) && boundedText(value, 512 * 1024))) {
            return false;
        }
    }
    if (source != null && (!record(source) || Object.keys(source).length !== 2 || (source.type !== null && !boundedText(source.type, 64)) ||
        (source.location !== null && !validLocation(source.location)))) { return false; }
    return materialization == null || (record(materialization) && Object.keys(materialization).length === 3 &&
        materialization.kind === "implicit-return" && boundedText(materialization.relation, 32) && validInsertion(materialization.insertion));
}
