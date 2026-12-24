import { createElkLayout } from "../../../frontend/src/layout/ElkLayout.js";
import { createNativeSvgRenderer } from "../../../frontend/src/renderer/NativeSvgRenderer.js";
import { createDiagramRenderSession } from "../../../frontend/src/renderer/DiagramRenderJob.js";
import { bindDiagramInteractions, highlightDiagramSearch } from "../../../frontend/src/interaction/DiagramDomInteraction.js";
import { getAvailableThemes, getTheme } from "../../../frontend/src/themes/ThemeManager.js";
import { DiagramService } from "../../../frontend/src/services/DiagramService.js";
import { diagramPerformanceCorpus } from "../diagram-performance-corpus.v1.js";

function checkDrawing(view, scene, layout, figures) {
    const { svgElement } = view;
    if (svgElement.querySelector("foreignObject, image, script, a, style")) {
        throw new Error("El SVG nativo contiene elementos ajenos al dibujo.");
    }
    for (const [i, group] of scene.groups.entries()) {
        const frame = layout.groups[i];
        for (const node of group.nodes) {
            const element = view.findNode(node.id);
            const figure = figures.byId[node.id];
            const outline = element.firstElementChild.getBBox();
            const text = element.querySelector("text");
            if (Math.abs(outline.width - figure.width) > 0.01 || Math.abs(outline.height - figure.height) > 0.01 ||
                (text?.textContent ?? "") !== node.label.text) {
                throw new Error("La figura nativa no corresponde a " + node.id);
            }
            if (text) {
                const ink = text.getBBox();
                const { x, y, width, height } = figure.labelBox;
                if (ink.x < x - 1 || ink.x + ink.width > x + width + 1 ||
                    ink.y < y - 1 || ink.y + ink.height > y + height + 1) {
                    throw new Error("Texto nativo fuera de su caja: " + node.label.text);
                }
            }
        }
        for (const { id, points } of frame.edges) {
            const path = view.findEdge(id);
            const length = path.getTotalLength();
            if (!path.hasAttribute("marker-end") || !(length > 0)) { throw new Error("Flecha inválida: " + id); }
            for (const [position, expected] of [[0, points[0]], [length, points.at(-1)]]) {
                const actual = path.getPointAtLength(position);
                if (Math.hypot(actual.x - expected.x, actual.y - expected.y) > 0.05) {
                    throw new Error("Extremo SVG fuera del puerto: " + id);
                }
            }
        }
    }
}

// Ejercitar el mismo contrato con el worker y el visor reales, después
// de soltar la referencia. Ninguna sesión comparte dibujos o marcadores.
export async function checkNativeSvg(container, model, selected) {
    const renderer = createNativeSvgRenderer();
    const session = createDiagramRenderSession({
        async render(request) {
            const view = await renderer.render(request);
            if (!view) { return null; }
            try {
                const [layout, figures] = await Promise.all([request.resolveLayout(), request.measureFigures()]);
                checkDrawing(view, request.scene, layout, figures);
                return view;
            } catch (error) {
                view.dispose();
                throw error;
            }
        }
    }, createElkLayout());
    const options = { container, model, themeConfig: getTheme(), documentVersion: 5 };
    const ticket = { expectedDocumentVersion: 5 };
    try {
        const stale = session.start(options);
        const current = session.start(options);
        if (await stale.ready !== null) { throw new Error("Se montó una revisión nativa obsoleta."); }
        const view = await current.ready;
        const svg = await session.exportSvg(ticket);
        const { svgElement } = view;
        const paths = svgElement.querySelectorAll(".flowchart-link").length;
        let activated;
        const interaction = bindDiagramInteractions({
            view, diagram: model, onEntitySelect: node => { activated = node; }
        });
        const scope = selected.subgraphs[0];
        const node = scope.nodes.find(n => n.type === "process");
        const group = view.findNode(node.id);
        const owner = container.ownerDocument.defaultView;
        group.dispatchEvent(new owner.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        highlightDiagramSearch({ view, matches: [node], activeNodeId: node.id });
        view.viewport.fitAll();
        view.viewport.focusNode(group);
        if (activated !== node || !group.classList.contains("clrs-diagram-search-active") ||
            !svgElement.querySelector(".clrs-diagram-edge-hitbox") || svg !== await session.exportSvg(ticket)) {
            throw new Error("La interacción nativa falló o modificó la captura.");
        }
        interaction.dispose();
        const focused = await session.start({ ...options, model: selected }).ready;
        if (view.findNode(node.id) || svgElement.isConnected || !focused.findNode(node.id)) {
            throw new Error("Sustituir la vista nativa no liberó sus índices o elementos.");
        }
        const focusedSvg = await session.exportSvg(ticket);

        const service = new DiagramService();
        const example = id => service.buildFromSource(diagramPerformanceCorpus.find(c => c.id === id).source).value.diagram;
        const catalog = example("catalog");
        let runs = 0;
        const themes = getAvailableThemes();
        for (const direction of ["TB", "LR"]) {
            for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
                const themeConfig = getTheme(themes[runs++].id);
                await session.start({ ...options, model: catalog, direction, connectionStyle, themeConfig }).ready;
            }
        }
        const long = await session.start({ ...options, model: example("labels") }).ready;
        if (!long.svgElement.querySelector("text tspan + tspan")) {
            throw new Error("No se distribuyó el texto largo en varios renglones.");
        }
        return { svg, focusedSvg, paths, runs };
    } finally {
        session.dispose();
        if (container.querySelector("svg")) { throw new Error("La vista nativa no se liberó."); }
    }
}
