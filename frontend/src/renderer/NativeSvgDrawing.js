import { portableFontFamily } from "./DiagramTypography.js";
import { mountSvg, patchSvg, svg } from "./SvgTree.js";
import { createSceneTracker } from "../scene/SceneTracker.js";
import { CONNECTION_STYLES } from "../config/ConnectionStyles.js";
import { ARROW_REACH, ARROW_TIP, shortenForTip } from "./ArrowShape.js";
import { crossesArea, getExtent, overlaps, toExtent } from "./DrawingWindow.js";

const MARGIN = 8;

// Centésimas de píxel: no se distinguen ni con el zoom máximo, y un número con
// todos sus decimales duplicaría el tamaño del dibujo y del archivo.
const round = value => Math.round(value * 100) / 100;

// Sólo este módulo elige los elementos y atributos. Las etiquetas CLRS no
// participan en nombres, estilos, selectores ni identificadores de recursos.

// Tanto los temas predefinidos como el de VS Code entregan colores normalizados.
function color(value) {
    if (typeof value !== "string" || !/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/iu.test(value)) {
        throw new Error("Color SVG de diagrama inválido.");
    }
    return value;
}

function width(value) {
    if (!Number.isFinite(value) || value <= 0) { throw new Error("Grosor SVG de diagrama inválido."); }
    return value;
}

/**
 * Atributos que comparten las piezas de cada clase: su tema y lo que nunca
 * cambia. Se comprueban todos los valores antes de tocar el dibujo: un tema
 * inválido no puede dejar una vista a medio pintar.
 */
function createStyles({ arrow, branch, subgraph, nodes }, tipUrl, portable) {
    const shape = ({ fill, stroke, strokeWidth }) => ({
        fill: color(fill), stroke: color(stroke), "stroke-width": width(strokeWidth)
    });
    // Los espacios de un literal son parte del texto. En la raíz no basta: el
    // navegador da a cada `text` su propio tratamiento de los espacios.
    const spaces = { "xml:space": "preserve" };
    const passive = portable ? {} : { "pointer-events": "none" };
    const text = (name, fill) => ({
        class: name, stroke: "none", "text-anchor": "middle", fill: color(fill), ...passive, ...(portable ? {} : spaces)
    });
    return {
        portable, arrow: color(arrow.color),
        link: {
            class: "diagram-edge", "stroke-linejoin": "round", fill: "none", "marker-end": tipUrl,
            stroke: color(arrow.color), "stroke-width": width(arrow.width)
        },
        branch: { class: "diagram-edge-label", ...passive }, plate: { stroke: "none", fill: color(branch.fill) },
        branchText: text("label", branch.text),
        frame: shape(subgraph), title: text("diagram-scope-title", subgraph.text),
        line: portable ? { ...spaces, lengthAdjust: "spacingAndGlyphs" } : {},
        blankLine: portable ? spaces : {},
        nodes: Object.fromEntries(Object.entries(nodes).map(([type, style]) => [type, {
            // Los estados interactivos parten del color temático de cada figura.
            group: { class: "node node-" + type, ...shape(style), ...(portable ? {} : { "--clrs-node-outline-color": style.stroke }) },
            text: text("label", style.text)
        }]))
    };
}

// En un archivo cada línea lleva escrito su ancho: con otra fuente el texto se
// ajusta al sitio que se midió en lugar de salirse de su figura. Es un `text`
// propio porque Firefox ignora textLength en un `tspan`.
function label(box, metrics, common, { portable, line, blankLine }) {
    const middle = round(box.x + box.width / 2);
    const top = box.y + (box.height - metrics.height) / 2;
    const content = metrics.lines.map(({ text, baseline, advance, isStart }) => {
        // Los campos y los métodos de una estructura empiezan todos en el borde izquierdo.
        const place = { x: isStart ? round(box.x) : middle, y: round(top + baseline), ...(isStart && { "text-anchor": "start" }) };
        return portable && advance > 0 ? svg("text", { ...place, textLength: round(advance) }, { content: text, common: line })
            : svg(portable ? "text" : "tspan", place, { content: text, common: blankLine });
    });
    return svg(portable ? "g" : "text", {}, { content, common, key: "label" });
}

