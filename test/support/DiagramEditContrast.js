import { createDiagramDeclarationDraft, createDiagramDeclarationIntent, updateDiagramDeclarationDraft } from "../../frontend/src/editor/DiagramDeclarationEditorModel.js";
import {
    createDiagramInsertionDraft, createDiagramInsertionIntent, selectDiagramInsertionFigure, updateDiagramInsertionDraft
} from "../../frontend/src/editor/DiagramInsertionEditorModel.js";
import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../../frontend/src/editor/DiagramNodeEditorModel.js";
import { DiagramDocumentProjection } from "../../src/diagram/document/DiagramDocumentProjection.js";
import { DiagramSourceEditService } from "../../src/diagram/editing/DiagramSourceEditService.js";
import { getDiagramEntities } from "../../src/diagram/model/DiagramEditableIdentity.js";
import { restoreDiagramModel } from "../../src/diagram/model/DiagramModelPacket.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../../src/api/shared/webview.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { applyPlan } from "./DiagramHostHarness.js";

/**
 * Aplica a un programa cada edición que permite su diagrama, como lo haría una
 * persona en el panel, y compara el árbol del resultado con el que debería
 * quedar. Lo que debería quedar se calcula aquí, sobre el árbol, sin el código
 * que se prueba. Además revisa el texto: comentarios, líneas ajenas y saltos.
 */

const VALUES = Object.freeze({
    return: { expression: "nuevo" },
    assignment: { target: "nuevo", expression: "nuevo + 1" },
    read: { variables: "nuevo" },
    write: { expressions: "nuevo, 2" },
    if: { condition: "nuevo == 1" },
    while: { condition: "nuevo < 2" },
    "for-to": { variable: "k", initialValue: "1", finalValue: "nuevo", step: "" },
    "for-downto": { variable: "k", initialValue: "nuevo", finalValue: "1", step: "3" },
    "function-call": { identifier: "Nueva", arguments: "nuevo, 1" },
    "function-declaration": { identifier: "Nueva", parameters: "p, Q[]" },
    "structure-declaration": { identifier: "Nueva", fields: "nuevo: Real64\notro: Puntero" }
});
const STRUCTURE = "structure-declaration";
const BODIES = Object.freeze({ if: "thenBlock", while: "body", "for-to": "body", "for-downto": "body" });
const ENTRY = "Principal()";

// El programa y su diagrama ---------------------------------------------------------------

/** El diagrama que recibe la vista. Un fragmento lleva su posición y el resto del archivo. */
export function openDiagram(source, { origin = { startLine: 1, startColumn: 1 }, surroundings = null } = {}) {
    const session = {
        document: { version: 1, isClosed: false }, version: 1, getSource: () => source, getSourceOrigin: () => origin,
        isWholeDocument: () => surroundings == null, getSurroundings: () => surroundings
    };
    const capture = new DiagramDocumentProjection().read(session);

    if (capture.model == null) { throw new Error(capture.presentation.errors[0]?.message ?? "Sin modelo."); }

    return { capture, model: restoreDiagramModel(JSON.parse(JSON.stringify(capture.presentation.model))) };
}

/** El texto que deja una petición de la vista, después de cruzar el canal. */
export function applyIntent(source, capture, intent) {
    const message = createVisualizationMessage("diagram", "webview_to_host", {
        type: "diagram-edit", requestId: "edicion-1", expectedDocumentVersion: 1, intent
    });

    return applyPlan(source, new DiagramSourceEditService().planFromProjection(
        capture, decodeVisualizationMessage("diagram", "webview_to_host", JSON.parse(JSON.stringify(message)))));
}

// Las ediciones posibles --------------------------------------------------------------------

/** @returns {Array<{ kind: "igual"|"cambiar"|"insertar"|"eliminar"|"crear", name: string, figure: string, identity: any, intent: any, values: any }>} */
export function listEdits(model) {
    const edits = [];
    const add = (kind, identity, intent, values = null) => edits.push({
        kind, figure: intent.figure, identity, intent, values, name: `${kind} ${intent.figure} en ${identity.id}`
    });

    for (const entity of getDiagramEntities(model)) {
        const { identity } = entity;

        if (!identity.editable || identity.readOnly) { continue; }
        if (identity.entityType === "edge") { listInsertions(entity, add); } else { listChanges(entity, add); }
    }

    // Sólo donde ya hay alguna: así se sabe que el archivo puede declarar otra.
    for (const figure of ["function-declaration", ...(edits.some(edit => edit.figure === STRUCTURE) ? [STRUCTURE] : [])]) {
        const draft = fill(createDiagramDeclarationDraft(figure), VALUES[figure], updateDiagramDeclarationDraft);

        add("crear", { id: "el documento" }, createDiagramDeclarationIntent(draft), draft.values);
    }

    return edits;
}

