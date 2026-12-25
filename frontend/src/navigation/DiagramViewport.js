export const DEFAULT_MINIMUM_READABLE_REAL_ZOOM = 0.72;

// Respecto al ajuste completo, como los expresa la biblioteca.
export const MINIMUM_ZOOM = 0.05;
export const MAXIMUM_ZOOM = 24;
// En un programa muy largo, 24 veces el ajuste completo sigue siendo ilegible.
const MAXIMUM_REAL_ZOOM = 4;
// Aire entre el dibujo ajustado y las barras o los bordes.
const FIT_PADDING = 12;
const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });
const OBSTACLE_GAP = 6;
// Entre tamaños casi iguales se prefiere el dibujo más centrado.
const SIMILAR_ZOOM = 0.9;

/**
 * Encuadre del diagrama. Sólo mueve la vista: nunca vuelve a dibujar.
 *
 * El área útil es el lienzo menos las barras y los paneles que lo cubren.
 * Ajustar, centrar y conservar una posición se refieren siempre a ella.
 */
export class DiagramViewportController {

    /**
     * `readBoxes()` da las cajas de todas las figuras. Una figura se indica por
     * su caja, en unidades del diagrama: puede no estar montada.
     */
    constructor(panZoom, svgElement, readBoxes) {
        this.panZoom = panZoom;
        this.svgElement = svgElement;
        this.readBoxes = readBoxes;
        this.listeners = new Set();
        this.disposed = false;
        this.readInsets = () => NO_INSETS;
        this.insets = NO_INSETS;
        this.maximumZoom = MAXIMUM_ZOOM;
        // "fit" mientras se ve el diagrama completo y nadie lo ha movido.
        this.framing = "free";
        this.observeSize();
    }

    /**
     * Función que mide cuánto cubren las barras en cada lado del lienzo. Puede
     * incluir `obstacles`: recuadros flotantes en una esquina, como el minimapa.
     */
    setInsets(readInsets) {
        this.readInsets = readInsets;
        this.insets = { ...NO_INSETS, ...readInsets() };
    }

    /** El contenido cambió de tamaño. No mueve la vista. */
    setBounds(bounds) {
        const viewer = this.svgElement.querySelector(".svg-pan-zoom_viewport");
        // La biblioteca sólo admite límites nuevos midiendo su grupo, que no
        // incluye el margen del dibujo y obligaría a recorrerlo entero.
        viewer.getBBox = () => bounds;
        this.panZoom.updateBBox();
        delete viewer.getBBox;
        this.figureBoxes = null;
        this.synchronize();
    }

    /** Área útil en píxeles del lienzo. Conserva al menos la mitad de cada eje. */
    getArea() {
        const { width, height } = this.panZoom.getSizes();
        const limit = (start, end, size) => {
            const scale = Math.min(1, size / 2 / Math.max(1, start + end));
            return [start * scale, size - (start + end) * scale];
        };
        const [left, usableWidth] = limit(this.insets.left, this.insets.right, width);
        const [top, usableHeight] = limit(this.insets.top, this.insets.bottom, height);
        return { left, top, width: usableWidth, height: usableHeight };
    }

    // VS Code puede redimensionar el Webview, y una barra crecer, sin avisar.
    synchronize() {
        this.panZoom.resize();
        this.insets = { ...NO_INSETS, ...this.readInsets() };
        const sizes = this.panZoom.getSizes();
        this.maximumZoom = Math.max(MAXIMUM_ZOOM, MAXIMUM_REAL_ZOOM * this.panZoom.getZoom() / Math.max(sizes.realZoom, Number.EPSILON));
        this.panZoom.setMaxZoom(this.maximumZoom);
        return sizes;
    }

    subscribe(listener) {
        this.listeners.add(listener);
        listener(this.getSnapshot());
        return () => { this.listeners.delete(listener); };
    }

    notify() {
        if (this.disposed) { return; }
        const snapshot = this.getSnapshot();
        for (const listener of this.listeners) { listener(snapshot); }
    }

    /** Aviso de la biblioteca: el usuario o una orden movió la vista. */
    handleMove() {
        this.framing = "free";
        this.notify();
    }

