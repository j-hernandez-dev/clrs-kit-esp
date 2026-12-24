import { portableFontFamily } from "./DiagramTypography.js";
import { SVG_NAMESPACE } from "../../../src/api/shared/webview.js";
import { CONNECTION_STYLES } from "../config/ConnectionStyles.js";

const MARGIN = 8;

// Sólo el módulo elige los elementos y atributos. Las etiquetas CLRS no
// participan en nombres, estilos, selectores ni identificadores de recursos.
function element(document, name, attributes) {
    const node = document.createElementNS(SVG_NAMESPACE, name);
    for (const [key, value] of Object.entries(attributes)) {
        node.setAttribute(key, String(value));
    }
    return node;
}

function append(parent, name, attributes) {
    const node = element(parent.ownerDocument, name, attributes);
    parent.appendChild(node);
    return node;
}

// Tanto los temas predefinidos como el de VS Code entregan colores normalizados.
function color(value) {
    if (typeof value !== "string" || !/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/iu.test(value)) {
        throw new Error("Color SVG de diagrama inválido.");
    }
    return value;
}

function label(parent, box, metrics, fill, className) {
    if (!metrics.lines.length) { return; }
    const text = append(parent, "text", {
        class: className, fill: color(fill), stroke: "none", "text-anchor": "middle",
        "pointer-events": "none"
    });
    const x = box.x + box.width / 2;
    const top = box.y + (box.height - metrics.height) / 2;
    for (const line of metrics.lines) {
        append(text, "tspan", { x, y: top + line.baseline }).textContent = line.text;
    }
}

function figure(parent, node, position, geometry, metrics, palette) {
    const { outline, width, height, bars, labelBox } = geometry;
    const group = append(parent, "g", {
        class: "node node-" + node.type, transform: `translate(${position.x} ${position.y})`,
        fill: color(palette.fill), stroke: color(palette.stroke), "stroke-width": 2
    });
    switch (outline.kind) {
        case "rect":
            append(group, "rect", { width, height, rx: outline.radius, ry: outline.radius });
            break;
        case "polygon":
            append(group, "polygon", { points: outline.points.map(p => p.x + "," + p.y).join(" ") });
            break;
        case "circle":
            append(group, "circle", { cx: width / 2, cy: height / 2, r: outline.radius });
            break;
        default:
            throw new Error("Contorno SVG de diagrama desconocido.");
    }
    if (bars.length) {
        // Un trazo abierto para los dos separadores, sin tapar el fondo.
        append(group, "path", { d: bars.map(x => `M${x} 0V${height}`).join(" "), fill: "none" });
    }
    label(group, labelBox, metrics, palette.text, "label");
    return group;
}

function pathData(points, style) {
    // Los puntos de control de las curvas no son codos ni nodos adicionales.
    const curved = style === CONNECTION_STYLES.CURVED && points.length > 2;
    if (points.length < 2 || (curved && (points.length - 1) % 3 !== 0)) {
        throw new Error("Ruta SVG de diagrama incompleta.");
    }
    const [start, ...rest] = points.map(p => p.x + " " + p.y);
    return "M" + start + (curved ? " C" : " L") + rest.join(" ");
}

function arrow(svg, markerId, stroke) {
    const defs = append(svg, "defs", {});
    const marker = append(defs, "marker", {
        id: markerId, markerUnits: "userSpaceOnUse", markerWidth: 10, markerHeight: 8,
        refX: 10, refY: 4, orient: "auto", viewBox: "0 0 10 8"
    });
    append(marker, "path", { d: "M0 0L10 4L0 8Z", fill: stroke, stroke: "none" });
}

function branchLabel(parent, box, metrics, theme) {
    const group = append(parent, "g", { class: "edgeLabel", "pointer-events": "none" });
    const { x, y, width, height } = box;
    append(group, "rect", {
        x, y, width, height, rx: height / 2, ry: height / 2,
        fill: color(theme.subgraph.fill), stroke: "none"
    });
    // Se lee sobre el relleno del marco: usar su color de texto, no el del trazo.
    label(group, box, metrics, theme.subgraph.text, "label");
}

/** Construye fuera del lienzo un SVG completo, todavía sin visor ni estado
 * interactivo. La normalización ya ha restablecido el orden de la escena. */
export function drawNativeSvg(document, { scene, layout, measurements, figures, theme }) {
    const id = "diagram-" + globalThis.crypto.randomUUID();
    const { font, byId } = measurements;
    const width = layout.width + 2 * MARGIN;
    const height = layout.height + 2 * MARGIN;
    const svgElement = element(document, "svg", {
        id, width, height, viewBox: `-${MARGIN} -${MARGIN} ${width} ${height}`,
        "font-family": portableFontFamily(font.fontFamily), "font-size": font.fontSize,
        "font-weight": font.fontWeight, "aria-labelledby": id + "-title"
    });
    svgElement.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    append(svgElement, "title", { id: id + "-title" }).textContent = "Diagrama de flujo CLRS";
    const markerId = id + "-arrow";
    const stroke = color(theme.arrow.color);
    arrow(svgElement, markerId, stroke);
    const nodes = new Map();
    const edges = new Map();
    for (const [i, frame] of layout.groups.entries()) {
        const scope = scene.groups[i];
        const group = append(svgElement, "g", { class: "clrs-scope" });
        if (frame.titleBox) {
            const { x, y, width, height } = frame;
            const cluster = append(group, "g", { class: "cluster" });
            append(cluster, "rect", {
                x, y, width, height, fill: color(theme.subgraph.fill), stroke: color(theme.subgraph.stroke)
            });
            label(cluster, frame.titleBox, byId[frame.titleBox.id], theme.subgraph.text, "cluster-label");
        }
        // Las rutas quedan detrás de los rótulos y las figuras.
        const paths = append(group, "g", { class: "clrs-connections" });
        for (const edge of frame.edges) {
            const path = append(paths, "path", {
                class: "flowchart-link", d: pathData(edge.points, scene.connectionStyle),
                stroke, "stroke-width": 2, "stroke-linejoin": "round",
                fill: "none", "marker-end": `url(#${markerId})`
            });
            edges.set(edge.id, path);
            if (edge.labelBox) {
                branchLabel(group, edge.labelBox, byId[edge.labelBox.id], theme);
            }
        }
        for (const [j, position] of frame.nodes.entries()) {
            const node = scope.nodes[j];
            nodes.set(node.id, figure(group, node, position, figures.byId[node.id],
                byId[node.label.id], theme.nodes[node.type]));
        }
    }
    return { svgElement, nodes, edges };
}