const fill = (draft, values, update) => Object.entries(values).reduce((current, [name, value]) => update(current, name, value), draft);

function listChanges(node, add) {
    const { identity } = node;
    const draft = createDiagramNodeEditorDraft(node);
    const change = values => fill(draft, values, updateDiagramNodeEditorDraft);

    if (identity.materialization != null) {
        // Escribir en `Fin` inserta un retorno.
        add("insertar", identity, createDiagramNodeEditIntent(change(VALUES.return)), VALUES.return);
        return;
    }

    add("igual", identity, createDiagramNodeEditIntent(draft), draft.values);

    for (const [name, value] of Object.entries(VALUES[identity.figure])) {
        if (value === draft.values[name]) { continue; }

        const changed = change({ [name]: value });

        add("cambiar", identity, createDiagramNodeEditIntent(changed), changed.values);
    }

    // El último retorno se quita vaciando su expresión.
    if (identity.deletable) { add("eliminar", identity, createDiagramNodeDeleteIntent(node)); }
    else { add("eliminar", identity, createDiagramNodeEditIntent(change({ expression: "" }))); }
}

function listInsertions(edge, add) {
    const base = createDiagramInsertionDraft(edge);

    for (const { figure } of base.choices) {
        add("insertar", edge.identity,
            createDiagramInsertionIntent(fill(selectDiagramInsertionFigure(base, figure), VALUES[figure], updateDiagramInsertionDraft)), VALUES[figure]);
    }
}

// Lo que debería quedar -----------------------------------------------------------------------

/** El árbol sin ubicaciones: las funciones y, aparte, lo que se ejecuta fuera de ellas y las estructuras, por orden. */
export function readProgram(source, options) {
    const { ast } = parseSource(source, options);
    const written = [...ast.statements, ...ast.structures ?? []].sort((left, right) => left.location.startLine - right.location.startLine);
    const { statements, includes } = withoutLocations({ statements: written, includes: ast.includes });
    const functions = statements.filter(isFunction);
    const entry = functions.find(({ identifier }) => identifier.name === "Principal");

    return {
        includes, functions, scopes: findScopes(statements),
        flow: statements.filter(statement => !isFunction(statement) || statement === entry).map(statement => statement === entry ? ENTRY : statement)
    };
}

const isFunction = ({ type }) => type === "FunctionDeclaration";

function withoutLocations(value) {
    if (Array.isArray(value)) { return value.map(withoutLocations); }
    if (value == null || typeof value !== "object") { return value; }

    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "location").map(([key, item]) => [key, withoutLocations(item)]));
}

/** Cada función con el nombre de su ámbito y la lista donde está declarada. */
function findScopes(statements, scopes = new Map(), counts = new Map()) {
    for (const statement of statements ?? []) {
        if (isFunction(statement)) {
            const { name } = statement.identifier;
            const count = (counts.get(name) ?? 0) + 1;

            counts.set(name, count);
            scopes.set(`function_${name}${count > 1 ? `-${count}` : ""}`, { declaration: statement, siblings: statements });
        }

        for (const block of [statement.body, statement.thenBlock, ...(statement.elseIfBranches ?? []).map(({ block }) => block), statement.elseBlock]) {
            findScopes(block?.statements, scopes, counts);
        }
    }

    return scopes;
}

/** Las instrucciones de un bloque y la que lo contiene. Un `sino` que falta se crea vacío. */
function findStatements(program, containerId) {
    const [scope, , ...steps] = containerId.split("/");
    let statements = program.scopes.get(scope)?.declaration.body.statements ?? program.flow;
    let owner = null;

    for (let index = 0; index < steps.length; index += 2) {
        owner = statements[Number(steps[index].split(":")[1])];

        const [name, branch] = steps[index + 1].split(":");

        if (name === "else") { owner.elseBlock ??= { type: "Block", statements: [] }; }
        statements = { then: () => owner.thenBlock, else: () => owner.elseBlock, "else-if": () => owner.elseIfBranches[branch - 1].block, body: () => owner.body }[name]().statements;
    }

    return { statements, owner };
}