    getSnapshot() {
        const sizes = this.panZoom.getSizes();
        return {
            pan: this.panZoom.getPan(),
            zoom: this.panZoom.getZoom(),
            sizes: {
                width: sizes.width, height: sizes.height, realZoom: sizes.realZoom,
                viewBox: { ...sizes.viewBox }
            }
        };
    }

    // La biblioteca expresa el zoom respecto al ajuste inicial, que cambia con
    // el tamaño del panel. Aquí siempre se razona en píxeles por unidad.
    setRealZoom(realZoom) {
        const current = this.panZoom.getSizes().realZoom;
        if (Math.abs(realZoom - current) < 1e-9) { return; }
        this.panZoom.zoom(clamp(this.panZoom.getZoom() * realZoom / Math.max(current, Number.EPSILON),
            MINIMUM_ZOOM, this.maximumZoom));
    }

    // Lleva un punto del diagrama a una posición del lienzo.
    placePoint(point, screen) {
        const { realZoom } = this.panZoom.getSizes();
        this.panZoom.pan({ x: screen.x - point.x * realZoom, y: screen.y - point.y * realZoom });
    }

    centerPoint(point) {
        const { left, top, width, height } = this.getArea();
        this.placePoint(point, { x: left + width / 2, y: top + height / 2 });
    }

    /** Muestra todo el diagrama en el área útil. */
    fitAll() { this.fit(0); }

    /**
     * Encuadre inicial. Un programa con varias funciones puede ser mucho mayor
     * que el panel: no se reduce por debajo de un tamaño legible. Si no cabe se
     * empieza por `start`, su primera figura: el centro del plano puede ser un
     * hueco entre funciones.
     */
    fitReadable(start = null) { this.fit(DEFAULT_MINIMUM_READABLE_REAL_ZOOM, start); }

    fit(minimumRealZoom, start = null) {
        const { viewBox } = this.synchronize();
        const zoomIn = area => Math.min(
            Math.max(1, area.width - 2 * FIT_PADDING) / Math.max(1, viewBox.width),
            Math.max(1, area.height - 2 * FIT_PADDING) / Math.max(1, viewBox.height));
        const middle = { x: viewBox.x + viewBox.width / 2, y: viewBox.y + viewBox.height / 2 };
        let area = this.getArea();
        let fitted = zoomIn(area);
        if (fitted >= minimumRealZoom) {
            area = this.avoidObstacles(area, zoomIn, middle);
            fitted = zoomIn(area);
        }
        this.setRealZoom(Math.max(fitted, minimumRealZoom));
        const { realZoom } = this.panZoom.getSizes();
        // Junto a la primera figura, sin enseñar lo que hay fuera del plano.
        const along = (axis, size) => {
            const half = area[size] / realZoom / 2, margin = FIT_PADDING / realZoom;
            const first = viewBox[axis] - margin + half, last = viewBox[axis] + viewBox[size] + margin - half;
            return fitted >= minimumRealZoom || !start || last <= first ? middle[axis]
                : clamp(start[axis] + start[size] / 2, first, last);
        };
        this.placePoint({ x: along("x", "width"), y: along("y", "height") }, { x: area.left + area.width / 2, y: area.top + area.height / 2 });
        this.framing = fitted >= minimumRealZoom ? "fit" : "free";
        this.notify();
    }

    // Un recuadro flotante sólo estorba si queda sobre una figura. En ese caso se
    // cede la franja que ocupa, a lo ancho o a lo alto. Con varios se comparan
    // todas las combinaciones: resolverlos por separado arrincona el dibujo. En un
    // panel pequeño se prefiere tapar algo a reducir el área a menos de la mitad.
    avoidObstacles(area, zoomIn, middle) {
        const obstacles = this.insets.obstacles ?? [];
        const boxes = obstacles.length ? this.getFigureBoxes() : [];
        const search = (candidate, pending) => {
            const obstacle = pending.find(item => coversFigure(item, candidate, zoomIn(candidate), middle, boxes));
            if (!obstacle) { return [candidate]; }
            const rest = pending.filter(item => item !== obstacle);
            const strips = yieldStrip(candidate, obstacle)
                .filter(({ width, height }) => width >= area.width / 2 && height >= area.height / 2);
            return strips.length ? strips.flatMap(strip => search(strip, rest)) : search(candidate, rest);
        };
        const candidates = search(area, obstacles).map(candidate => ({
            candidate, zoom: zoomIn(candidate),
            shift: Math.hypot(candidate.left + candidate.width / 2 - area.left - area.width / 2,
                candidate.top + candidate.height / 2 - area.top - area.height / 2)
        }));
        const largest = Math.max(...candidates.map(({ zoom }) => zoom));
        return candidates.filter(({ zoom }) => zoom >= largest * SIMILAR_ZOOM).sort((x, y) => x.shift - y.shift)[0].candidate;
    }

