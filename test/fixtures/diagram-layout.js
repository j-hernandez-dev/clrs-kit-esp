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

export function prepare(scene) {
    const measurements = measure(scene);
    const figures = createDiagramFigureGeometry(scene, measurements);
    const ports = createDiagramPorts(scene, figures);
    return { scene, measurements, figures, ports };
}
