import { createPassCache } from "./PassCache.js";

// Cajas de texto en píxeles CSS, antes del zoom y de la geometría de las figuras.
const LABEL_WRAP_WIDTH = 640;
const MINIMUM_LABEL_COLUMNS = 12;
const UNIFORM_TYPES = new Set(["process", "call", "start", "return", "preparation", "read", "write", "structure"]);
// Espacio a cada lado de la línea que separa dos compartimentos. El del nombre es más bajo.
const SECTION_GAP = 8;
export const NAME_GAP = 4;
const MAX_ENTRIES = 1024;
const MAX_CHARACTERS = 65536;

function hasMinimumLabelWidth(type) {
    return UNIFORM_TYPES.has(type);
}

// Al centrar texto el avance no siempre contiene toda la tinta (p. ej. cursivas).
function centeredWidth({ width, actualBoundingBoxLeft = 0, actualBoundingBoxRight = width }) {
    const result = Math.max(width, width + 2 * actualBoundingBoxLeft, 2 * actualBoundingBoxRight - width);
    if (!Number.isFinite(result) || width < 0) { throw new RangeError("Ancho de texto inválido."); }
    return result;
}

// Para cadenas extensas buscamos por grafemas y acotamos la búsqueda al tramo
// actual: nunca se mide de nuevo todo el sufijo en cada salto de línea.
function wrap(text, segmenter, maxWidth, measureText, emit) {
    if (text.length <= 1024) {
        const metrics = measureText(text);
        if (centeredWidth(metrics) <= maxWidth || !text) {
            emit(text, metrics);
            return;
        }
    }
    const offsets = [0];
    for (const { index, segment } of segmenter.segment(text)) {
        offsets.push(index + segment.length);
    }
    const last = offsets.length - 1;
    let start = 0;
    while (start < last) {
        const part = end => text.slice(offsets[start], offsets[end]);
        const fits = end => centeredWidth(measureText(part(end))) <= maxWidth;
        // Un grafema indivisible más ancho que el límite amplía la caja.
        let low = start + 1;
        let high = Math.min(start + 64, last);
        while (fits(high)) {
            low = high;
            if (high === last) { break; }
            high = Math.min(last, start + 2 * (high - start));
        }
        while (low + 1 < high) {
            const middle = Math.floor((low + high) / 2);
            if (fits(middle)) { low = middle; }
            else { high = middle; }
        }
        // Preferir espacios sin descartarlos. Un identificador sin separador
        // también puede partirse, pero nunca entre marcas de un grafema.
        if (low < last) {
            for (let i = low; i > start + 1; i--) {
                const previous = text[offsets[i - 1]];
                if (previous === " " || previous === "\t") { low = i; break; }
            }
        }
        emit(part(low));
        start = low;
    }
}

/**
 * Una instancia por tipografía efectiva. El puerto measureText devuelve
 * métricas de avance y tinta; la escena y el resultado no contienen DOM.
 * Cada línea se centra por su avance en la caja, usando baseline desde arriba. En una
 * etiqueta con compartimentos sólo se centra el primero: las líneas de los demás llevan
 * `isStart`, y `dividers` son las ordenadas de las líneas que los separan.
 */
export function createDiagramLabelMeasurer({ font, measureText, maxWidth = LABEL_WRAP_WIDTH }) {
    if (![font.fontSize, font.lineHeight, maxWidth].every(n => Number.isFinite(n) && n > 0)) {
        throw new RangeError("Dimensiones tipográficas inválidas.");
    }
    const typography = Object.freeze({ ...font });
    const segmenter = new Intl.Segmenter("es", { granularity: "grapheme" });
    const cache = createPassCache({ maxEntries: MAX_ENTRIES, maxWeight: MAX_CHARACTERS });
    const minimum = Math.max(96, centeredWidth(measureText("0".repeat(MINIMUM_LABEL_COLUMNS))));
    const reference = measureText("Ágj");
    const ascent = reference.fontBoundingBoxAscent ?? reference.actualBoundingBoxAscent ?? typography.fontSize;
    const descent = reference.fontBoundingBoxDescent ?? reference.actualBoundingBoxDescent ?? 0;

    function layout({ text, sections = null }) {
        const key = sections ? `${sections.join()}\n${text}` : text;
        const cached = cache.get(key);
        if (cached) { return cached; }
        let width = 0;
        let height = 0;
        const lines = [];
        const dividers = [];
        let isStart = false;
        function addLine(part, result = measureText(part)) {
            const ink = centeredWidth(result);
            const top = Math.max(ascent, result.actualBoundingBoxAscent ?? 0);
            const bottom = Math.max(descent, result.actualBoundingBoxDescent ?? 0);
            const step = Math.max(typography.lineHeight, top + bottom);
            if (!Number.isFinite(step)) { throw new RangeError("Altura de texto inválida."); }
            const baseline = height + (step + top - bottom) / 2;
            lines.push(Object.freeze({ text: part, width: ink, advance: result.width, baseline, ...(isStart && { isStart }) }));
            width = Math.max(width, ink);
            height += step;
        }

        // Una fusión sin texto no reserva una línea. En una etiqueta no
        // vacía sí se respetan los renglones vacíos, incluido el último.
        if (text !== "") {
            const paragraphs = text.split(/\r\n?|\n/u);
            for (const count of sections ?? [paragraphs.length]) {
                if (lines.length) {
                    const above = isStart ? SECTION_GAP : NAME_GAP;
                    dividers.push(height + above);
                    height += above + SECTION_GAP;
                    isStart = true;
                }
                for (const paragraph of paragraphs.splice(0, count)) { wrap(paragraph, segmenter, maxWidth, measureText, addLine); }
            }
        }
        const box = Object.freeze({ width, height, lines: Object.freeze(lines), ...(sections && { dividers: Object.freeze(dividers) }) });
        if (text.length <= MAX_CHARACTERS) { cache.set(key, box, key.length); }
        return box;
    }

    return function measureLabels(scene) {
        cache.beginPass();
        const byId = {};
        function collect(label, type) {
            if (!label) { return; }
            const box = layout(label);
            byId[label.id] = hasMinimumLabelWidth(type) && box.width < minimum
                ? Object.freeze({ ...box, width: minimum })
                : box;
        }
        for (const group of scene.groups) {
            collect(group.title);
            for (const node of group.nodes) { collect(node.label, node.type); }
            for (const edge of group.edges) { collect(edge.label); }
        }
        return Object.freeze({ font: typography, maxWidth, byId: Object.freeze(byId) });
    };
}