function outlineOf({ outline, width, height }) {
    const key = "outline";
    switch (outline.kind) {
        case "rect": {
            const radius = round(outline.radius);
            return svg("rect", { width: round(width), height: round(height), rx: radius, ry: radius }, { key });
        }
        case "polygon": return svg("polygon", { points: outline.points.map(p => round(p.x) + "," + round(p.y)).join(" ") }, { key });
        case "circle": return svg("circle", { cx: round(width / 2), cy: round(height / 2), r: outline.radius }, { key });
        default: throw new Error("Contorno SVG de diagrama desconocido.");
    }
}

function figure(node, position, geometry, metrics, key, styles) {
    const { width, height, bars, rules, labelBox } = geometry;
    const { group, text } = styles.nodes[node.type];
    const content = [outlineOf(geometry)];
    if (bars.length) {
        // Un trazo abierto para los dos separadores, sin tapar el fondo.
        content.push(svg("path", { d: bars.map(x => `M${round(x)} 0V${round(height)}`).join(" "), fill: "none" }, { key: "bars" }));
    }
    if (rules.length) {
        content.push(svg("path", { d: rules.map(y => `M0 ${round(y)}H${round(width)}`).join(" "), fill: "none" }, { key: "rules" }));
    }
    if (metrics.lines.length) { content.push(label(labelBox, metrics, text, styles)); }
    return svg("g", { transform: `translate(${round(position.x)} ${round(position.y)})` }, { content, key, common: group });
}

function pathData(points, style) {
    // Los puntos de control de las curvas no son codos ni nodos adicionales.
    const curved = style === CONNECTION_STYLES.CURVED && points.length > 2;
    if (points.length < 2 || (curved && (points.length - 1) % 3 !== 0)) {
        throw new Error("Ruta SVG de diagrama incompleta.");
    }
    let data = "M";
    for (const [i, { x, y }] of points.entries()) { data += (i === 1 ? curved ? " C" : " L" : i ? " " : "") + round(x) + " " + round(y); }
    return data;
}

// En el panel una sola punta sirve a todas las flechas y a todos sus estados:
// toma el color de la línea que la usa. Fuera del editor pocos programas lo
// admiten, así que el archivo lleva el color escrito.
function arrow(id, { portable, arrow }) {
    const tip = svg("path", { d: ARROW_TIP.path, stroke: "none", fill: portable ? arrow : "context-stroke" });
    // La línea acaba dentro de la punta y el vértice queda en el contacto.
    const { width, height } = ARROW_TIP;
    return svg("defs", {}, { content: [svg("marker", {
        id, markerUnits: "userSpaceOnUse", markerWidth: width, markerHeight: height,
        refX: width - ARROW_REACH, refY: height / 2, orient: "auto", viewBox: `0 0 ${width} ${height}`
    }, { content: [tip] })] });
}

function branchLabel(box, metrics, key, styles) {
    const { x, y, width, height } = box;
    const radius = round(height / 2);
    const content = [svg("rect", {
        x: round(x), y: round(y), width: round(width), height: round(height), rx: radius, ry: radius
    }, { common: styles.plate })];
    if (metrics.lines.length) { content.push(label(box, metrics, styles.branchText, styles)); }
    return svg("g", {}, { content, key: "label>" + key, common: styles.branch });
}

function getBounds({ width, height }) {
    return { x: -MARGIN, y: -MARGIN, width: round(width + 2 * MARGIN), height: round(height + 2 * MARGIN) };
}

/** Una pieza sabe describirse, dónde está y a qué figura o flecha corresponde. */
function describeScope({ scene, layout, measurements: { byId }, figures }, index, { key, nodes, edges }, styles) {
    const scope = scene.groups[index];
    const { titleBox, x, y, width, height, ...placed } = layout.groups[index];
    let frame = null;
    if (titleBox) {
        const metrics = byId[titleBox.id];
        const outline = svg("rect", { x: round(x), y: round(y), width: round(width), height: round(height) }, { common: styles.frame });
        frame = {
            outline, item: svg("g", { class: "diagram-scope-frame" }, {
                content: metrics.lines.length ? [outline, label(titleBox, metrics, styles.title, styles)] : [outline], key: "frame"
            })
        };
    }
    const curved = scene.connectionStyle === CONNECTION_STYLES.CURVED;
    const paths = placed.edges.map(({ id, points, labelBox }, i) => ({
        id, points, curved, extent: getExtent(points),
        item: svg("path", { d: pathData(shortenForTip(points, curved && points.length > 2), scene.connectionStyle) }, { key: edges[i], common: styles.link }),
        label: labelBox && { extent: toExtent(labelBox), item: branchLabel(labelBox, byId[labelBox.id], edges[i], styles) }
    }));
    const drawn = placed.nodes.map((box, i) => {
        const node = scope.nodes[i];
        return {
            id: node.id, type: node.type, box, extent: toExtent(box),
            item: figure(node, box, figures.byId[node.id], byId[node.label.id], nodes[i], styles)
        };
    });
    return { key, frame, paths, figures: drawn, extent: toExtent({ x, y, width, height }) };
}

