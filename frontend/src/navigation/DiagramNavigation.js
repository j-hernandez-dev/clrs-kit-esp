import { foldText } from "../../../src/api/shared/text.js";
import {
    DIAGRAM_NODE_ROLES,
    getDiagramNodes
} from "../../../src/api/shared/visualization.js";

export const ALL_DIAGRAM_SCOPE = "__all__";

export function getDiagramScopes(diagram) {
    const scopes = [{
        id: ALL_DIAGRAM_SCOPE,
        label: "Diagrama completo",
        type: "all"
    }];

    if (
        (diagram?.nodes?.length ?? 0) > 0
    ) {
        scopes.push({
            id: "__main__",
            label: "Flujo principal",
            type: "main"
        });
    }

    for (
        const subgraph
        of diagram?.subgraphs ?? []
    ) {
        scopes.push({
            id: subgraph.id,
            label:
                subgraph.id === "top_level"
                    ? "Flujo global"
                    : `Función ${subgraph.title}`,
            type:
                subgraph.id === "top_level"
                    ? "global"
                    : "function"
        });
    }

    return scopes;
}

/** El flujo de una función, o null si el diagrama no la tiene. */
function findFunctionScope(diagram, name) {
    return diagram?.subgraphs?.find(({ title, id }) => title === name && id !== "top_level") ?? null;
}

/** Si aislar ese flujo deja fuera a una función. */
export function hidesFunction(diagram, scopeId, name) {
    return scopeId !== ALL_DIAGRAM_SCOPE && findFunctionScope(diagram, name)?.id !== scopeId;
}

/** La figura donde empieza una función, o null si no está en el diagrama. */
export function findFunctionStart(diagram, name) {
    return findFunctionScope(diagram, name)?.nodes
        .find(node => node.identity?.role === DIAGRAM_NODE_ROLES.FUNCTION_START) ?? null;
}

export function focusDiagram(
    diagram,
    scopeId
) {
    if (
        !diagram ||
        scopeId === ALL_DIAGRAM_SCOPE
    ) {
        return diagram;
    }

    if (scopeId === "__main__") {
        // Al introducir la primera función desaparece el flujo simple.
        // No proyectar un diagrama vacío mientras se actualiza el selector.
        if (!diagram.nodes?.length) { return diagram; }
        const focused = {
            ...diagram,
            subgraphs: []
        };
        return freezeFocusedDiagram(diagram, focused);
    }

    const subgraph =
        (diagram.subgraphs ?? [])
            .find(item =>
                item.id === scopeId
            );

    if (!subgraph) {
        return diagram;
    }

    return freezeFocusedDiagram(diagram, {
        ...diagram,
        nodes: [],
        edges: [],
        subgraphs: [subgraph]
    });
}

function freezeFocusedDiagram(model, focused) {
    if (!Object.isFrozen(model)) { return focused; }
    for (const key of ["nodes", "edges", "subgraphs"]) { Object.freeze(focused[key]); }
    return Object.freeze(focused);
}

export function searchDiagramNodes(
    diagram,
    query
) {
    const normalizedQuery =
        foldText(String(query ?? "")).trim();

    if (normalizedQuery === "") {
        return [];
    }

    return getDiagramNodes(diagram)
        .filter(node =>
            foldText([
                node.id,
                node.type,
                node.label,
                node.reference?.name
            ].filter(Boolean).join(" "))
                .includes(normalizedQuery)
        );
}

export function normalizeSearchIndex(
    index,
    resultCount
) {
    if (resultCount <= 0) {
        return 0;
    }

    return (
        (index % resultCount) +
        resultCount
    ) % resultCount;
}
