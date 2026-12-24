/* global document */
import "../../../frontend/src/controls.css";
import { checkNativeSvg } from "./native-svg-probe.js";
import "../../../frontend/src/style.css";
import { focusDiagram } from "../../../frontend/src/navigation/DiagramNavigation.js";
import { createDiagramTypography } from "../../../frontend/src/renderer/DiagramTypography.js";
import { createDiagramFigureGeometry } from "../../../frontend/src/scene/DiagramFigureGeometry.js";
import { intersectFigureOutline } from "../../../frontend/src/scene/DiagramOutline.js";
import { NODE_SHAPES } from "../../../frontend/src/scene/DiagramScene.js";
import { DiagramService } from "../../../frontend/src/services/DiagramService.js";
import { parseDiagramSvgPreview } from "../../../frontend/src/renderer/DiagramSvgPreview.js";
import { createMermaidRenderer } from "../../../frontend/src/renderer/MermaidRenderer.js";
import { createDiagramRenderSession } from "../../../frontend/src/renderer/DiagramRenderJob.js";
import { createElkLayout } from "../../../frontend/src/layout/ElkLayout.js";
import { loadElkWorker } from "../../../frontend/src/layout/ElkWorker.js";
import { createVSCodeTheme } from "../../../frontend/src/themes/presets/VSCodeTheme.js";

const literal = "A & B <img src=x> %%{init: {'securityLevel':'loose'}}%% #60; $$x$$";
const source = `CALCULAR(x)\n    si x < 3\n        retornar "${literal}"\n    retornar 0\n\nMostrar(dato)\n    escribir dato\n\nPrincipal()\n    para i = 3 bajahasta 1\n        n = i\n        mientras n > 0\n            n = n - 1\n    Mostrar(CALCULAR(1))`;
const result = document.createElement("pre");
result.id = "clrs-render-result";
document.body.append(result);

// Sólo para la sonda: el navegador decide si cada esquina de la tinta
// pertenece al relleno real. No se monta un segundo diagrama.
function checkFigures(svg, sample, scene, measurements) {
    const figures = createDiagramFigureGeometry(scene, measurements);
    const shapes = new Set();
    const point = svg.createSVGPoint();
    for (const figure of Object.values(figures.byId)) {
        const { width, height, outline, labelBox, bars } = figure;
        const element = document.createElementNS(svg.namespaceURI, outline.kind);
        if (outline.kind === "polygon") {
            element.setAttribute("points", outline.points.map(p => p.x + "," + p.y).join(" "));
        } else if (outline.kind === "circle") {
            element.setAttribute("cx", width / 2);
            element.setAttribute("cy", height / 2);
            element.setAttribute("r", outline.radius);
        } else {
            element.setAttribute("width", width);
            element.setAttribute("height", height);
            element.setAttribute("rx", outline.radius);
        }
        svg.append(element);
        const bounds = element.getBBox();
        if (Math.abs(bounds.width - width) > 0.001 || Math.abs(bounds.height - height) > 0.001) {
            throw new Error("El contorno no corresponde al tamaño de " + figure.shape);
        }
        for (const line of measurements.byId[labelBox.id].lines) {
            sample.textContent = line.text;
            sample.setAttribute("y", String(line.baseline));
            const ink = sample.getBBox();
            for (const x of [ink.x, ink.x + ink.width]) {
                point.x = width / 2 + x;
                for (const y of [ink.y, ink.y + ink.height]) {
                    point.y = labelBox.y + y;
                    if (!element.isPointInFill(point) || (bars.length && (point.x < bars[0] || point.x > bars[1]))) {
                        throw new Error("La etiqueta invade el borde de " + figure.shape);
                    }
                }
            }
        }
        // Una sonda a cada lado del contorno contrasta la intersección
        // con la geometría SVG del navegador, incluidas las esquinas.
        for (let i = 0; i < 24; i++) {
            const angle = i * Math.PI / 12;
            const { x, y, normal } = intersectFigureOutline(figure, Math.cos(angle), Math.sin(angle));
            for (const distance of [-0.5, 0.5]) {
                point.x = x + distance * normal.x;
                point.y = y + distance * normal.y;
                if (element.isPointInFill(point) !== (distance < 0)) {
                    throw new Error("Anclaje fuera del borde de " + figure.shape + " en " + i);
                }
            }
        }
        shapes.add(figure.shape);
        element.remove();
    }
    return shapes.size;
}

