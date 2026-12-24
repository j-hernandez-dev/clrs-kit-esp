import {
    getVisibleDiagramRect
} from "./DiagramViewport.js";
import { presentDiagramStates } from "../presentation/DiagramStatePresenter.js";

// Una flecha de 2 px reducida diez veces desaparecería.
const MINIMUM_LINE = 0.75;

/**
 * Miniatura del dibujo completo, también de lo que no está montado. `update`
 * vuelve a leer la geometría; `refresh`, sólo los colores, por ejemplo al cambiar
 * el tema o la cobertura. Mover la vista no la pinta: desplaza el recuadro.
 * Varias peticiones seguidas se pintan una vez, en el fotograma siguiente.
 */
export function createDiagramMinimap({
    container,
    view
}) {
    if (!container || !view) { return null; }
    const { viewport } = view;

    const document = container.ownerDocument;
    const window = document.defaultView;
    const canvas = document.createElement("canvas");
    const viewportIndicator = document.createElement("div");
    let currentSnapshot = viewport.getSnapshot();
    let shapes = null;
    let pending = null;

    container.setAttribute("aria-label", "Minimapa del diagrama");
    container.setAttribute("title", "Haz clic para desplazar el diagrama");
    canvas.className = "diagram-minimap-image";
    canvas.setAttribute("aria-hidden", "true");
    viewportIndicator.className = "diagram-minimap-viewport";
    viewportIndicator.setAttribute("aria-hidden", "true");
    container.replaceChildren(canvas, viewportIndicator);

    const update = snapshot => {
        currentSnapshot = snapshot;
        const { viewport: area } = calculateMinimapGeometry(snapshot, container.clientWidth, container.clientHeight);
        Object.assign(viewportIndicator.style, {
            left: `${area.x}px`, top: `${area.y}px`, width: `${area.width}px`, height: `${area.height}px`
        });
    };

    function refresh() {
        pending ??= window.requestAnimationFrame(() => {
            pending = null;
            paint();
        });
    }

    function paint() {
        const { clientWidth: width, clientHeight: height } = container;
        const context = canvas.getContext("2d");
        if (!context || !width || !height) { return; }
        const density = window?.devicePixelRatio || 1;
        canvas.width = Math.round(width * density);
        canvas.height = Math.round(height * density);
        const { viewBox } = currentSnapshot.sizes;
        const { scale, offsetX, offsetY } = calculateMinimapGeometry(currentSnapshot, width, height);
        if (!(scale > 0)) { return; }
        context.setTransform(density * scale, 0, 0, density * scale,
            density * (offsetX - viewBox.x * scale), density * (offsetY - viewBox.y * scale));
        paintGroups(context, MINIMUM_LINE / scale);
    }

    // Las piezas del mismo aspecto se pintan de una vez. Las que tienen un estado
    // se repiten encima, como en el dibujo.
    function paintGroups(context, minimumLine) {
        shapes ??= groupShapes(view.getShapes());
        const looks = presentDiagramStates(view).getLooks();
        const marked = new Map();
        for (const [key, group] of shapes) {
            const byLook = new Map();
            for (const piece of looks.size ? group.pieces : []) {
                const look = looks.get(piece.id);
                if (!look) { continue; }
                if (!byLook.has(look)) { byLook.set(look, []); }
                byLook.get(look).push(piece);
            }
            marked.set(key, byLook);
        }
        const layers = [...shapes].flatMap(([key, { kind, type, path }]) => [{ kind, type, look: "", path },
            ...[...marked.get(key)].map(([look, pieces]) => ({ kind, type, look, path: tracePieces(pieces) }))]);
        layers.sort((a, b) => LAYERS.indexOf(a.kind) - LAYERS.indexOf(b.kind) || Boolean(a.look) - Boolean(b.look));
        for (const [i, style] of view.readStyles(layers).entries()) { paintShape(context, layers[i], style, minimumLine); }
    }

    const handleClick = event => {
        const bounds = container.getBoundingClientRect();
        // El borde del recuadro no forma parte de la miniatura.
        viewport.panToPoint(minimapPointToDiagram(currentSnapshot, container.clientWidth, container.clientHeight,
            event.clientX - bounds.left - container.clientLeft, event.clientY - bounds.top - container.clientTop));
    };
    const resizeObserver = window?.ResizeObserver && new window.ResizeObserver(() => {
        refresh();
        update(currentSnapshot);
    });

    container.addEventListener("click", handleClick);
    const unsubscribe = viewport.subscribe(update);
    refresh();
    resizeObserver?.observe(container);

    return {
        refresh,
        update() {
            shapes = null;
            refresh();
        },
        dispose() {
            window.cancelAnimationFrame(pending);
            unsubscribe();
            resizeObserver?.disconnect();
            container.removeEventListener("click", handleClick);
            container.replaceChildren();
            shapes = null;
        }
    };
}

// De atrás hacia delante.
const LAYERS = ["frame", "edge", "node"];

