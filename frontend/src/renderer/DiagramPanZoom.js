import svgPanZoom from "svg-pan-zoom";
import { DiagramViewportController, MAXIMUM_ZOOM, MINIMUM_ZOOM } from "../navigation/DiagramViewport.js";

// El encuadre inicial lo decide el panel. `bounds` son los límites del dibujo: la
// biblioteca los lee del viewBox y después lo retira. `readBoxes` da las cajas de
// las figuras sin medirlas en el documento.
export function initializePanZoom(svgElement, { bounds, readBoxes }) {
    let viewport;
    svgElement.setAttribute("viewBox", [bounds.x, bounds.y, bounds.width, bounds.height].join(" "));
    // Si falta, la biblioteca lo escribe como atributo, que la política de
    // contenidos del panel prohíbe.
    svgElement.style.overflow = "hidden";
    const panZoom = svgPanZoom(svgElement, {
        zoomEnabled: true,
        panEnabled: true,
        controlIconsEnabled: false,
        fit: true,
        center: true,
        mouseWheelZoomEnabled: true,
        minZoom: MINIMUM_ZOOM,
        maxZoom: MAXIMUM_ZOOM,
        onPan() { viewport?.handleMove(); },
        onZoom() { viewport?.handleMove(); }
    });
    viewport = new DiagramViewportController(panZoom, svgElement, readBoxes);
    return viewport;
}