// Comparar la caja de lienzo con texto SVG nativo, sin usar la geometría
// de Mermaid como oráculo y bajo la política real de contenidos del Webview.
async function checkTypography(container) {
    const typography = createDiagramTypography();
    const signal = new AbortController().signal;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.id = "diagram-typography";
    const sample = document.createElementNS(ns, "text");
    sample.setAttribute("xml:space", "preserve");
    sample.setAttribute("text-anchor", "middle");
    svg.append(sample);
    container.append(svg);
    const labels = ["iiiiiiii", "WWWWWWWW", "Árbol: ¡sí!  <b> & 123", "espacios y texto ".repeat(20)];
    const nodes = labels.map((text, i) => ({
        id: "N" + i, type: "decision", shape: "diamond", label: { id: "l" + i, text }
    }));
    for (const [type, shape] of Object.entries(NODE_SHAPES)) {
        nodes.push({ id: type, type, shape, label: { id: "label:" + type, text: type === "merge" ? "" : labels[3] } });
    }
    const scene = { groups: [{ nodes, edges: [] }] };
    async function read() {
        const measurements = await typography.measure(scene, container, signal);
        const { font, byId } = measurements;
        const style = document.defaultView.getComputedStyle(sample);
        if (style.fontFamily !== font.fontFamily || style.fontWeight !== font.fontWeight ||
            Number.parseFloat(style.fontSize) !== font.fontSize) {
            throw new Error("La fuente del lienzo no coincide con SVG.");
        }
        for (const { label } of nodes) {
            const box = byId[label.id];
            if (box.lines.map(line => line.text).join("") !== label.text) {
                throw new Error("Se alteró el texto al medir.");
            }
            for (const line of box.lines) {
                sample.textContent = line.text;
                sample.setAttribute("y", String(line.baseline));
                const actual = sample.getBBox();
                if (actual.x < -box.width / 2 - 1 || actual.x + actual.width > box.width / 2 + 1 ||
                    actual.y < -1 || actual.y + actual.height > box.height + 1) {
                    throw new Error("El texto SVG rebasa la caja: " + line.text);
                }
            }
        }
        const shapes = checkFigures(svg, sample, scene, measurements);
        return { shapes, narrow: byId.l0.width, wide: byId.l1.width, rows: byId.l3.lines.length };
    }

    try {
        const style = document.documentElement.style;
        style.setProperty("--vscode-editor-font-family", "sans-serif");
        style.setProperty("--vscode-editor-font-size", "14px");
        const initial = await read();
        style.setProperty("--vscode-editor-font-weight", "700");
        style.setProperty("--vscode-editor-font-size", "24px");
        return { initial, enlarged: await read() };
    } finally {
        for (const key of ["family", "weight", "size"]) {
            document.documentElement.style.removeProperty("--vscode-editor-font-" + key);
        }
        svg.remove();
        typography.dispose();
    }
}

