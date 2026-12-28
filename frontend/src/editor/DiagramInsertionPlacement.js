import { getDiagramIdentity, getDiagramNodes } from "../../../src/api/shared/visualization.js";

const MAX_LABEL = 48;
const OWNED_BLOCK = /^(.*)\/statement:(\d+)\/(?:(then|else)|else-if:(\d+)|body:(?:while|for))$/u;
/** Inicio y Fin son figuras, pero no instrucciones que el usuario haya escrito. */
const BOUNDARY_ROLES = new Set(["function-start", "function-end", "global-start", "global-end"]);

/**
 * Dónde quedará la figura que se inserte en una flecha, con los textos que se
 * ven en el diagrama. Por ejemplo: «Se insertará al inicio de Principal, antes
 * de «x = 1».».
 *
 * @param {object} diagram
 * @param {object} edge flecha editable
 * @returns {string}
 */
export function describeDiagramInsertion(diagram, edge) {
    const { scopeId, containerId, index } = getDiagramIdentity(edge).insertion;
    const block = describeBlock(diagram, containerId, scopeId);
    const before = findStatement(diagram, containerId, index - 1);
    const after = findStatement(diagram, containerId, index);

    if (before && after) {
        return `Se insertará ${inside(block)}, entre ${quote(before)} y ${quote(after)}.`;
    }

    if (after) {
        return `Se insertará al inicio ${of(block)}, antes de ${quote(after)}.`;
    }

    return before
        ? `Se insertará al final ${of(block)}, después de ${quote(before)}.`
        : `Se insertará ${inside(block)}, que todavía no tiene instrucciones.`;
}

/** El programa, una función, una rama o un ciclo, con su artículo. */
function describeBlock(diagram, containerId, scopeId) {
    const owned = OWNED_BLOCK.exec(containerId);

    if (!owned) {
        const functions = (diagram.subgraphs ?? []).filter(({ id }) => id.startsWith("function_"));
        const current = functions.find(({ id }) => id === scopeId);

        // Con funciones, lo que está fuera se titula «Flujo global» en el diagrama.
        return current?.title ?? (functions.length > 0 ? "el flujo global" : "el programa");
    }

    const [, parentId, position, branch, alternative] = owned;
    const heads = statementNodes(diagram, parentId, Number(position));

    if (branch == null && alternative == null) {
        return heads.length === 0 ? "el ciclo" : `el ciclo ${quote(heads[0])}`;
    }

    // Un `sino si` es otra decisión de la misma instrucción.
    const decisions = heads.filter(({ type }) => type === "decision");
    const decision = branch === "else" ? decisions.at(-1) : decisions[Number(alternative ?? 0)];
    const name = branch === "else" ? "la rama No" : "la rama Sí";

    return decision ? `${name} de «${shorten(decision.label)}»` : name;
}

function findStatement(diagram, containerId, index) {
    return statementNodes(diagram, containerId, index)[0] ?? null;
}

function statementNodes(diagram, containerId, index) {
    return getDiagramNodes(diagram).filter(({ identity }) =>
        identity?.containerId === containerId && identity.statementIndex === index && !BOUNDARY_ROLES.has(identity.role));
}

function quote({ type, label, identity }) {
    // De una estructura, su nombre: la etiqueta lleva también sus campos.
    const text = shorten(type === "structure" ? label.split("\n")[0] : label);

    if (type === "decision") {
        return `«${identity.role === "loop-decision" ? "mientras" : "si"} ${text}»`;
    }

    return `«${type === "preparation" ? text.replace(/^Para /u, "para ") : text}»`;
}

function shorten(label) {
    const text = String(label ?? "").replace(/\s+/gu, " ").trim();

    return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1).trimEnd()}…` : text;
}

function of(block) {
    return block.startsWith("el ") ? `d${block}` : `de ${block}`;
}

function inside(block) {
    return `en ${block}`;
}