const parseStatement = (header, body = []) =>
    withoutLocations(parseSource(["T()", `    ${header}`, ...body.map(line => `        ${line}`)].join("\n")).ast).statements[0].body.statements[0];

function createStatement(figure, values) {
    const loop = limit => `para ${values.variable} = ${values.initialValue} ${limit} ${values.finalValue}${values.step ? ` paso ${values.step}` : ""}`;

    switch (figure) {
        case "return": return parseStatement(`retornar ${values.expression}`);
        case "assignment": return parseStatement(`${values.target} = ${values.expression}`);
        case "read": return parseStatement(`leer ${values.variables}`);
        case "write": return parseStatement(`escribir ${values.expressions}`);
        case "function-call": return parseStatement(`${values.identifier}(${values.arguments})`);
        case "if": return parseStatement(`si ${values.condition}`, ["escribir 1"]);
        case "while": return parseStatement(`mientras ${values.condition}`, ["escribir 1"]);
        default: return parseStatement(loop(figure === "for-to" ? "hasta" : "bajahasta"), ["escribir 1"]);
    }
}

/** Hace en el árbol lo que la edición debe hacer en el texto. */
function changeProgram(program, { kind, figure, identity, intent, values }) {
    if (kind === "crear") {
        if (figure === STRUCTURE) { program.flow.push(createStructure(values)); return; }

        const [created] = withoutLocations(parseSource(`${values.identifier}(${values.parameters})\n    retornar 0\n`).ast).statements;

        program.functions.push(created);
        return;
    }

    if (kind === "insertar") {
        const { containerId, index } = intent.insertion;

        findStatements(program, containerId).statements.splice(index, 0, createStatement(figure, values));
        return;
    }

    if (figure === "function-declaration") { changeFunction(program, kind, identity, values); return; }

    const { statements, owner } = findStatements(program, identity.containerId);
    const statement = statements[identity.statementIndex];
    const part = Number(/\/part:(\d+)$/u.exec(identity.id)?.[1] ?? 0);

    if (kind === "eliminar") {
        if (part > 0) { statement.elseIfBranches.splice(part - 1, 1); return; }
        statements.splice(identity.statementIndex, 1);
        if (identity.branch === "else" && statements.length === 0) { owner.elseBlock = null; }
        return;
    }

    if (figure === STRUCTURE) { changeStructure(program, statement, values); return; }

    const written = createStatement(figure, values);

    // De un `si` o de un ciclo sólo cambia el encabezado.
    if (part > 0) { statement.elseIfBranches[part - 1].condition = written.condition; return; }

    // La llamada a un método puede pasar a ser la de una función, que es otra clase de nodo.
    if (statement.type !== written.type) { statements[identity.statementIndex] = written; return; }
    for (const [key, value] of Object.entries(written)) {
        if (!["thenBlock", "elseIfBranches", "elseBlock", "body"].includes(key)) { statement[key] = value; }
    }
}

const createStructure = ({ identifier, fields }) =>
    withoutLocations(parseSource([identifier, ...fields.split("\n").map(line => `    ${line}`)].join("\n")).ast).structures[0];

const methodsOf = (program, structure) => program.functions.filter(({ method }) => method?.structure.name === structure.identifier.name);

/** Sus métodos llevan delante el nombre nuevo; lo demás que la nombra, como `Reservar(Nodo)`, sigue igual. */
function changeStructure(program, structure, values) {
    const methods = methodsOf(program, structure);

    Object.assign(structure, createStructure(values));
    for (const { identifier, method } of methods) {
        method.structure.name = values.identifier;
        identifier.name = `${values.identifier}.${method.name.name}`;
    }
}

/** Al eliminarla, sus métodos vuelven a ser funciones: cómo quedan se comprueba en `diagram.structures.test.js`. */
function findReleaseProblem(before, after, name) {
    return after.flow.some(({ identifier, type }) => type === "StructureDeclaration" && identifier.name === name) ? "Sigue la estructura"
        : after.functions.length !== before.functions.length ? "Falta alguna función"
            : after.functions.some(({ method }) => method?.structure.name === name) ? "Sigue siendo un método" : null;
}