// De lejos un texto no se lee y es lo que más cuesta: queda el contorno.
function withoutLabel(item) {
    item.plain ??= { ...item, content: item.content.filter(part => part.key !== "label"), element: null };
    return item.plain;
}

/**
 * Descripción de lo que se monta de un ámbito. `choose(pieza)` devuelve
 * "full", "plain" o null. Sin `choose` se monta todo.
 */
function assembleScope({ key, frame, paths, figures }, choose, mounted) {
    const content = [];
    const take = piece => {
        const detail = choose ? choose(piece) : "full";
        return detail && { detail, item: detail === "plain" ? withoutLabel(piece.item) : piece.item };
    };
    if (frame) { content.push(choose?.("frame") === "plain" ? withoutLabel(frame.item) : frame.item); }
    const links = [], labels = [];
    for (const path of paths) {
        const taken = take(path);
        if (taken) {
            links.push(path.item);
            mounted.edges.set(path.id, { item: path.item, detail: taken.detail });
        }
        if (path.label && take(path.label)?.detail === "full") { labels.push(path.label.item); }
    }
    // Las rutas quedan detrás de los rótulos y las figuras.
    content.push(svg("g", { class: "clrs-connections" }, { content: links, key: "paths" }), ...labels);
    for (const figure of figures) {
        const taken = take(figure);
        if (!taken) { continue; }
        content.push(taken.item);
        mounted.nodes.set(figure.id, taken);
    }
    return svg("g", { class: "clrs-scope" }, { content, key });
}

/** El dibujo completo como datos. No crea ni consulta ningún elemento. */
function describeDrawing(geometry, tracked, styles) {
    return tracked.map((keys, i) => describeScope(geometry, i, keys, styles));
}

function describeRoot(id, { layout, measurements: { font } }, styles, items) {
    const { portable } = styles;
    const { x, y, width, height } = getBounds(layout);
    const titleId = id + "-title";
    const title = svg("title", { id: titleId }, { content: "Diagrama de flujo CLRS", key: "title" });
    const tip = arrow(id + "-arrow", styles);
    return svg("svg", {
        id, width, height,
        // El visor retira viewBox del dibujo montado: recibe los límites aparte.
        ...(portable ? { viewBox: `${x} ${y} ${width} ${height}` } : { "--clrs-edge-theme-stroke": styles.arrow }),
        "font-family": portableFontFamily(font.fontFamily), "font-size": font.fontSize,
        "font-weight": font.fontWeight, "aria-labelledby": titleId,
        // Sin esto, ajustar los glifos a píxeles cambia su ancho respecto de la
        // medida original, sobre todo al alejar el zoom.
        "text-rendering": "geometricPrecision"
    }, { content: portable ? [title, tip, ...items]
        : [tip, svg("g", { class: "svg-pan-zoom_viewport" }, { content: [title, ...items], key: "viewport" })] });
}

const KINDS = ["nodes", "edges"];
const newMounted = () => ({ nodes: new Map(), edges: new Map() });

/** Archivo para abrirse fuera del editor: completo, sin visor, estados ni interacción. */
export function drawPortableSvg(document, { theme, ...geometry }) {
    const id = "diagram-" + globalThis.crypto.randomUUID();
    const styles = createStyles(theme, `url(#${id}-arrow)`, true);
    const scopes = describeDrawing(geometry, createSceneTracker().track(geometry.scene), styles);
    return mountSvg(document, describeRoot(id, geometry, styles, scopes.map(scope => assembleScope(scope, null, newMounted()))));
}