/** Las piezas que comparten aspecto en reposo, con su trazado conjunto. */
function groupShapes(pieces) {
    const groups = new Map();
    for (const piece of pieces) {
        const key = piece.kind + " " + (piece.type ?? "");
        if (!groups.has(key)) { groups.set(key, { kind: piece.kind, type: piece.type, pieces: [] }); }
        groups.get(key).pieces.push(piece);
    }
    for (const group of groups.values()) { group.path = tracePieces(group.pieces); }
    return groups;
}

function tracePieces(pieces) {
    const path = new globalThis.Path2D(pieces.filter(({ name, x, y }) => name === "path" && !x && !y).map(({ attributes }) => attributes.d).join(""));
    for (const { name, attributes, x, y } of pieces) {
        switch (name) {
            case "rect":
                path.roundRect(x + (attributes.x ?? 0), y + (attributes.y ?? 0), attributes.width, attributes.height,
                    Math.min(attributes.rx ?? 0, attributes.height / 2));
                break;
            case "circle":
                path.moveTo(x + attributes.cx + attributes.r, y + attributes.cy);
                path.arc(x + attributes.cx, y + attributes.cy, attributes.r, 0, 2 * Math.PI);
                break;
            case "polygon":
                for (const [i, point] of attributes.points.split(" ").entries()) {
                    const [px, py] = point.split(",").map(Number);
                    if (i) { path.lineTo(x + px, y + py); }
                    else { path.moveTo(x + px, y + py); }
                }
                path.closePath();
                break;
            default: if (x || y) { path.addPath(new globalThis.Path2D(attributes.d), { e: x, f: y }); }
        }
    }
    return path;
}

function paintShape(context, { path }, { fill, fillOpacity, stroke, strokeOpacity, strokeWidth }, minimumLine) {
    context.save();
    if (fill !== "none") {
        context.globalAlpha = Number(fillOpacity);
        context.fillStyle = fill;
        context.fill(path);
    }
    if (stroke !== "none") {
        context.globalAlpha = Number(strokeOpacity);
        context.strokeStyle = stroke;
        context.lineWidth = Math.max(Number.parseFloat(strokeWidth) || 0, minimumLine);
        context.stroke(path);
    }
    context.restore();
}

export function calculateMinimapGeometry(
    snapshot,
    width,
    height
) {
    const viewBox =
        normalizeViewBox(
            snapshot.sizes.viewBox
        );
    const scale = Math.min(
        Math.max(0, width) / viewBox.width,
        Math.max(0, height) / viewBox.height
    );
    const safeScale =
        Number.isFinite(scale)
            ? scale
            : 0;
    const offsetX =
        (width - viewBox.width * safeScale) /
        2;
    const offsetY =
        (height - viewBox.height * safeScale) /
        2;
    const visible =
        getVisibleDiagramRect(snapshot);
    const left = clamp(
        visible.x,
        viewBox.x,
        viewBox.x + viewBox.width
    );
    const top = clamp(
        visible.y,
        viewBox.y,
        viewBox.y + viewBox.height
    );
    const right = clamp(
        visible.x + visible.width,
        viewBox.x,
        viewBox.x + viewBox.width
    );
    const bottom = clamp(
        visible.y + visible.height,
        viewBox.y,
        viewBox.y + viewBox.height
    );

    return {
        scale: safeScale,
        offsetX,
        offsetY,
        viewport: {
            x:
                offsetX +
                (left - viewBox.x) *
                    safeScale,
            y:
                offsetY +
                (top - viewBox.y) *
                    safeScale,
            width:
                Math.max(0, right - left) *
                safeScale,
            height:
                Math.max(0, bottom - top) *
                safeScale
        }
    };
}

export function minimapPointToDiagram(
    snapshot,
    width,
    height,
    x,
    y
) {
    const viewBox =
        normalizeViewBox(
            snapshot.sizes.viewBox
        );
    const geometry =
        calculateMinimapGeometry(
            snapshot,
            width,
            height
        );
    const scale = Math.max(
        geometry.scale,
        Number.EPSILON
    );

    return {
        x: clamp(
            viewBox.x +
                (x - geometry.offsetX) /
                    scale,
            viewBox.x,
            viewBox.x + viewBox.width
        ),
        y: clamp(
            viewBox.y +
                (y - geometry.offsetY) /
                    scale,
            viewBox.y,
            viewBox.y + viewBox.height
        )
    };
}

function normalizeViewBox(viewBox) {
    return {
        x: Number(viewBox?.x) || 0,
        y: Number(viewBox?.y) || 0,
        width: Math.max(
            Number(viewBox?.width) || 1,
            Number.EPSILON
        ),
        height: Math.max(
            Number(viewBox?.height) || 1,
            Number.EPSILON
        )
    };
}

function clamp(value, minimum, maximum) {
    return Math.min(
        maximum,
        Math.max(minimum, value)
    );
}
