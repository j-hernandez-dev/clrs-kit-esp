import mermaid from "mermaid";
import { initializePanZoom } from "./DiagramPanZoom.js";
import { generateMermaidDefinition } from "../builders/DiagramGenerator.js";
import { captureExportSource, exportSvg } from "./SvgExporter.js";
import { styleDiagramSvg } from "./DiagramSvgStyler.js";
import { initializeMermaid } from "./MermaidInitializer.js";
import { indexMermaidElements } from "./MermaidElements.js";
import { parseDiagramSvgPreview } from "./DiagramSvgPreview.js";

export function createMermaidRenderer({ generate = generateMermaidDefinition, api = mermaid } = {}) {
    return Object.freeze({ render: request => renderMermaid(request, generate, api) });
}

async function renderMermaid({ scene, container, themeConfig, signal }, generate, api) {
    const { direction, connectionStyle } = scene;
    const diagram = generate({ scene, theme: themeConfig.theme });
    const id = `diagram-${crypto.randomUUID()}`;
    container.replaceChildren();
    container.classList.add("rendering");
    const clearLoading = () => container.classList.remove("rendering");
    signal.addEventListener("abort", clearLoading, { once: true });

    let svgElement;
    let viewport;
    try {
        await container.ownerDocument?.fonts?.ready;
        if (signal.aborted) { return null; }
        await waitForTransition(signal);
        if (signal.aborted) { return null; }

        // Mermaid es un singleton: configurar justo antes de cada render.
        initializeMermaid(themeConfig, { connectionStyle, direction });
        const { svg } = await api.render(id, diagram);
        if (signal.aborted) { return null; }
        svgElement = parseDiagramSvgPreview(container.ownerDocument, svg, id);
        if (!svgElement) { throw new Error("SVG de diagrama no válido."); }
        container.replaceChildren(svgElement);
        styleDiagramSvg(svgElement, themeConfig);
        const snapshot = captureExportSource({
            diagram, themeConfig, connectionStyle, direction, svgElement,
            presentation: readDiagramPresentation(svgElement)
        });
        const elements = indexMermaidElements(svgElement);
        viewport = initializePanZoom(svgElement);
        const owner = container.ownerDocument.defaultView;
        const frame = owner.requestAnimationFrame(clearLoading);
        const fit = setTimeout(() => viewport.fitReadable(), 50);

        return {
            ...elements,
            viewport,
            exportSvg: () => exportSvg(snapshot, { mermaidApi: api, initialize: initializeMermaid }),
            dispose() {
                owner.cancelAnimationFrame(frame);
                clearTimeout(fit);
                viewport.dispose();
                svgElement.remove();
            }
        };
    } catch (error) {
        if (!signal.aborted) { clearLoading(); }
        viewport?.dispose();
        svgElement?.remove();
        throw error;
    }
}

function waitForTransition(signal) {
    return new Promise(resolve => {
        function finish() {
            clearTimeout(timer);
            signal.removeEventListener("abort", finish);
            resolve();
        }
        const timer = setTimeout(finish, 300);
        signal.addEventListener("abort", finish, { once: true });
    });
}

function readDiagramPresentation(
    svgElement
) {

    const document =
        svgElement?.ownerDocument;
    const view =
        document?.defaultView;
    const label =
        svgElement?.querySelector(
            ".nodeLabel"
        );
    const labelStyle =
        label && view
            ? view.getComputedStyle(label)
            : null;
    const svgStyle =
        view
            ? view.getComputedStyle(
                svgElement
            )
            : null;

    return {
        fontFamily:
            labelStyle?.fontFamily ||
            svgStyle?.fontFamily ||
            null,
        fontSize:
            labelStyle?.fontSize ||
            svgStyle?.fontSize ||
            null,
        fontWeight:
            labelStyle?.fontWeight ||
            svgStyle?.fontWeight ||
            null
    };

}