/**
 * Dibujo vivo de una escena. Tanto la primera vez como al cambiar de revisión o
 * de tema se describe entero, y sólo se escribe en el documento lo que difiere
 * de la descripción anterior: actualizar equivale siempre a dibujar de nuevo,
 * pero conserva los elementos de las figuras que siguen ahí.
 *
 * Con más de `limit` figuras sólo se monta lo que toca el área de `setArea` y lo
 * que pida `keep`. El resto existe igualmente: tiene su caja, sus estados y su
 * sitio en la miniatura y en el archivo.
 */
export function drawNativeSvg(document, { theme, ...initial }, { limit = Infinity } = {}) {
    const id = "diagram-" + globalThis.crypto.randomUUID();
    const tracker = createSceneTracker();
    const listeners = new Set();
    // Piezas que alguien necesita montadas aunque no se vean, por motivo.
    const kept = new Map();
    let current = null;
    let root = null;
    let mounted = newMounted();
    let owners = new WeakMap();
    let area = null;
    let detailed = true;

    function describe(geometry, tracked, theme) {
        const styles = current?.theme === theme ? current.styles : createStyles(theme, `url(#${id}-arrow)`, false);
        const scopes = describeDrawing(geometry, tracked, styles);
        const pieces = { nodes: new Map(), edges: new Map() };
        for (const { paths, figures } of scopes) {
            for (const figure of figures) { pieces.nodes.set(figure.id, figure); }
            for (const path of paths) { pieces.edges.set(path.id, path); }
        }
        return { geometry, tracked, theme, styles, scopes, pieces, windowed: pieces.nodes.size > limit };
    }

    function assemble({ geometry, styles, scopes, windowed }, next) {
        if (!windowed) { return describeRoot(id, geometry, styles, scopes.map(scope => assembleScope(scope, null, next))); }
        const pinned = new Set([...kept.values()].flatMap(ids => [...ids]));
        const seen = detailed ? "full" : "plain";
        const items = [];
        for (const scope of scopes) {
            const inside = area !== null && overlaps(scope.extent, area);
            if (!inside && !(pinned.size && [...scope.paths, ...scope.figures].some(({ id }) => pinned.has(id)))) { continue; }
            items.push(assembleScope(scope, piece => {
                if (piece === "frame") { return seen; }
                if (piece.id && pinned.has(piece.id)) { return "full"; }
                return inside && overlaps(piece.extent, area) &&
                    (!piece.points || crossesArea(piece.points, piece.curved, area)) ? seen : null;
            }, next));
        }
        return describeRoot(id, geometry, styles, items);
    }

    // Lleva al documento la descripción vigente y avisa de lo que cambió.
    function refresh(announce) {
        const before = mounted;
        const elements = Object.fromEntries(KINDS.map(kind =>
            [kind, new Map([...before[kind]].map(([id, { item }]) => [id, item.element]))]));
        mounted = newMounted();
        const next = assemble(current, mounted);
        if (root) { patchSvg(document, root, next); }
        else { mountSvg(document, next); }
        root = next;
        owners = new WeakMap();
        const change = { nodes: [], edges: [], removed: [] };
        for (const kind of KINDS) {
            const gone = elements[kind];
            for (const [id, { item: { element }, detail }] of mounted[kind]) {
                owners.set(element, { kind, id });
                if (gone.get(id) !== element || before[kind].get(id).detail !== detail) { change[kind].push(id); }
                gone.delete(id);
            }
            for (const [id, element] of gone) { change.removed.push({ kind, id, element }); }
        }
        if (announce && (change.nodes.length || change.edges.length || change.removed.length)) {
            for (const listener of listeners) { listener(change); }
        }
    }

    function show(next) {
        current = next;
        tracker.confirm(current.tracked);
        refresh(false);
    }

    /** Describe otra escena sin tocar el documento. Mostrarla no puede fallar. */
    function prepare({ theme, ...geometry }) {
        const next = describe(geometry, tracker.track(geometry.scene), theme);
        return () => show(next);
    }

    /** Contornos y flechas en el orden en que se pintan, con su posición. */
    function getShapes() {
        const shapes = [];
        const add = (kind, piece, { name, attributes }, x = 0, y = 0) => {
            shapes.push({ kind, id: piece.id, type: piece.type, name, attributes, x, y });
        };
        for (const { frame, paths, figures } of current.scopes) {
            if (frame) { add("frame", frame, frame.outline); }
            for (const path of paths) { add("edge", path, path.item); }
            for (const figure of figures) {
                for (const part of figure.item.content) {
                    if (part.key !== "label") { add("node", figure, part, figure.box.x, figure.box.y); }
                }
            }
        }
        return shapes;
    }

    /**
     * Color y trazo de cada aspecto, según la hoja de estilos vigente. Se leen en
     * piezas de muestra: las del dibujo pueden no estar montadas o estar a mitad
     * de una transición.
     */
    function readStyles(looks) {
        const { frame, link, nodes } = current.styles;
        const samples = looks.map(({ kind, type, look }) => {
            if (kind === "edge") { return svg("path", look ? { class: `${link.class} clrs-diagram-${look}` } : {}, { common: link }); }
            const shape = svg("rect", {}, { common: kind === "frame" ? frame : undefined });
            return kind === "frame" ? svg("g", { class: "diagram-scope-frame" }, { content: [shape] })
                : svg("g", look ? { "data-clrs-contour": look } : {}, { content: [shape], common: nodes[type].group });
        });
        const holder = mountSvg(document, svg("defs", { "data-clrs-transient": "true" }, { content: samples }));
        root.element.appendChild(holder);
        const styles = samples.map(({ element }) => {
            const { fill, fillOpacity, stroke, strokeOpacity, strokeWidth } =
                document.defaultView.getComputedStyle(element.firstElementChild ?? element);
            return { fill, fillOpacity, stroke, strokeOpacity, strokeWidth };
        });
        holder.remove();
        return styles;
    }

    prepare({ theme, ...initial })();
    const toBox = ({ left, top, right, bottom }) => ({ x: left, y: top, width: right - left, height: bottom - top });
    return {
        svgElement: root.element, prepare, getShapes, readStyles,
        findNode: id => mounted.nodes.get(id)?.item.element ?? null,
        findEdge: id => mounted.edges.get(id)?.item.element ?? null,
        hasNode: id => current.pieces.nodes.has(id),
        hasEdge: id => current.pieces.edges.has(id),
        getNodeBox(id) {
            const { x, y, width, height } = current.pieces.nodes.get(id)?.box ?? {};
            return width === undefined ? null : { x, y, width, height };
        },
        getEdgeBox: id => current.pieces.edges.has(id) ? toBox(current.pieces.edges.get(id).extent) : null,
        getNodeBoxes: () => [...current.pieces.nodes.values()].map(({ box }) => box),
        /** El marco de la función, o del flujo, al que pertenece una figura. */
        getFlowBox(id) {
            const scope = current.scopes.find(({ figures }) => figures.some(figure => figure.id === id));
            return scope ? toBox(scope.extent) : null;
        },
        /** Figura o flecha a la que pertenece un elemento montado. */
        identify: element => owners.get(element) ?? null,
        /** ¿Está montada con su texto? De lejos sólo tiene su contorno. */
        isDetailed: id => (mounted.nodes.get(id) ?? mounted.edges.get(id))?.detail === "full",
        isWindowed: () => current.windowed,
        get bounds() { return getBounds(current.geometry.layout); },
        applyTheme(next) { show(describe(current.geometry, current.tracked, next)); },
        /** Área visible, en unidades del diagrama. */
        setArea(nextArea, nextDetailed) {
            area = nextArea;
            detailed = nextDetailed;
            if (current.windowed) { refresh(true); }
        },
        /** Mantiene montadas unas piezas mientras dure un motivo: `keep(motivo, [])` las suelta. */
        keep(reason, ids) {
            const before = [...kept.get(reason) ?? []].join();
            if (ids.length) { kept.set(reason, new Set(ids)); }
            else { kept.delete(reason); }
            if (current.windowed && before !== ids.join()) { refresh(true); }
        },
        /** Avisa de lo que se monta y se desmonta al moverse, no al cambiar de escena. */
        onMounted(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        dispose() {
            listeners.clear();
            kept.clear();
            mounted = newMounted();
            current = { ...current, scopes: [], pieces: newMounted() };
        }
    };
}
