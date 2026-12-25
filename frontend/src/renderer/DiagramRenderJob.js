import { requirePort } from "../../../src/api/shared/application.js";
import { replaceInvalidXmlCharacters } from "../../../src/api/shared/webview.js";
import { createDiagramScene } from "../scene/DiagramScene.js";
import { createDiagramFigureGeometry } from "../scene/DiagramFigureGeometry.js";
import { createDiagramPorts } from "../scene/DiagramPorts.js";
import { createDiagramLayout } from "../layout/DiagramLayout.js";
import { createDiagramTypography } from "./DiagramTypography.js";

// Con más figuras cada fase ocupa decenas de milisegundos.
const LARGE_SCENE = 400;

/** Deja paso a lo que espera, como una pulsación o un fotograma. */
function nextTask() {
    return globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise(resolve => { setTimeout(resolve); });
}

// Todo lo que el panel usa de una vista. Una figura puede no estar montada.
const VIEW = ["findNode", "findEdge", "hasNode", "hasEdge", "getNodeBox", "getEdgeBox", "getFlowBox", "getShapes", "readStyles", "identify",
    "isDetailed", "isWindowed", "keep", "onMounted", "prepare", "applyTheme", "exportSvg", "dispose"];
const VIEWPORT = ["getSnapshot", "subscribe", "panToPoint", "setInsets", "fitAll", "fitReadable", "showNode", "showFlow", "centerNode", "focusNode",
    "captureFrame", "restoreFrame"];

function requireView(view) {
    requirePort(view, "diagramView", VIEW);
    requirePort(view.viewport, "diagramViewport", VIEWPORT);
    if (!view.svgElement) { throw new Error("La vista del diagrama está incompleta."); }
}

/**
 * Una sesión por panel. render(request) recibe la escena del alcance visible, no
 * el modelo de edición. Debe consultar signal antes de montar tras cada espera y
 * devolver una vista SVG. applyTheme() cambia sus colores sin otro trabajo.
 *
 * prepare(request) usa la misma vista para la revisión siguiente: se sigue viendo
 * mientras se calcula y devuelve la función que muestra el resultado.
 *
 * La sesión es la única dueña de la vista publicada, incluida su captura. Avisa
 * con onRetiring(view, kept) antes de cambiarla (kept) o de retirarla.
 */