    // La geometría de un dibujo no cambia: pedirla una vez.
    getFigureBoxes() { return this.figureBoxes ??= this.readBoxes(); }

    /** Mueve lo justo para que una figura se vea entera. No hace nada si ya se ve. */
    showNode(box) {
        if (!box) { return false; }
        this.synchronize();
        this.moveBy(this.getShift(box, this.getArea()));
        return true;
    }

    /**
     * Muestra una función entera moviendo lo justo, sin que la tape un recuadro
     * flotante. Si no cabe a este tamaño, centra la figura indicada; sin ella, se
     * ve su inicio.
     */
    showFlow(box, focus = null) {
        if (!box) { return false; }
        this.synchronize();
        const { realZoom } = this.panZoom.getSizes();
        const shifts = (this.insets.obstacles ?? [])
            .reduce((areas, obstacle) => areas.flatMap(area => overlapsArea(obstacle, area) ? yieldStrip(area, obstacle) : [area]), [this.getArea()])
            .filter(({ width, height }) => box.width * realZoom + 2 * FIT_PADDING <= width && box.height * realZoom + 2 * FIT_PADDING <= height)
            .map(area => this.getShift(box, area))
            .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
        if (shifts.length === 0) { return focus ? this.centerNode(focus) : this.showNode(box); }
        this.moveBy(shifts[0]);
        return true;
    }

    /** Cuánto falta para que un recuadro se vea entero en un área. Si no cabe, su inicio. */
    getShift(box, area) {
        const { realZoom } = this.panZoom.getSizes();
        const pan = this.panZoom.getPan();
        const shift = (start, size, from, length) => {
            const near = start + FIT_PADDING, far = start + length - FIT_PADDING - size * realZoom;
            return Math.max(near, Math.min(far, from)) - from;
        };
        return {
            x: shift(area.left, box.width, pan.x + box.x * realZoom, area.width),
            y: shift(area.top, box.height, pan.y + box.y * realZoom, area.height)
        };
    }

    moveBy({ x, y }) {
        if (!x && !y) { return; }
        const pan = this.panZoom.getPan();
        this.panZoom.pan({ x: pan.x + x, y: pan.y + y });
        this.framing = "free";
        this.notify();
    }

    /** Centra una figura sin cambiar el zoom. */
    centerNode(box) { return this.focusNode(box, { resize: false }); }

