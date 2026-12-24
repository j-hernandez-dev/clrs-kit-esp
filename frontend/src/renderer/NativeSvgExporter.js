import { flattenColor } from "../themes/Color.js";
import { drawPortableSvg } from "./NativeSvgDrawing.js";

/**
 * El archivo no lleva el lienzo del editor: un color translúcido se vería
 * distinto sobre otro fondo, y muchos programas no admiten #RRGGBBAA y pintan
 * negro. Se guarda el color opaco que resulta de verlo en el editor.
 */
export function createPortableTheme(theme, framed) {
    const canvas = theme.canvas.background;
    const frame = {
        ...theme.subgraph,
        fill: flattenColor(theme.subgraph.fill, canvas),
        stroke: flattenColor(theme.subgraph.stroke, canvas),
        text: flattenColor(theme.subgraph.text, flattenColor(theme.subgraph.fill, canvas))
    };
    const surface = framed ? frame.fill : canvas;
    const plate = flattenColor(theme.branch.fill, surface);
    return {
        ...theme,
        arrow: { ...theme.arrow, color: flattenColor(theme.arrow.color, surface) },
        branch: { fill: plate, text: flattenColor(theme.branch.text, plate) },
        subgraph: frame,
        nodes: Object.fromEntries(Object.entries(theme.nodes).map(([type, style]) => {
            const fill = flattenColor(style.fill, surface);
            return [type, { ...style, fill, stroke: flattenColor(style.stroke, surface), text: flattenColor(style.text, fill) }];
        }))
    };
}

/**
 * Archivo SVG autónomo a partir de la geometría y el tema, no de la vista: ni el
 * visor, ni los estados, ni la interacción pueden llegar a él.
 */
export function exportNativeSvg(document, { theme, ...geometry }) {
    const framed = geometry.layout.groups.some(group => group.titleBox);
    const svgElement = drawPortableSvg(document, { ...geometry, theme: createPortableTheme(theme, framed) });
    const { XMLSerializer } = document.defaultView;
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svgElement);
}
