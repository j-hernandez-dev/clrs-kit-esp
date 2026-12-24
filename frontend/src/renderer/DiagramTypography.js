import { createDiagramLabelMeasurer } from "../scene/DiagramLabelMetrics.js";

// La misma declaración CSS se aplica al lienzo y al texto del diagrama.
// No leer medidas de un SVG ya escalado ni interpretar variables CSS a mano.
function readFont(container) {
    const style = container.ownerDocument.defaultView.getComputedStyle(container);
    const fontSize = Number.parseFloat(style.fontSize);
    return {
        fontFamily: style.fontFamily,
        fontWeight: style.fontWeight,
        fontSize,
        lineHeight: Number.parseFloat(style.lineHeight) || fontSize * 1.5
    };
}

export function portableFontFamily(value) {
    const family = String(value ?? "").replace(/[{};<>]/g, "").trim();
    const fallback = 'Consolas,"Courier New",monospace';
    return family ? family + "," + fallback : fallback;
}

function sameFont(a, b) {
    return a.fontFamily === b.fontFamily && a.fontSize === b.fontSize &&
        a.fontWeight === b.fontWeight && a.lineHeight === b.lineHeight;
}

// Una fuente tardía no debe mantener pendiente el trabajo que acaba de
// sustituirse. Tampoco dejamos un listener en cada render completado.
async function waitForFonts(ready, signal) {
    if (!ready || signal.aborted) { return; }
    const cancelled = Promise.withResolvers();
    signal.addEventListener("abort", cancelled.resolve, { once: true });
    try {
        await Promise.race([ready, cancelled.promise]);
    } finally {
        signal.removeEventListener("abort", cancelled.resolve);
    }
}

// Se crea sólo si el motor solicita las cajas. Una sesión mantiene a lo
// sumo un contexto de medición, nunca un elemento por rótulo.
export function createDiagramTypography() {
    let current;
    async function measure(scene, container, signal) {
        const document = container.ownerDocument;
        const ready = document.fonts?.ready;
        await waitForFonts(ready, signal);
        if (signal.aborted) { return null; }

        const font = readFont(container);
        if (current?.document !== document || ready !== current.ready || !sameFont(current.font, font)) {
            const context = document.createElement("canvas").getContext("2d");
            if (!context) { throw new Error("No se pudo medir el texto del diagrama."); }
            context.font = `${font.fontWeight} ${font.fontSize}px ${font.fontFamily}`;
            context.textAlign = "left";
            context.textBaseline = "alphabetic";
            const measureLabels = createDiagramLabelMeasurer({
                font, measureText: text => context.measureText(text)
            });
            current = { document, ready, font, measureLabels };
        }
        return current.measureLabels(scene);
    }

    return { measure, dispose() { current = null; } };
}

/** VS Code cambia atributos del documento al cambiar de tema o de fuente. Un
 * color sólo obliga a repintar; una fuente, a medir de nuevo. */
export function observeDiagramAppearance(container, { onColors, onFont }) {
    const document = container.ownerDocument;
    const Observer = document.defaultView?.MutationObserver;
    let previous = readFont(container);
    const observer = Observer && new Observer(() => {
        const next = readFont(container);
        onColors();
        if (!sameFont(previous, next)) { onFont(); }
        previous = next;
    });
    const options = { attributes: true, attributeFilter: ["class", "style"] };
    observer?.observe(document.documentElement, options);
    if (document.body) { observer?.observe(document.body, options); }
    document.fonts?.addEventListener("loadingdone", onFont);
    document.fonts?.addEventListener("loadingerror", onFont);
    return () => {
        observer?.disconnect();
        document.fonts?.removeEventListener("loadingdone", onFont);
        document.fonts?.removeEventListener("loadingerror", onFont);
    };
}
