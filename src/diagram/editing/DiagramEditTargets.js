import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { findDiagramEntityByIdentity } from "../model/DiagramEditableIdentity.js";
import { findBlock, findStatement, getChildBlocks, getProgramStatements } from "../model/ProgramPaths.js";
import { DIAGRAM_DELETE_IMPACTS, DIAGRAM_EDITABLE_FIGURES, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";
import { isOnlyOfElse, isOnlyReturn } from "./DiagramStructureEdits.js";

/**
 * Encuentra en el árbol del Host lo que señala una intención. La vista sólo dice
 * qué figura es: todo se comprueba contra el modelo que el Host dibujó.
 *
 * @typedef {{ ast: any, model: any, isAligned: boolean, wholeDocument: boolean }} EditCapture
 *   `isAligned`: el fragmento está hecho de líneas completas.
 */

const { IF, RETURN } = DIAGRAM_EDITABLE_FIGURES;
const INSERTION_FIELDS = ["scopeId", "containerId", "branch", "index", "position"];
const CONTEXT_FIELDS = ["scopeId", "containerId", "branch", "statementIndex"];
const LOCATION_FIELDS = ["startLine", "startColumn", "endLine", "endColumn"];

/**
 * El punto de una flecha, o el de un `Fin` que se convierte en retorno.
 *
 * @param {EditCapture} capture
 */
export function resolveInsertion({ ast, model, isAligned }, intent) {
    const identity = findIdentity(model, intent);
    const isMaterialized = intent.materialization === "implicit-return";
    const { insertion, relation } = (isMaterialized ? identity?.materialization : identity) ?? {};

    if (insertion == null || identity.modelId !== (isMaterialized ? intent.nodeId : intent.edgeId) ||
        relation !== intent.relation || !sameFields(INSERTION_FIELDS, insertion, intent.insertion) ||
        Object.keys(intent.insertion).length !== INSERTION_FIELDS.length) {
        throw DiagramEditingError.insertionNotFound();
    }

    requireAlignment(isAligned);

    const block = findBlock(getProgramStatements(ast), insertion.containerId);

    if (block == null || insertion.index > block.statements.length) {
        throw DiagramEditingError.insertionNotFound();
    }

    if (intent.figure === RETURN && !block.scopeId.startsWith("function_")) {
        throw DiagramEditingError.invalidIntent("Retornar sólo puede insertarse dentro de una función.");
    }

    return { block, index: insertion.index };
}

/**
 * La instrucción o la función que dibuja una figura.
 *
 * @param {EditCapture} capture
 */
export function resolveStatement({ ast, model }, intent) {
    const identity = findIdentity(model, intent);

    if (identity == null || identity.modelId !== intent.nodeId || identity.figure !== intent.figure ||
        identity.source?.type !== intent.source?.type || !sameFields(CONTEXT_FIELDS, identity, intent.context) ||
        !sameFields(LOCATION_FIELDS, identity.source?.location, intent.source?.location)) {
        throw DiagramEditingError.entityNotFound(intent.source?.location ?? null);
    }

    if (identity.readOnly) {
        throw DiagramEditingError.readOnlyProjection(identity.source.location);
    }

    const statements = getProgramStatements(ast);
    const target = findStatement(statements, identity.id);

    if (target == null) {
        throw DiagramEditingError.entityNotFound(identity.source.location);
    }

    return { ...target, identity, block: identity.figure === DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION
        ? null : findBlock(statements, identity.containerId) };
}

/** Se elimina exactamente lo que se confirmó, y ningún bloque obligatorio queda vacío. */
export function requireDeletion({ ast, isAligned }, target, { values, confirmation }) {
    const impact = describeImpact(target);
    const { location } = target.identity.source;

    if (values !== null || confirmation?.acknowledged !== true || confirmation.impact !== impact ||
        Object.keys(confirmation).length !== 2) {
        throw DiagramEditingError.invalidIntent("La eliminación requiere confirmar su impacto estructural exacto.");
    }

    requireAlignment(isAligned);

    const isTopLevel = target.block == null
        ? ast.statements.includes(target.statement)
        : target.block.owner == null;

    if (impact !== DIAGRAM_DELETE_IMPACTS.BRANCH && !isTopLevel && target.siblings.length <= 1 &&
        !isOnlyReturn(target.block, target.siblings)) {
        throw DiagramEditingError.emptyRequiredBlock(location);
    }
}

export function requireWholeDocument({ wholeDocument }, figure = DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION) {
    if (wholeDocument !== true && figure === DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION) {
        throw DiagramEditingError.structureRequiresWholeDocument();
    }
    if (wholeDocument !== true) { throw DiagramEditingError.functionRequiresWholeDocument(); }
}

/** Una estructura tampoco puede llamarse como otra ni como una función del nivel principal. */
export function requireNewStructureName(name, siblings, { included, structures }) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) { throw DiagramEditingError.invalidStructureName(name); }
    if (structures.some(({ identifier }) => identifier.name === name)) { throw DiagramEditingError.duplicateStructure(name); }

    requireNewName(name, siblings, { included });
}

/**
 * Una función no puede llamarse como otra de su mismo lugar, como una de un archivo
 * incluido ni como una estructura.
 *
 * @param {string} name
 * @param {readonly any[]} siblings las instrucciones junto a las que se declara
 * @param {{ included: readonly any[], structures?: readonly any[] }} others
 * `included`: las funciones de los archivos incluidos. `structures`: las que ve el documento.
 */
export function requireNewName(name, siblings, { included, structures = [] }) {
    if (structures.some(({ identifier }) => identifier.name === name)) {
        throw DiagramEditingError.nameIsStructure(name);
    }

    if (siblings.some(({ type, identifier }) => type === NodeTypes.FUNCTION_DECLARATION && identifier?.name === name)) {
        throw DiagramEditingError.duplicateFunction(name);
    }

    const other = included.find(item => item.file != null && item.name === name);

    if (other != null) { throw DiagramEditingError.duplicateFunction(name, other.file); }
}

function describeImpact({ statement, part, siblings, block, identity }) {
    if (block == null) { return DIAGRAM_DELETE_IMPACTS.FUNCTION; }
    if (identity.figure === DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION) { return DIAGRAM_DELETE_IMPACTS.STRUCTURE; }
    if ((identity.figure === IF && part > 0) || isOnlyOfElse(block, siblings)) { return DIAGRAM_DELETE_IMPACTS.BRANCH; }

    return getChildBlocks(statement).length > 0 ? DIAGRAM_DELETE_IMPACTS.CONTROL_BLOCK : DIAGRAM_DELETE_IMPACTS.STATEMENT;
}

/** Fuera de una línea completa, la sangría y lo que la sigue quedan fuera del fragmento. */
function requireAlignment(isAligned) {
    if (!isAligned) { throw DiagramEditingError.unsafeScope(); }
}

function findIdentity(model, { identityId }) {
    return findDiagramEntityByIdentity(model, identityId)?.identity ?? null;
}

function sameFields(fields, left, right) {
    return left != null && right != null && fields.every(field => (left[field] ?? null) === (right[field] ?? null));
}
