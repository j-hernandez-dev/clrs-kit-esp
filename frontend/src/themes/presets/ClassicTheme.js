import { DIAGRAM_NODE_TYPES, defineDiagramTheme, forNodes } from "../DiagramTheme.js";

/** Clásico: negro sobre blanco, como en libros y material académico. */
export const CLASSIC_THEME = defineDiagramTheme({
    id: "classic", name: "Classic",
    canvas: { background: "#FFFFFF" },
    arrow: { color: "#000000" },
    subgraph: { fill: "#FFFFFF", stroke: "#000000", text: "#000000" },
    nodes: forNodes(DIAGRAM_NODE_TYPES, { fill: "#FFFFFF", stroke: "#000000", text: "#000000" })
});
