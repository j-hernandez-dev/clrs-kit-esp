import { createNativeSvgRenderer } from "../../../frontend/src/renderer/NativeSvgRenderer.js";
import { ARROW_REACH } from "../../../frontend/src/renderer/ArrowShape.js";
import { createDiagramRenderSession } from "../../../frontend/src/renderer/DiagramRenderJob.js";
import {
    bindDiagramInteractions, highlightDiagramCoverage, highlightDiagramExecution, highlightDiagramLocation, highlightDiagramSearch
} from "../../../frontend/src/interaction/DiagramDomInteraction.js";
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
                let actual = path.getPointAtLength(position);
                if (position) {
                    // El vértice de la punta continúa el final de la línea.
                    const before = path.getPointAtLength(length - 0.2);
                    const step = Math.hypot(actual.x - before.x, actual.y - before.y) / ARROW_REACH;
                    actual = { x: actual.x + (actual.x - before.x) / step, y: actual.y + (actual.y - before.y) / step };
                }
                if (Math.hypot(actual.x - expected.x, actual.y - expected.y) > (position ? 0.15 : 0.05)) {
                    throw new Error("Extremo SVG fuera del puerto: " + id);
                }
            }
        }
    }
}

// Junto a una unión las zonas ampliadas se superponen. El punto exacto de una
// línea visible debe responder siempre por su propia flecha.
function checkHitAreas(view, model) {
    const { svgElement } = view;
    const document = svgElement.ownerDocument;
    const { innerWidth, innerHeight } = document.defaultView;
    let checked = 0;
    for (const { identity } of [model, ...model.subgraphs].flatMap(scope => scope.edges)) {
        const path = view.findEdge(identity.modelId);
        if (!path.classList.contains("clrs-diagram-edge-editable")) { continue; }
        const matrix = path.getScreenCTM();
        const length = path.getTotalLength();
        for (let at = 14; at < length - 14; at += 5) {
            const { x, y } = path.getPointAtLength(at).matrixTransform(matrix);
            if (x < 1 || y < 1 || x > innerWidth - 1 || y > innerHeight - 1) { continue; }
            const link = document.elementFromPoint(x, y)?.closest(".diagram-edge");
            const id = link?.getAttribute("data-clrs-identity-id") ?? link?.getAttribute("data-clrs-edge-hitbox-for");
            if (id !== identity.id) { throw new Error(`En ${identity.id} responde ${id ?? "otro elemento"}.`); }
            checked++;
        }
    }
    return checked;
}

// La hoja de estilos real, con varios estados sobre la misma figura.
function checkStates(view, diagram, node) {
    const group = view.findNode(node.id);
    const outline = group.querySelector(":scope > rect");
    const { defaultView: owner } = group.ownerDocument;
    const strokes = () => {
        // El color final, no el que tenga una transición en este instante.
        for (const animation of view.svgElement.getAnimations({ subtree: true })) { if (animation.transitionProperty) { animation.finish(); } }
        return [outline, ...group.querySelectorAll(".clrs-diagram-ring")].map(shape => {
            const { stroke, strokeWidth } = owner.getComputedStyle(shape);
            return stroke + " " + Number.parseFloat(strokeWidth);
        });
    };
    highlightDiagramSearch({ view });
    const [idle] = strokes();
    const box = JSON.stringify(outline.getBBox());
    highlightDiagramSearch({ view, matches: [node], activeNodeId: node.id });
    const [search] = strokes();
    highlightDiagramExecution({ view, diagram, resolvedNodes: [node], activeIndex: 0, status: "completed", steps: [{
        location: node.location, flow: { kind: "statement", contextId: 1 },
        presentation: { nodeId: node.id, incomingTransition: { edgeIds: [] } }
    }] });
    highlightDiagramLocation({ view, diagram, location: node.location });
    highlightDiagramCoverage({ view, diagram, coverage: { complete: true, points: [{ kind: "statement", location: node.location, hitCount: 0 }] } });
    const all = strokes();
    const badges = group.querySelectorAll(".clrs-diagram-badge").length;
    if (search === idle || all.length !== 3 || new Set([idle, search, ...all]).size !== 5 || badges !== 1 ||
        group.dataset.clrsContour !== "execution-active" || JSON.stringify(outline.getBBox()) !== box) {
        throw new Error("Los estados simultáneos no se distinguen: " + [idle, search, ...all, badges].join(" | "));
    }
    highlightDiagramExecution({ view, diagram });
    highlightDiagramLocation({ view, diagram, location: null });
    highlightDiagramCoverage({ view, diagram });
    if (strokes().join() !== search) { throw new Error("Retirar estados no restauró la búsqueda."); }
}

