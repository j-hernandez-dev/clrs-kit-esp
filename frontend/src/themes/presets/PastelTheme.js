import { defineDiagramTheme, forNodes } from "../DiagramTheme.js";

/** Pastel: rellenos suaves con contornos de alto contraste. */
export const PASTEL_THEME = defineDiagramTheme({
    id: "pastel", name: "Pastel",
    canvas: { background: "#FFFFFF" },
    arrow: { color: "#64748B" },
    subgraph: { fill: "#FFFFFF", stroke: "#64748B", text: "#000000" },
    nodes: {
        merge: { fill: "#64748B", stroke: "#1F2020", text: "#FFFFFF" },
        process: { fill: "#E1F2EA", stroke: "#358369", text: "#000000" },
        call: { fill: "#E2F1F8", stroke: "#2B6888", text: "#000000" },
        ...forNodes(["start", "return"], { fill: "#FBEAE6", stroke: "#A24933", text: "#000000" }),
        decision: { fill: "#FBF0DB", stroke: "#956F31", text: "#000000" },
        preparation: { fill: "#EEEDFA", stroke: "#6152A0", text: "#000000" },
        read: { fill: "#E4F0F9", stroke: "#4D7A1F", text: "#000000" },
        write: { fill: "#E8F2D4", stroke: "#3B72A8", text: "#000000" },
        structure: { fill: "#FDF6D8", stroke: "#7A6A14", text: "#000000" }
    }
});