async function run() {
    const model = new DiagramService().buildFromSource(source);
    if (!model.ok) { throw new Error("No se construyó el modelo CLRS."); }
    const theme = createVSCodeTheme();
    const container = document.querySelector("#diagram");
    const typography = await checkTypography(container);
    const renderer = createMermaidRenderer();
    // La subclase observa mensajes y terminación sin simular el cálculo.
    const posted = Promise.withResolvers();
    const workers = [];
    class ObservedWorker extends globalThis.Worker {
        constructor(url, options) {
            super(url, options);
            this.stats = { blob: url.startsWith("blob:"), layouts: 0, stops: 0 };
            workers.push(this.stats);
        }

        postMessage(message) {
            super.postMessage(message);
            if (message.cmd === "layout") {
                this.stats.layouts++;
                posted.resolve();
            }
        }

        terminate() {
            this.stats.stops++;
            super.terminate();
        }
    }
    let layout;
    let isolated;
    const session = createDiagramRenderSession({
        async render(request) {
            // Sólo la sonda pide la distribución candidata antes de pintar la referencia.
            const result = await request.resolveLayout();
            if (request.signal.aborted) { return null; }
            if (result.groups.length !== request.scene.groups.length || result !== await request.resolveLayout()) {
                throw new Error("Distribución incompleta o duplicada.");
            }
            for (const [i, frame] of result.groups.entries()) {
                const group = request.scene.groups[i];
                if (frame.id !== group.id || frame.kind !== group.kind || !frame.titleBox ||
                    frame.titleBox.id !== group.title.id || frame.titleBox.y + frame.titleBox.height > frame.contentBox.y + 1e-6) {
                    throw new Error("El título se solapa o no corresponde al ámbito " + group.id);
                }
            }
            if (result.groups.length === 1) {
                [isolated] = result.groups;
                return renderer.render(request);
            }
            layout = result;
            // La función de la sonda tiene un retorno explícito y un No
            // directo a la unión. Comprobar el resultado con medidas reales.
            const scope = request.scene.groups.find(g => g.nodes.some(n => n.type === "merge"));
            const local = layout.groups.find(g => g.id === scope.id);
            const find = type => local.nodes[scope.nodes.findIndex(n => n.type === type)];
            const decision = find("decision");
            const join = find("merge");
            const center = box => box.x + box.width / 2;
            const bypass = local.edges.find(e => e.source === decision.id && e.target === join.id);
            if (Math.abs(center(decision) - center(join)) > 1e-5 ||
                !(bypass?.labelBox?.x > center(decision)) || join.y <= decision.y + decision.height) {
                throw new Error("El No sin cuerpo perdió su carril o su unión.");
            }
            const ports = await request.resolvePorts();
            const { byEdgeId, byNodeId } = ports;
            // Al cerrar el cuerpo de para, el No de mientras es también
            // el regreso exterior. No debe confluir con la vuelta interior.
            const loops = request.scene.groups.find(g => g.nodes.some(n => n.type === "preparation"));
            const drawn = layout.groups.find(g => g.id === loops.id);
            const backs = drawn.edges.filter(edge => ports.byId[edge.targetPort].role === "back");
            const outer = backs.find(edge => ports.byId[edge.sourcePort].role === "no");
            const inner = backs.find(edge => ports.byId[edge.sourcePort].role === "back");
            const right = edge => Math.max(...edge.points.map(p => p.x));
            if (backs.length !== 2 || !outer?.labelBox || !inner || right(outer) <= right(inner) ||
                outer.target !== loops.nodes.find(n => n.type === "preparation").id ||
                inner.target !== outer.source) {
                throw new Error("Regresos de ciclo incorrectos en el ámbito de Principal.");
            }
            for (const group of request.scene.groups) {
                for (const { id, source, target } of group.edges) {
                    if (!byNodeId[source].includes(byEdgeId[id].source) || !byNodeId[target].includes(byEdgeId[id].target)) {
                        throw new Error("Anclajes incorrectos para " + id);
                    }
                }
            }
            const { byId } = await request.measureLabels();
            if (!Object.values(byId).some(box => box.lines.map(line => line.text).join("").includes(literal))) {
                throw new Error("La escena medida perdió el texto literal.");
            }
            return renderer.render(request);
        }
    }, createElkLayout({ load: () => loadElkWorker(ObservedWorker) }));
    const options = { container, model: model.value.diagram, themeConfig: { type: "custom", theme } };
    if (workers.length) { throw new Error("Carga anticipada de ELK."); }
    const first = session.start({ ...options, direction: "LR", documentVersion: 2 });
    await Promise.race([posted.promise, first.ready.then(() => { throw new Error("No se usó el worker."); })]);
    const render = session.start({ ...options, direction: "TB", documentVersion: 3 });
    if (await first.ready !== null || workers[0].stops !== 1) {
        throw new Error("El trabajo anterior no se interrumpió al cambiar la revisión.");
    }
    const rendered = await render.ready;
    if (!rendered) { throw new Error("Mermaid no produjo la vista previa."); }
    const svg = await session.exportSvg({ expectedDocumentVersion: 3 });
    const labels = [...container.querySelectorAll(".nodeLabel")].map(label => label.textContent.trim());
    const paths = container.querySelectorAll("path.flowchart-link[marker-end]").length;
    const hasStyle = container.querySelector("svg style") != null;
    for (const scope of [model.value.diagram, ...model.value.diagram.subgraphs]) {
        if (scope.nodes.some(node => !rendered.findNode(node.id)) ||
            scope.edges.some(edge => !rendered.findEdge(edge.identity.modelId))) {
            throw new Error("La vista no conserva las identidades del modelo.");
        }
    }
    const selected = focusDiagram(model.value.diagram, "function_Principal");
    const focusedView = await session.start({ ...options, model: selected, direction: "TB", documentVersion: 4 }).ready;
    const full = layout.groups.find(group => group.id === "function_Principal");
    if (!focusedView || !full || isolated?.id !== full.id || isolated.x !== 0 || isolated.y !== 0 ||
        isolated.width !== full.width || isolated.height !== full.height ||
        selected.subgraphs[0].nodes.some(node => !focusedView.findNode(node.id)) ||
        model.value.diagram.subgraphs.some(g => g.id !== full.id && g.nodes.some(n => focusedView.findNode(n.id)))) {
        throw new Error("Aislar Principal alteró su marco o mezcló otros ámbitos.");
    }
    const focusedSvg = await session.exportSvg({ expectedDocumentVersion: 4 });
    session.dispose();
    if (container.querySelector("svg")) { throw new Error("La sesión no liberó el diagrama."); }

    const preview = parseDiagramSvgPreview(document, '<svg id="untrusted" onload="blocked()">' +
        '<a href="https://example.invalid"><text>enlace</text></a>' +
        '<style>.x{background:url(https://example.invalid)}</style>' +
        '<g style="fill:#00f"><foreignObject><div><span>Texto</span><img src="x"></div></foreignObject></g>' +
        '</svg>', "untrusted");
    const elkEdges = layout.groups.reduce((sum, group) => sum + group.edges.length, 0);
    const native = await checkNativeSvg(container, model.value.diagram, selected);
    return { native, typography, labels, literal, paths, elkEdges, workers, scopes: layout.groups.length, svg, focusedSvg, preview: preview?.outerHTML, hasStyle };
}

void run().then(value => { result.dataset.output = encodeURIComponent(JSON.stringify(value)); }, error => {
    result.dataset.output = encodeURIComponent(JSON.stringify({ error: error.message }));
});
