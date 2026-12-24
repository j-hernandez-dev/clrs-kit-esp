// Sólo el adaptador conoce los prefijos del DSL y la estructura del DOM
// generado por Mermaid. Se indexa antes de clonar marcadores y áreas de clic.
export function indexMermaidElements(svgElement) {
    const nodes = new Map();
    const edges = new Map();

    for (const node of svgElement.querySelectorAll(".node")) {
        for (const attr of ["data-id", "id"]) {
            const raw = node.getAttribute(attr);
            if (!raw) { continue; }
            const modelId = /-_(N\d+)-/u.exec(raw)?.[1] ?? raw.replace(/^_/u, "");
            nodes.set(modelId, node);
        }
    }

    for (const edge of svgElement.querySelectorAll(".flowchart-link, .edgePath")) {
        const path = edge.classList?.contains("flowchart-link")
            ? edge : edge.querySelector?.(".flowchart-link, path") ?? edge;
        for (const attr of ["data-id", "id"]) {
            const raw = edge.getAttribute(attr);
            if (raw) { edges.set(raw.replace(/^_/u, ""), path); }
        }
    }

    return {
        svgElement,
        findNode: id => nodes.get(id) ?? null,
        findEdge: id => edges.get(id) ?? null
    };
}
