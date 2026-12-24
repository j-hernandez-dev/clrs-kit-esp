import { createDiagramScene } from "../scene/DiagramScene.js";
import { buildDiagram } from "./DiagramBuilder.js";
import { buildNode, buildNodeClass } from "./NodeBuilder.js";
import { buildEdge } from "./EdgeBuilder.js";
import { buildMermaidClasses } from "./MermaidClassBuilder.js";
import { buildSubgraph } from "./SubgraphBuilder.js";

// Entrada de los corpus históricos. La sesión de producción ya entrega la
// escena y no debe reconstruirla ni leer el modelo del editor en el adaptador.
export function generateDiagram(model) {
    return generateMermaidDefinition({ scene: createDiagramScene(model), theme: model.theme });
}

export function generateMermaidDefinition({ scene, theme }) {
    const { direction, groups } = scene;
    const mainFlow = [];
    const subgraphs = [];
    const extras = [];

    for (const group of groups) {
        if (group.kind === "main") {
            for (const node of group.nodes) { mainFlow.push(buildNode(node)); }
            for (const edge of group.edges) { mainFlow.push(buildEdge(edge)); }
        } else {
            subgraphs.push(buildSubgraph({ ...group, direction }));
        }
        for (const node of group.nodes) { extras.push(buildNodeClass(node)); }
    }

    const diagramTheme = theme?.theme ?? theme;
    if (diagramTheme?.nodes) { extras.push(...buildMermaidClasses(diagramTheme)); }
    return buildDiagram({ direction, mainFlow, subgraphs, extras });
}
