import { createRequire } from "node:module";
import { DiagramService } from "../../frontend/src/services/DiagramService.js";
import { createDiagramLabelMeasurer } from "../../frontend/src/scene/DiagramLabelMetrics.js";
import { createDiagramFigureGeometry } from "../../frontend/src/scene/DiagramFigureGeometry.js";
import { createDiagramPorts } from "../../frontend/src/scene/DiagramPorts.js";

const measure = createDiagramLabelMeasurer({
    font: { fontFamily: "monospace", fontWeight: "400", fontSize: 14, lineHeight: 21 },
    measureText: text => ({ width: text.length * 8 })
});
const service = new DiagramService();
export const project = source => service.buildFromSource(source).value.diagram;

// Oráculo en proceso para el corpus de geometría. El Webview sólo usa el worker.
export function createReference() {
    const requireFrontend = createRequire(new URL("../../frontend/package.json", import.meta.url));
    const ELK = requireFrontend("elkjs/lib/elk.bundled.js");
    const elk = new ELK({ algorithms: ["layered"] });
    return { layout: graph => elk.layout(graph), dispose() {} };
}

export function prepare(scene) {
    const measurements = measure(scene);
    const figures = createDiagramFigureGeometry(scene, measurements);
    const ports = createDiagramPorts(scene, figures);
    return { scene, measurements, figures, ports };
}
