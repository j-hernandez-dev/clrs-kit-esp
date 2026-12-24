// Instrumentación exclusiva de la página de ensayo. No forma parte del Webview publicado.
// Cada motor tiene su propia entrada (probe-*.mjs): una página nunca carga los dos.
import "../../frontend/src/controls.css";
import "../../frontend/src/style.css";
import { getDiagramNodes, getDiagramEdges, createDefaultDiagram } from "../../src/api/shared/visualization.js";
import { decodeVisualizationMessage } from "../../src/api/shared/webview.js";
import { DiagramModelStore } from "../../frontend/src/state/DiagramModelStore.js";
import { getTheme } from "../../frontend/src/themes/ThemeManager.js";
import { createDiagramRenderSession } from "../../frontend/src/renderer/DiagramRenderJob.js";
import { createDiagramMinimap } from "../../frontend/src/navigation/DiagramMinimap.js";
import { searchDiagramNodes } from "../../frontend/src/navigation/DiagramNavigation.js";
import {
    bindDiagramInteractions, highlightDiagramExecution, highlightDiagramSearch
} from "../../frontend/src/interaction/DiagramDomInteraction.js";

const container = document.querySelector(".diagram-canvas");
const map = document.querySelector(".diagram-minimap");
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const now = () => performance.now();
const themeConfig = getTheme();
let release;

function requireSample(condition, description) {
    if (!condition) { throw new Error(description); }
}

// No se calcula un camino artificial en las bifurcaciones. En el perfil lineal se
// conoce la traza completa y se ejercita la proyección normal de todas las aristas.
function playback(view, diagram, nodes, edges) {
    const steps = nodes.map((node, i) => ({
        presentation: {
            nodeId: node.id,
            incomingTransition: { edgeIds: i === 0 ? [] : [edges[i - 1].identity.modelId] }
        }
    }));
    const options = { view, diagram, steps, resolvedNodes: nodes, status: "completed" };
    highlightDiagramExecution({ ...options, activeIndex: nodes.length - 2 });
    const start = now();
    const active = highlightDiagramExecution({ ...options, activeIndex: nodes.length - 1 });
    const time = now() - start;
    requireSample(active === nodes.at(-1), "No se alcanzó Fin");
    return time;
}

async function run(engine, { packet, linear, direction, connectionStyle, expectedUnits }) {
    requireSample(!release, "Muestra anterior sin liberar");
    const times = {};
    const start = now();
    const store = new DiagramModelStore({ defaultDiagramFactory: createDefaultDiagram });
    const message = decodeVisualizationMessage("diagram", "host_to_webview", packet);
    const { model } = store.acceptProjection(message);
    const decoded = now();
    times.decodeMs = decoded - start;
    const nodes = getDiagramNodes(model);
    const edges = getDiagramEdges(model);

    let renderStart, bindings, minimap;
    const { renderer, layoutEngine, phases } = engine.start({
        times, now, expectedUnits, renderStart: () => renderStart
    });
    const session = createDiagramRenderSession(renderer, layoutEngine);
    release = () => {
        minimap?.dispose();
        bindings?.dispose();
        session.dispose();
        release = null;
    };
    renderStart = now();
    let view;
    try {
        view = await session.start({
            model, container, themeConfig, direction, connectionStyle, documentVersion: 1
        }).ready;
    } catch (error) {
        const status = engine.rejection(error);
        if (status) { return { status, times }; }
        throw error;
    }
    const mounted = now();
    requireSample(view && phases.engineEnd, "No se produjo SVG");
    const { svgElement, viewport } = view;
    times.mountMs = mounted - phases.engineEnd;
    const status = engine.warning(svgElement, nodes.length);
    if (status) { return { status, times }; }
    const bindingStart = now();
    bindings = bindDiagramInteractions({ view, diagram: model, onEntitySelect() {} });
    const bound = now();
    minimap = createDiagramMinimap({ container: map, svgElement, viewport });
    const ready = now();
    times.bindMs = bound - bindingStart;
    times.minimapMs = ready - bound;
    // El primer callback precede al pintado. El segundo acota una oportunidad
    // de presentación, no el final de la transición CSS ni el tiempo de GPU.
    await frame();
    await frame();
    times.frameMs = now() - ready;
    times.renderMs = now() - renderStart;
    // Fuera de la medición: no confundir una salida parcial con un caso rápido.
    requireSample(svgElement.querySelectorAll(".node").length === nodes.length &&
        nodes.every(node => view.findNode(node.id)), "Faltan figuras o existen figuras extra");
    requireSample(edges.every(edge => view.findEdge(edge.identity.modelId)), "Faltan conexiones");
    await new Promise(resolve => setTimeout(resolve, 60)); // esperar fitReadable (50 ms)
    await frame();

    const searchStart = now();
    const matches = searchDiagramNodes(model, "a");
    highlightDiagramSearch({ view, matches, activeNodeId: matches[0]?.id });
    times.searchMs = now() - searchStart;
    const centerStart = now();
    const centered = viewport.focusNode(view.findNode(nodes.at(-1).id));
    times.centerMs = now() - centerStart;
    requireSample(centered, "Sin enfoque en el último nodo");
    await frame();
    await frame();
    times.interactionFrameMs = now() - searchStart;

    if (linear) {
        times.stepMs = playback(view, model, nodes, edges);
    }
    const exportStart = now();
    const svg = await session.exportSvg({ expectedDocumentVersion: 1 });
    times.exportMs = now() - exportStart;
    requireSample(!/<foreignObject\b|svg-pan-zoom_viewport|clrs-diagram-execution-active/iu.test(svg),
        "La exportación contiene elementos de la vista");
    times.svgUnits = svg.length;
    times.svgBytes = new TextEncoder().encode(svg).length;
    return {
        status: "ok", times,
        matches: matches.length,
        domElements: svgElement.querySelectorAll("*").length + 1
    };
}

export function installDiagramProbe(engine) {
    globalThis.diagramProbe = {
        run: options => run(engine, options),
        async dispose() {
            release?.();
            await frame();
            await frame();
        },
        startupMs: now(),
        size: [container.clientWidth, container.clientHeight],
        font: getComputedStyle(container).getPropertyValue("--ui-code-font").trim()
    };
}
