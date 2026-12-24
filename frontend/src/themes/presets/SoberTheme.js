import { DIAGRAM_NODE_TYPES, defineDiagramTheme, forNodes } from "../DiagramTheme.js";

/** Sobrio: un solo azul, para documentación técnica y corporativa. */
export const SOBER_THEME = defineDiagramTheme({
    id: "sober", name: "Sober",
    canvas: { background: "#FFFFFF" },
    arrow: { color: "#000000" },
    subgraph: { fill: "#FFFFFF", stroke: "#1F3C70", text: "#1F3C70" },
    nodes: forNodes(DIAGRAM_NODE_TYPES, { fill: "#4372C0", stroke: "#1F3C70", text: "#FFFFFF" })
});
