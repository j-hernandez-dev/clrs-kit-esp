import { initializePanZoom } from "./DiagramPanZoom.js";
import { drawNativeSvg } from "./NativeSvgDrawing.js";
import { exportNativeSvg } from "./NativeSvgExporter.js";
import { followViewport } from "./DrawingWindow.js";

// A partir de aquí montar, enlazar y recalcular los estilos de todas las figuras
// se nota al editar. Con menos, tenerlas siempre en el documento es más simple.
const WINDOW_LIMIT = 400;

export function createNativeSvgRenderer() {
    return Object.freeze({ render });
}

/** Geometría completa de la solicitud, o null si se canceló. */
async function resolveGeometry({ scene, measureLabels, measureFigures, resolveLayout, breathe, signal }) {
    if (signal.aborted) { return null; }
    const [measurements, figures, layout] = await Promise.all([
        measureLabels(), measureFigures(), resolveLayout()
    ]);
    if (signal.aborted) { return null; }
    if (!layout) { throw new Error("No se pudo obtener la distribución del diagrama."); }
    await breathe();
    if (signal.aborted) { return null; }
    return { scene, measurements, figures, layout };
}

async function render(request) {
    let geometry = await resolveGeometry(request);
    if (!geometry) { return null; }

    const { container, themeConfig } = request;
    const document = container.ownerDocument;
    let { theme } = themeConfig;
    const drawing = drawNativeSvg(document, { ...geometry, theme }, { limit: WINDOW_LIMIT });
    const { svgElement } = drawing;
    // El archivo se dibuja al pedirlo, desde la misma geometría. El SVG montado
    // contiene el visor, los estados y la interacción.
    let exported = null;
    let viewport;

    // Cambia los colores sobre el dibujo montado. Conserva las figuras, el
    // encuadre, la selección y la reproducción; no solicita otra distribución.
    function applyTheme(next) {
        drawing.applyTheme(next.theme);
        theme = next.theme;
        exported = null;
    }

    /**
     * Calcula otra escena mientras se sigue viendo esta. Devuelve la función que
     * la muestra, o null si se canceló. Las figuras que continúan conservan su
     * elemento, con su foco y sus manejadores.
     */
    async function prepare(request) {
        const next = await resolveGeometry(request);
        if (!next) { return null; }
        const { themeConfig } = request;
        const show = drawing.prepare({ ...next, theme: themeConfig.theme });
        return () => {
            show();
            geometry = next;
            ({ theme } = themeConfig);
            exported = null;
            viewport.setBounds(drawing.bounds);
        };
    }

    function dispose() {
        viewport?.dispose();
        svgElement.remove();
        drawing.dispose();
    }
    try {
        container.replaceChildren(svgElement);
        viewport = initializePanZoom(svgElement, { bounds: drawing.bounds, readBoxes: drawing.getNodeBoxes });
        followViewport(viewport, geometry.measurements.font.fontSize, drawing.setArea);
        const {
            findNode, findEdge, hasNode, hasEdge, getNodeBox, getEdgeBox, getFlowBox, getShapes, readStyles, identify, isDetailed, isWindowed,
            keep, onMounted
        } = drawing;
        return {
            svgElement, viewport, findNode, findEdge, hasNode, hasEdge, getNodeBox, getEdgeBox, getFlowBox,
            getShapes, readStyles, identify, isDetailed, isWindowed, keep, onMounted,
            exportSvg: () => exported ??= exportNativeSvg(document, { ...geometry, theme }),
            applyTheme,
            prepare,
            dispose
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