export function createDiagramRenderSession(renderer) {
    requirePort(renderer, "diagramRenderer", ["render"]);
    const typography = createDiagramTypography();
    let current = null;
    // Lo que se ve: del trabajo vigente o, mientras se calcula, del anterior.
    let mounted = null;
    let closed = false;

    function retire() {
        const previous = mounted;
        mounted = null;
        previous?.onRetiring?.(previous.view, false);
        previous?.view.dispose();
    }

    function start({ model, container, direction = model.direction, connectionStyle, themeConfig,
        documentVersion, bindingId = null, onRendered, onRepainted, onRetiring }) {
        if (closed) { throw new Error("La sesión del diagrama está cerrada."); }
        current?.cancel();
        if (mounted?.container !== container) { retire(); }
        const controller = new AbortController();
        const { signal } = controller;
        const replaced = Promise.withResolvers();
        const job = { documentVersion, bindingId, themeConfig, onRepainted, view: null, replaced: replaced.promise, cancel };
        current = job;

        // Lo que se ve queda para el trabajo que lo sustituye.
        function cancel() {
            if (signal.aborted) { return; }
            if (current === job) { current = null; }
            controller.abort();
            replaced.resolve();
            job.view = null;
        }

        function dispose() {
            if (signal.aborted) { return; }
            cancel();
            retire();
        }

        function publish(view) {
            job.view = view;
            mounted = { view, container, onRetiring };
            onRendered?.(view);
            return view;
        }

        // El dibujo anterior no cambia hasta que el nuevo está listo entero. A
        // partir de ahí todo ocurre en la misma tarea: nadie ve uno intermedio.
        async function update(request) {
            const { view, onRetiring } = mounted;
            const show = await view.prepare(request);
            if (signal.aborted) { return null; }
            onRetiring?.(view, true);
            show();
            return publish(view);
        }

        async function mount(request) {
            const view = await renderer.render(request);
            if (signal.aborted) {
                view?.dispose();
                return null;
            }
            try { requireView(view); }
            catch (error) {
                view?.dispose?.();
                throw error;
            }
            return publish(view);
        }

        async function render() {
            try {
                const scene = createDiagramScene(model, { direction, connectionStyle });
                const large = scene.groups.reduce((sum, { nodes }) => sum + nodes.length, 0) > LARGE_SCENE;
                // Entre dos fases. El dibujo anterior sigue a la vista, y un
                // trabajo sustituido entretanto no hace las siguientes.
                const breathe = async value => {
                    if (large) { await nextTask(); }
                    return signal.aborted ? null : value;
                };
                // Las fases de un trabajo comparten la promesa: cada una se calcula
                // una vez, cuando alguien la pide.
                let measurements;
                const measureLabels = () => {
                    measurements ??= typography.measure(scene, container, signal);
                    return measurements;
                };
                let figures;
                const measureFigures = () => {
                    figures ??= measureLabels().then(labels => labels && breathe(labels)).then(labels =>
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
                    const [measurements, figures, ports] = await Promise.all([
                        measureLabels(), measureFigures(), resolvePorts()
                    ]);
                    await breathe();
                    return signal.aborted ? null : createDiagramLayout({ scene, measurements, figures, ports });
                }
                const resolveLayout = () => {
                    layout ??= distribute();
                    return layout;
                };
                return await (mounted ? update : mount)({
                    scene, measureLabels, measureFigures, resolvePorts, resolveLayout, breathe,
                    container, themeConfig, documentVersion, bindingId, signal
                });
            } catch (error) {
                if (signal.aborted) { return null; }
                dispose();
                throw error;
            }
        }

        job.ready = render();
        return { ready: job.ready, dispose };
    }

    async function exportSvg({ expectedDocumentVersion, bindingId = null }) {
        const isCurrent = job => job && job.documentVersion !== undefined &&
            job.documentVersion === expectedDocumentVersion && job.bindingId === bindingId;
        let job = current;
        // Si la revisión pedida todavía se está dibujando se espera a ese dibujo,
        // o al que lo sustituya. El Host descarta la solicitud si tarda demasiado.
        while (isCurrent(job) && !job.view) {
            // Un dibujo sustituido puede no llegar a responder.
            await Promise.race([job.ready, job.replaced]);
            if (current === job && !job.view) { break; }
            job = current;
        }
        if (!isCurrent(job) || !job.view) { throw new Error("No hay un diagrama vigente para exportar."); }
        const svg = await job.view.exportSvg();
        if (current !== job || !isCurrent(job)) { throw new Error("El diagrama cambió durante la exportación."); }
        return replaceInvalidXmlCharacters(svg);
    }

    /** El mismo dibujo vale para otra revisión; undefined si no la representa. */
    function setDocumentVersion(documentVersion) {
        if (current) { current.documentVersion = documentVersion; }
    }

    /** true si la vista ya tiene o acaba de recibir esos colores. false si hay
     * que iniciar otro trabajo: aún no hay vista o el tema no es válido. */
    function applyTheme(themeConfig) {
        const job = current;
        if (job?.themeConfig === themeConfig) { return true; }
        if (!job?.view) { return false; }
        try { job.view.applyTheme(themeConfig); }
        catch { return false; }
        job.themeConfig = themeConfig;
        job.onRepainted?.(job.view);
        return true;
    }

    return Object.freeze({
        start,
        setDocumentVersion,
        applyTheme,
        exportSvg,
        /** Deja el lienzo vacío: ya no hay modelo o se cierra el panel. */
        clear() {
            current?.cancel();
            retire();
        },
        dispose() {
            if (closed) { return; }
            closed = true;
            current?.cancel();
            retire();
            typography.dispose();
        }
    });
}