    /** Centra una figura y acerca o aleja hasta que se lea con su contexto. */
    focusNode(box, { resize = true, padding = 2.4 } = {}) {
        if (!box) { return false; }
        this.synchronize();
        if (resize) {
            const area = this.getArea();
            this.setRealZoom(Math.min(area.width / Math.max(1, box.width * padding),
                area.height / Math.max(1, box.height * padding)));
        }
        this.centerPoint({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
        this.framing = "free";
        this.notify();
        return true;
    }

    panToPoint(point) {
        this.synchronize();
        this.centerPoint(point);
        this.framing = "free";
        this.notify();
    }

    /**
     * Qué se está mirando, para continuar en otro dibujo. `figures` son pares
     * [clave, caja]; se ordenan por cercanía al centro del área útil.
     */
    captureFrame(figures) {
        if (this.framing === "fit") { return { framing: "fit" }; }
        const { realZoom } = this.panZoom.getSizes();
        const pan = this.panZoom.getPan();
        const area = this.getArea();
        const center = { x: area.left + area.width / 2, y: area.top + area.height / 2 };
        const anchors = [];
        for (const [key, box] of figures) {
            const x = pan.x + (box.x + box.width / 2) * realZoom;
            const y = pan.y + (box.y + box.height / 2) * realZoom;
            anchors.push({ key, x, y, distance: Math.hypot(x - center.x, y - center.y) });
        }
        anchors.sort((a, b) => a.distance - b.distance);
        return { framing: "free", realZoom, anchors };
    }

    /**
     * Deja la figura conocida más próxima donde estaba. `find(clave)` la busca en
     * este dibujo o devuelve null. false si no queda ninguna.
     */
    restoreFrame(frame, find) {
        if (frame?.framing !== "free") { return false; }
        for (const { key, x, y } of frame.anchors) {
            const box = find(key);
            if (!box) { continue; }
            this.synchronize();
            this.setRealZoom(frame.realZoom);
            this.placePoint({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x, y });
            this.framing = "free";
            this.notify();
            return true;
        }
        return false;
    }

    // Al cambiar el tamaño del panel el punto central sigue en el centro; un
    // diagrama que se veía completo se vuelve a ajustar.
    observeSize() {
        const container = this.svgElement?.parentElement;
        const Observer = this.svgElement?.ownerDocument?.defaultView?.ResizeObserver;
        if (!container || !Observer) { return; }
        this.observer = new Observer(() => this.handleResize(container));
        this.observer.observe(container);
    }

    handleResize({ clientWidth, clientHeight }) {
        const { width, height, realZoom } = this.panZoom.getSizes();
        if (this.disposed || !clientWidth || !clientHeight ||
            (Math.abs(clientWidth - width) < 1 && Math.abs(clientHeight - height) < 1)) { return; }
        if (this.framing === "fit") { this.fitAll(); return; }
        const pan = this.panZoom.getPan();
        const area = this.getArea();
        const center = {
            x: (area.left + area.width / 2 - pan.x) / realZoom,
            y: (area.top + area.height / 2 - pan.y) / realZoom
        };
        this.synchronize();
        this.setRealZoom(realZoom);
        this.centerPoint(center);
        this.framing = "free";
        this.notify();
    }

    dispose() {
        if (this.disposed) { return; }
        this.disposed = true;
        this.observer?.disconnect();
        this.listeners.clear();
        this.panZoom.destroy?.();
    }
}

export function getVisibleDiagramRect({ pan, sizes }) {
    const realZoom = Math.max(sizes.realZoom, Number.EPSILON);
    return {
        x: -pan.x / realZoom, y: -pan.y / realZoom,
        width: sizes.width / realZoom, height: sizes.height / realZoom
    };
}

/** true si el dibujo, centrado en el área, deja una figura bajo el recuadro. */
function coversFigure(obstacle, area, zoom, middle, boxes) {
    const x = area.left + area.width / 2 - middle.x * zoom, y = area.top + area.height / 2 - middle.y * zoom;
    return boxes.some(box =>
        x + (box.x + box.width) * zoom > obstacle.left - OBSTACLE_GAP && x + box.x * zoom < obstacle.right + OBSTACLE_GAP &&
        y + (box.y + box.height) * zoom > obstacle.top - OBSTACLE_GAP && y + box.y * zoom < obstacle.bottom + OBSTACLE_GAP);
}

function overlapsArea(obstacle, area) {
    return obstacle.left < area.left + area.width && obstacle.right > area.left &&
        obstacle.top < area.top + area.height && obstacle.bottom > area.top;
}

/** El área a un lado del recuadro y el área encima o debajo de él. */
function yieldStrip(area, obstacle) {
    const right = area.left + area.width, bottom = area.top + area.height;
    return [
        obstacle.left + obstacle.right > area.left + right
            ? { ...area, width: obstacle.left - area.left } : { ...area, left: obstacle.right, width: right - obstacle.right },
        obstacle.top + obstacle.bottom > area.top + bottom
            ? { ...area, height: obstacle.top - area.top } : { ...area, top: obstacle.bottom, height: bottom - obstacle.bottom }
    ];
}

function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}