// Ejercitar el mismo contrato con el visor real, después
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
    });
    const options = { container, model, themeConfig: getTheme(), documentVersion: 5 };
    const ticket = { expectedDocumentVersion: 5 };
    let report;

    try {
        const stale = session.start(options);
        const current = session.start(options);
        if (await stale.ready !== null) { throw new Error("Se montó una revisión nativa obsoleta."); }
        const view = await current.ready;
        const svg = await session.exportSvg(ticket);
        const { svgElement } = view;
        const paths = svgElement.querySelectorAll(".diagram-edge").length;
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
        view.viewport.focusNode(view.getNodeBox(node.id));
        if (activated !== node || !group.classList.contains("clrs-diagram-search-active") ||
            !svgElement.querySelector(".clrs-diagram-edge-hitbox") || svg !== await session.exportSvg(ticket)) {
            throw new Error("La interacción nativa falló o modificó la captura.");
        }
        checkStates(view, model, node);
        // Cambiar de tema con la vista en uso: el mismo SVG, encuadre y estados.
        const place = () => svgElement.querySelector(".svg-pan-zoom_viewport").getAttribute("transform");
        const before = place();
        const modern = getTheme("modern");
        if (!session.applyTheme(modern)) { throw new Error("El motor nativo no repintó la vista."); }
        const { arrow, nodes } = modern.theme;
        // Una sola punta para todas las flechas, del color de cada línea.
        const tips = [...svgElement.querySelectorAll("marker > path")];
        const links = [...svgElement.querySelectorAll(".diagram-edge:not(.clrs-diagram-edge-hitbox)")];
        const repainted = await session.exportSvg(ticket);
        if (view.svgElement !== svgElement || !svgElement.isConnected || place() !== before ||
            !group.classList.contains("clrs-diagram-search-active") || group.getAttribute("fill") !== nodes.process.fill ||
            tips.length !== 1 || owner.getComputedStyle(tips[0]).fill !== "context-stroke" ||
            links.some(link => link.getAttribute("stroke") !== arrow.color)) {
            throw new Error("Cambiar de tema alteró la vista o dejó colores anteriores.");
        }
        interaction.dispose();
        // Otra escena sobre la misma vista: queda lo común y se retira el resto.
        const others = model.subgraphs.filter(other => other.id !== scope.id).flatMap(other => other.nodes);
        const pending = session.start({ ...options, model: selected }).ready;
        if (!svgElement.isConnected || view.findNode(node.id) !== group) { throw new Error("El lienzo quedó vacío al redibujar."); }
        const focused = await pending;
        if (focused !== view || !svgElement.isConnected || focused.findNode(node.id) !== group || others.length === 0 ||
            others.some(other => view.findNode(other.id)) || svgElement.querySelectorAll(".node").length !== scope.nodes.length) {
            throw new Error("Actualizar la vista nativa no conservó lo común o dejó restos de la escena anterior.");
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
        const chain = service.buildFromSource("si a\n    x = 1\nsino si b\n    x = 2\nsino si c\n    x = 3\n" +
            "sino\n    x = 4\nmientras x\n    x = FALSO").value.diagram;
        let hits = 0;
        for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
            const drawn = await session.start({ ...options, model: chain, connectionStyle }).ready;
            const bound = bindDiagramInteractions({ view: drawn, diagram: chain, onEntitySelect() {} });
            drawn.viewport.fitAll();
            hits += checkHitAreas(drawn, chain);
            bound.dispose();
        }
        const long = await session.start({ ...options, model: example("labels") }).ready;
        if (!long.svgElement.querySelector("text tspan + tspan")) {
            throw new Error("No se distribuyó el texto largo en varios renglones.");
        }
        report = { svg, focusedSvg, repainted, paths, runs, hits };
    } finally {
        session.dispose();
    }

    if (container.querySelector("svg")) { throw new Error("La vista nativa no se liberó."); }
    return report;
}
