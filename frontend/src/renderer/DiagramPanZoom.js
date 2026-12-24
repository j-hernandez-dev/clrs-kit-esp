import svgPanZoom from "svg-pan-zoom";
import { DiagramViewportController } from "../navigation/DiagramViewport.js";

// Ambos adaptadores comparten los mismos límites, gestos y notificaciones.
export function initializePanZoom(svgElement) {
    let viewport;
    const panZoom = svgPanZoom(svgElement, {
        zoomEnabled: true,
        panEnabled: true,
        controlIconsEnabled: false,
        fit: true,
        center: true,
        mouseWheelZoomEnabled: true,
        minZoom: 0.05,
        maxZoom: 24,
        onPan() { viewport?.notify(); },
        onZoom() { viewport?.notify(); }
    });
    viewport = new DiagramViewportController(panZoom, svgElement);
    return viewport;
}
