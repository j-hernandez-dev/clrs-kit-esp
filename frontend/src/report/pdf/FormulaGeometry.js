/* global document, getComputedStyle, NodeFilter */
import { parseSvgPath } from "./SvgPath.js";

/** Tamaño al que se miden las fórmulas: grande, para que no pese el redondeo. */
const MEASURE_SIZE = 100;
const INVISIBLE = /[\s\u200B\u2060]/u;

/**
 * Lee de KaTeX dónde queda cada glifo, raya y trazo de una fórmula, para
 * dibujarla en el PDF como vectores. Las medidas están en unidades del tamaño
 * de la fórmula, con el origen en la línea base.
 *
 * Una fórmula es una lista de partes: KaTeX admite un salto de línea entre
 * cada una y la siguiente.
 *
 * @param {(latex: string) => string|null} render HTML de KaTeX.
 * @param {string} latex
 */
export function measureFormula(render, latex) {
    const html = render(latex);
    if (html == null) { return null; }

    const host = document.createElement("div");
    // Mediante el CSSOM: la CSP no admite hojas de estilo en línea.
    Object.assign(host.style, {
        position: "absolute", left: "0", top: "0", visibility: "hidden", pointerEvents: "none",
        fontSize: `${MEASURE_SIZE}px`, whiteSpace: "nowrap", width: "max-content"
    });
    host.innerHTML = html;
    document.body.append(host);

    try {
        const root = host.querySelector(".katex-html");
        if (root == null || host.querySelector(".katex-error") != null) { return null; }

        const scale = 1 / Number.parseFloat(getComputedStyle(root).fontSize);
        const baseline = baselineAt(root.firstChild);
        const parts = [...root.querySelectorAll(":scope > .base")].map(base => readPart(base, baseline, scale));

        return parts.length === 0 ? null : parts;
    } finally {
        host.remove();
    }
}

function readPart(base, baseline, scale) {
    const bounds = base.getBoundingClientRect();
    const strut = (base.querySelector(":scope > .strut") ?? base).getBoundingClientRect();
    const horizontal = value => (value - bounds.left) * scale;
    const vertical = value => (value - baseline) * scale;
    const area = box => ({
        x: horizontal(box.left), y: vertical(box.top), width: box.width * scale, height: box.height * scale
    });

    return {
        width: bounds.width * scale,
        ascent: (baseline - strut.top) * scale,
        descent: Math.max(0, (strut.bottom - baseline) * scale),
        glyphs: readGlyphs(base, horizontal, vertical, scale),
        rules: [...base.querySelectorAll(".frac-line")].map(line => {
            const box = line.getBoundingClientRect();
            const height = Number.parseFloat(getComputedStyle(line).borderBottomWidth);
            return area({ left: box.left, top: box.bottom - height, width: box.width, height });
        }),
        paths: [...base.querySelectorAll("svg path")].map(path => {
            const matrix = path.getScreenCTM();
            return {
                commands: parseSvgPath(path.getAttribute("d")).map(([command, ...values]) => [
                    command,
                    ...values.map((value, index) => index % 2 === 0
                        ? horizontal(value * matrix.a + matrix.e)
                        : vertical(value * matrix.d + matrix.f))
                ]),
                clip: area(path.ownerSVGElement.getBoundingClientRect())
            };
        })
    };
}

function readGlyphs(base, horizontal, vertical, scale) {
    const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
    const nodes = [];
    const glyphs = [];
    const range = document.createRange();

    while (walker.nextNode()) { nodes.push(walker.currentNode); }
    for (const node of nodes) {
        const style = getComputedStyle(node.parentElement);
        const y = vertical(baselineAt(node));
        let offset = 0;

        for (const character of node.data) {
            range.setStart(node, offset);
            offset += character.length;
            range.setEnd(node, offset);
            if (INVISIBLE.test(character)) { continue; }

            glyphs.push({
                character,
                font: fontName(style),
                size: Number.parseFloat(style.fontSize) * scale,
                x: horizontal(range.getBoundingClientRect().left),
                y
            });
        }
    }

    return glyphs;
}

/** Un bloque vacío en línea descansa justo sobre la línea base. */
function baselineAt(node) {
    const probe = document.createElement("span");
    Object.assign(probe.style, { display: "inline-block", width: "0", height: "0" });
    node.parentNode.insertBefore(probe, node);
    const { bottom } = probe.getBoundingClientRect();
    probe.remove();

    return bottom;
}

/** Nombre del archivo de KaTeX que corresponde al estilo: `Main-Regular`. */
function fontName({ fontFamily, fontWeight, fontStyle }) {
    const family = fontFamily.match(/KaTeX_(\w+)/u)?.[1] ?? "Main";
    const variant = (Number(fontWeight) >= 600 ? "Bold" : "") + (fontStyle === "italic" ? "Italic" : "");

    return `${family}-${variant || "Regular"}`;
}
