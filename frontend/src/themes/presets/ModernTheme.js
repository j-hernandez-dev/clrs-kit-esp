import { defineDiagramTheme, forNodes } from "../DiagramTheme.js";

/** Moderno: rellenos vivos para presentaciones y material didáctico. El texto
 * es oscuro salvo en las terminales y la unión, los únicos rellenos oscuros. */
export const MODERN_THEME = defineDiagramTheme({
    id: "modern", name: "Modern",
    canvas: { background: "#FFFFFF" },
    arrow: { color: "#2F80D8" },
    subgraph: { fill: "#FFFFFF", stroke: "#2F80D8", text: "#000000" },
    nodes: {
        merge: { fill: "#64748B", stroke: "#1F2020", text: "#FFFFFF" },
        process: { fill: "#45A7F9", stroke: "#2F80D8", text: "#1F2020" },
        call: { fill: "#90D2D0", stroke: "#569E9C", text: "#1F2020" },
        ...forNodes(["start", "return"], { fill: "#5764AD", stroke: "#3C478C", text: "#FFFFFF" }),
        decision: { fill: "#F6CB31", stroke: "#B6900A", text: "#1F2020" },
        preparation: { fill: "#C5BEE9", stroke: "#958CC8", text: "#1F2020" },
        read: { fill: "#56B698", stroke: "#388D73", text: "#1F2020" },
        write: { fill: "#D6D40D", stroke: "#9A9706", text: "#1F2020" },
        structure: { fill: "#F2A98C", stroke: "#C26A47", text: "#1F2020" }
    }
});