function changeFunction(program, kind, { scopeId }, values) {
    const { declaration, siblings } = program.scopes.get(scopeId);
    const isEntry = program.functions.includes(declaration) && declaration.identifier.name === "Principal";

    if (isEntry && (kind === "eliminar" || values.identifier !== "Principal")) {
        program.flow.splice(program.flow.indexOf(ENTRY), 1);
    }

    if (kind === "eliminar") {
        siblings.splice(siblings.indexOf(declaration), 1);
        program.functions = program.functions.filter(item => item !== declaration);
        return;
    }

    const [{ identifier, parameters, method }] = withoutLocations(parseSource(`${values.identifier}(${values.parameters})\n    escribir 1\n`).ast).statements;

    // Con otro nombre, un método puede dejar de serlo.
    Object.assign(declaration, { identifier, parameters, method });
}

/** Para comparar: una función nueva puede ir en cualquier lugar, y el cuerpo inicial de una estructura es libre. */
function normalize(program, { kind, figure, intent, values }) {
    if (kind === "crear") {
        const list = figure === STRUCTURE ? program.flow : program.functions;
        const index = list.findLastIndex(({ identifier }) => identifier?.name === values.identifier);

        list.push(...list.splice(index, 1));
    } else if (kind === "insertar" && BODIES[figure]) {
        const { containerId, index } = intent.insertion;
        const inserted = findStatements(program, containerId).statements[index];

        if (inserted?.[BODIES[figure]]) { inserted[BODIES[figure]] = "su cuerpo"; }
    }

    return JSON.stringify([program.includes, program.functions, program.flow]);
}

// Las comprobaciones -------------------------------------------------------------------------------

const MARKER = "// Subproceso sin instrucciones";
const linesOf = text => text.split(/\r?\n/u).filter(line => line.trim() !== MARKER);
const notesOf = text => new Set(text.match(/nota \d+/gu));
const widthOf = line => /^\s*/u.exec(line)[0].replaceAll("\t", "    ").length;

function isSubsequence(part, whole) {
    let found = 0;

    for (const line of whole) { if (found < part.length && line === part[found]) { found += 1; } }

    return found === part.length;
}

/** Comentario y línea de código que lo sigue: pegados, y sin más sangría que ella. */
function* attachedComments(lines) {
    for (let index = 1; index < lines.length; index += 1) {
        const [comment, line] = [lines[index - 1], lines[index]];

        if (/^\s*(?:\/\/ nota|\/\* nota \d+ \*\/|\*\/)/u.test(comment) && line.trim() !== "" &&
            !/^\s*(?:\/\/|\/\*|\*\/)/u.test(line) && widthOf(comment) <= widthOf(line)) {
            yield [comment, line];
        }
    }
}

/**
 * Lo que está mal en el resultado de una edición, o null.
 *
 * @param {string} source
 * @param {string} result
 */
export function findEditProblem(source, result, edit, options = {}) {
    const wanted = readProgram(source, options);
    const structure = edit.figure === STRUCTURE && edit.kind === "eliminar" ? wanted.flow[edit.identity.statementIndex] : null;

    if (structure !== null && methodsOf(wanted, structure).length > 0) {
        return findReleaseProblem(wanted, readProgram(result, options), structure.identifier.name);
    }

    changeProgram(wanted, edit);
    if (normalize(wanted, edit) !== normalize(readProgram(result, options), edit)) { return "El programa no es el que debía quedar"; }

    const [before, after] = [linesOf(source), linesOf(result)];
    const isMultiline = edit.identity.source?.location?.endLine > edit.identity.source?.location?.startLine;

    if (source.includes("\r\n") ? /[^\r]\n/u.test(result) : result.includes("\r")) { return "Mezcla saltos de línea"; }
    if (edit.kind === "igual") { return result === source ? null : "Aceptar sin cambios modifica el código"; }

    // Al reescribir una expresión de varias líneas se van los que había dentro.
    if (edit.kind !== "eliminar" && !(edit.kind === "cambiar" && isMultiline)) {
        const lost = notesOf(source).difference(notesOf(result));

        if (lost.size > 0) { return `Pierde comentarios: ${[...lost].join(", ")}`; }
    }

    if (edit.kind === "eliminar") {
        // De la última línea puede quedar el salto que la separaba.
        const left = after.at(-1) === "" ? after.slice(0, -1) : after;

        return isSubsequence(left, before) ? null : "Eliminar cambia otras líneas";
    }

    if (edit.kind === "insertar" || edit.kind === "crear") {
        if (!isSubsequence(before, after)) { return "Insertar cambia otras líneas"; }

        const pairs = new Set([...attachedComments(after)].map(pair => pair.join("\n")));

        for (const pair of attachedComments(before)) {
            if (!pairs.has(pair.join("\n"))) { return `Separa un comentario de su línea: ${pair[0].trim()}`; }
        }
    }

    return null;
}
