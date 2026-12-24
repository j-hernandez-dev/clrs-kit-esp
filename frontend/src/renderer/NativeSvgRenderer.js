import { initializePanZoom } from "./DiagramPanZoom.js";
import { drawNativeSvg } from "./NativeSvgDrawing.js";

export function createNativeSvgRenderer() {
    return Object.freeze({ render });
}

async function render({ scene, measureLabels, measureFigures, resolveLayout, container, themeConfig, signal }) {
    if (signal.aborted) { return null; }
    const [measurements, figures, layout] = await Promise.all([
        measureLabels(), measureFigures(), resolveLayout()
    ]);
    if (signal.aborted) { return null; }
    if (!layout) { throw new Error("No se pudo obtener la distribución del diagrama."); }

    const document = container.ownerDocument;
    const owner = document.defaultView;
    const { svgElement, nodes, edges } = drawNativeSvg(document, {
        scene, measurements, figures, layout, theme: themeConfig.theme
    });
    // Evitar que el ajuste a píxeles del visor cambie el ancho de los
    // glifos respecto de la medida original, sobre todo al alejar el zoom.
    svgElement.style.textRendering = "geometricPrecision";
    // La captura conserva el viewBox original. No clonar el SVG interactivo
    // ni volver a distribuir la escena al solicitar la exportación.
    const snapshot = new owner.XMLSerializer().serializeToString(svgElement);
    for (const node of nodes.values()) {
        node.style.setProperty("--clrs-node-outline-color", node.getAttribute("stroke"));
    }
    for (const edge of edges.values()) {
        edge.style.setProperty("--clrs-edge-theme-stroke", edge.getAttribute("stroke"));
    }

    if (signal.aborted) { return null; }
    let viewport;
    let frame;
    function dispose() {
        if (frame !== undefined) { owner.cancelAnimationFrame(frame); }
        viewport?.dispose();
        svgElement.remove();
        nodes.clear();
        edges.clear();
    }
    try {
        container.replaceChildren(svgElement);
        viewport = initializePanZoom(svgElement);
        frame = owner.requestAnimationFrame(() => viewport.fitReadable());
        return {
            svgElement, viewport,
            findNode: id => nodes.get(id) ?? null,
            findEdge: id => edges.get(id) ?? null,
            exportSvg: () => snapshot,
            dispose
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
