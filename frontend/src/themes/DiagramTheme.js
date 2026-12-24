import { NODE_SHAPES } from "../scene/DiagramScene.js";
import { getColorAppearance, normalizeColor } from "./Color.js";

export const DIAGRAM_NODE_TYPES = Object.freeze(Object.keys(NODE_SHAPES));

function color(value, name) {
    const normalized = normalizeColor(value);
    if (!normalized) { throw new TypeError(`Color inválido en el tema del diagrama: ${name}.`); }
    return normalized;
}

/** Asigna el mismo estilo a varios tipos de figura. */
export function forNodes(types, style) {
    return Object.fromEntries(types.map(type => [type, style]));
}

/**
 * Tokens visuales del diagrama. Es la única fuente de la apariencia: no los
 * interpreta ningún motor ni contiene referencias a variables CSS. El grosor
 * se reparte a ambos lados del contorno, así que no cambia la geometría.
 *
 * - canvas.background: lienzo. appearance: claro u oscuro según ese fondo.
 * - arrow: flechas y sus puntas. branch: rótulos Sí y No y su fondo.
 * - subgraph: marco y título de cada ámbito.
 * - nodes[tipo]: relleno, contorno y texto de los nueve tipos de figura.
 */
export function defineDiagramTheme({ id, name, canvas, arrow, subgraph, nodes }) {
    const read = (group, path, ...keys) => Object.fromEntries(
        keys.map(key => [key, color(group?.[key], `${id}.${path}.${key}`)]));
    const frame = read(subgraph, "subgraph", "fill", "stroke", "text");
    const background = color(canvas?.background, id + ".canvas.background");
    return Object.freeze({
        id, name,
        appearance: getColorAppearance(background),
        canvas: Object.freeze({ background }),
        arrow: Object.freeze({ ...read(arrow, "arrow", "color"), width: 2 }),
        // El rótulo se lee sobre el marco. No comparte color con la flecha.
        branch: Object.freeze({ fill: frame.fill, text: frame.text }),
        subgraph: Object.freeze({ ...frame, strokeWidth: 1 }),
        nodes: Object.freeze(Object.fromEntries(DIAGRAM_NODE_TYPES.map(type => [type,
            Object.freeze({ ...read(nodes?.[type], "nodes." + type, "fill", "stroke", "text"), strokeWidth: 2 })])))
    });
}
