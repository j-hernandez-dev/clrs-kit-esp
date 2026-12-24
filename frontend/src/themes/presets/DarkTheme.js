import { DIAGRAM_NODE_TYPES, defineDiagramTheme, forNodes } from "../DiagramTheme.js";

/** Oscuro: figuras casi negras con contorno blanco sobre marcos grises. */
export const DARK_THEME = defineDiagramTheme({
    id: "dark", name: "Dark",
    canvas: { background: "#020817" },
    arrow: { color: "#FFFFFF" },
    subgraph: { fill: "#474949", stroke: "#757777", text: "#FFFFFF" },
    nodes: forNodes(DIAGRAM_NODE_TYPES, { fill: "#1F2020", stroke: "#FFFFFF", text: "#FFFFFF" })
});
