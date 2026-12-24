import { requirePort } from "../../../src/api/shared/application.js";
import { createDiagramScene } from "../scene/DiagramScene.js";
import { createDiagramFigureGeometry } from "../scene/DiagramFigureGeometry.js";
import { createDiagramPorts } from "../scene/DiagramPorts.js";
import { createDiagramTypography } from "./DiagramTypography.js";

/**
 * Una sesión por panel. render(request) recibe la escena del alcance
 * visible, no el modelo de edición ni un DSL. Debe consultar signal antes
 * de montar tras cada espera y devolver una vista SVG con viewport,
 * búsquedas por ID del modelo, exportSvg() y dispose().
 * La sesión es la única dueña de la vista publicada, incluida su captura.
 */
export function createDiagramRenderSession(renderer, layoutEngine = null) {
    requirePort(renderer, "diagramRenderer", ["render"]);
    if (layoutEngine) { requirePort(layoutEngine, "diagramLayout", ["layout", "dispose"]); }
    const typography = createDiagramTypography();
    let current = null;
    let closed = false;

    function start({ model, container, direction = model.direction, connectionStyle, themeConfig,
        documentVersion, bindingId = null, onRendered }) {
        if (closed) { throw new Error("La sesión del diagrama está cerrada."); }
        current?.dispose();
        const controller = new AbortController();
        const { signal } = controller;
        const job = { documentVersion, bindingId, view: null, dispose };
        current = job;

        function dispose() {
            if (signal.aborted) { return; }
            if (current === job) { current = null; }
            controller.abort();
            job.view?.dispose?.();
            job.view = null;
        }

        async function render() {
            try {
                const scene = createDiagramScene(model, { direction, connectionStyle });
                // Bajo demanda: un motor que ya mide internamente no paga
                // un segundo recorrido. Las fases de un trabajo comparten la promesa.
                let measurements;
                const measureLabels = () => {
                    measurements ??= typography.measure(scene, container, signal);
                    return measurements;
                };
                let figures;
                const measureFigures = () => {
                    figures ??= measureLabels().then(labels =>
                        signal.aborted || !labels ? null : createDiagramFigureGeometry(scene, labels));
                    return figures;
                };
                let ports;
                const resolvePorts = () => {
                    ports ??= measureFigures().then(geometry =>
                        signal.aborted || !geometry ? null : createDiagramPorts(scene, geometry));
                    return ports;
                };
                let layout;
                async function distribute() {
                    if (!layoutEngine) { throw new Error("No hay motor de distribución del diagrama."); }
                    const [measurements, figures, ports] = await Promise.all([
                        measureLabels(), measureFigures(), resolvePorts()
                    ]);
                    if (signal.aborted) { return null; }
                    const result = await layoutEngine.layout({ scene, measurements, figures, ports }, signal);
                    return signal.aborted ? null : result;
                }
                const resolveLayout = () => {
                    layout ??= distribute();
                    return layout;
                };
                const view = await renderer.render({
                    scene, measureLabels, measureFigures, resolvePorts, resolveLayout,
                    container, themeConfig, documentVersion, bindingId, signal
                });
                if (signal.aborted) {
                    view?.dispose();
                    return null;
                }
                job.view = view;
                requirePort(view, "diagramView", ["findNode", "findEdge", "exportSvg", "dispose"]);
                requirePort(view.viewport, "diagramViewport", [
                    "getSnapshot", "subscribe", "panToPoint", "setLeftInset", "fitAll", "centerNode", "focusNode"
                ]);
                if (!view.svgElement) {
                    throw new Error("La vista del diagrama está incompleta.");
                }
                onRendered?.(view);
                return view;
            } catch (error) {
                if (signal.aborted) { return null; }
                dispose();
                throw error;
            }
        }

        return { ready: render(), dispose };
    }

    async function exportSvg({ expectedDocumentVersion, bindingId = null }) {
        const job = current;
        if (!job?.view || job.documentVersion === undefined ||
            job.documentVersion !== expectedDocumentVersion || job.bindingId !== bindingId) {
            throw new Error("No hay un diagrama vigente para exportar.");
        }
        const svg = await job.view.exportSvg();
        if (current !== job) { throw new Error("El diagrama cambió durante la exportación."); }
        return svg;
    }

    return Object.freeze({
        start,
        exportSvg,
        dispose() {
            if (closed) { return; }
            closed = true;
            current?.dispose();
            typography.dispose();
            layoutEngine?.dispose();
        }
    });
}
