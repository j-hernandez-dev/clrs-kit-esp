import { EMPTY_NODE_STATE, composeNodeState } from "./DiagramVisualState.js";
import { presentArrowheads } from "./DiagramArrowheads.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
export const STATE_GROUP_CLASS = "clrs-diagram-state";
export const NODE_SHAPES_SELECTOR = ":scope > :is(rect, polygon, path, circle, ellipse)";

// Los símbolos de la leyenda (! ✓ ◐ ○ ?) para no depender sólo del color. Son
// trazos centrados en el origen: se ven igual con cualquier fuente.
const RING = "M0 -3.6A3.6 3.6 0 1 1 0 3.6A3.6 3.6 0 1 1 0 -3.6Z";
const BADGES = Object.freeze({
    diagnostic: ["M0 -4V0.8M0 3.7V3.8"],
    "coverage-covered": ["M-3.6 0.2L-1.1 2.8L3.7 -2.7"],
    "coverage-partial": [RING, "M0 -3.6A3.6 3.6 0 1 0 0 3.6Z"],
    "coverage-uncovered": [RING],
    "coverage-unknown": ["M-2.4 -1.9A2.4 2.4 0 1 1 0.9 0.3Q0 0.8 0 1.7M0 4V4.1"]
});
const EMPTY_EDGE_STATE = Object.freeze({ visited: false, shared: false, selected: false });
const presenters = new WeakMap();

function sameValue(a, b) {
    if (a === b) { return true; }
    if (!a || !b || typeof a !== "object" || typeof b !== "object") { return false; }
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}

// Hechos consultables por accesibilidad y pruebas. Son independientes de quién
// ocupa el contorno: ocultar un hecho y no pintarlo son cosas distintas.
function describeNode({ execution, diagnostic, search, location, selected, coverage }) {
    const prefix = "clrs-diagram-";
    const classes = [
        execution?.visited && "execution-visited",
        execution && execution.phase !== "visited" && "execution-active",
        ["waiting", "error"].includes(execution?.phase) && "execution-" + execution.phase,
        execution?.live && "execution-live",
        diagnostic > 0 && "diagnostic-error",
        search && "search-match", search === "active" && "search-active",
        location && "node-active", selected && "entity-selected",
        coverage && "coverage-" + coverage.status
    ].filter(Boolean).map(name => prefix + name);
    const attributes = {};
    if (location) { attributes["aria-current"] = "location"; }
    if (selected) { attributes["aria-pressed"] = "true"; }
    if (diagnostic > 0) {
        attributes["aria-invalid"] = "true";
        attributes["data-clrs-diagnostic-count"] = String(diagnostic);
    }
    if (coverage) {
        attributes["data-clrs-coverage"] = coverage.status;
        attributes["data-clrs-coverage-hits"] = String(coverage.hits);
    }
    const descriptions = [
        diagnostic > 0 && (diagnostic === 1 ? "1 problema en el código." : diagnostic + " problemas en el código."),
        coverage?.description
    ].filter(Boolean);
    if (descriptions.length) { attributes["aria-description"] = descriptions.join(" "); }
    return { classes, attributes };
}

function applyFacts(element, previous, next) {
    const gone = previous.classes.filter(name => !next.classes.includes(name));
    const added = next.classes.filter(name => !previous.classes.includes(name));
    if (gone.length) { element.classList.remove(...gone); }
    for (const name of added) { element.classList.add(name); }
    for (const name of Object.keys(previous.attributes)) {
        if (Object.hasOwn(next.attributes, name)) { continue; }
        // Un elemento seleccionable sigue siendo un botón sin pulsar.
        if (name === "aria-pressed") { element.setAttribute?.(name, "false"); }
        else { element.removeAttribute?.(name); }
    }
    for (const [name, value] of Object.entries(next.attributes)) {
        if (previous.attributes[name] !== value) { element.setAttribute?.(name, value); }
    }
}

const NO_FACTS = Object.freeze({ classes: [], attributes: {} });

function create(document, name, attributes) {
    const element = document.createElementNS(SVG_NAMESPACE, name);
    for (const [key, value] of Object.entries(attributes)) { element.setAttribute(key, String(value)); }
    return element;
}

/** Decoración que no forma parte del dibujo: ni se exporta ni recibe clics. */
export function createTransientGroup(document, className) {
    return create(document, "g", {
        class: className, "data-clrs-transient": "true", "aria-hidden": "true", "pointer-events": "none"
    });
}

// Repiten el contorno de la figura con un trazo más ancho, debajo de ella. No
// cambian su geometría ni la de sus conexiones.
function drawRings(outline, rings) {
    const document = outline.ownerDocument;
    const group = createTransientGroup(document, STATE_GROUP_CLASS);
    for (const [i, name] of [...rings.entries()].reverse()) {
        const ring = outline.cloneNode(false);
        for (const { name: attribute } of [...ring.attributes]) {
            if (/^(?:class|id|style|role|tabindex|fill.*|stroke.*|aria-.*|data-.*)$/u.test(attribute)) {
                ring.removeAttribute(attribute);
            }
        }
        ring.setAttribute("class", "clrs-diagram-ring");
        ring.setAttribute("data-state", name);
        ring.style.setProperty("--clrs-ring", String(i + 1));
        group.appendChild(ring);
    }
    return group;
}

// Sobre el lado superior derecho del contorno real, no de su rectángulo.
function badgeAnchor(element, { x, y, width, height }) {
    const type = name => element.classList.contains("node-" + name);
    if (type("decision")) { return { x: x + width * 0.75, y: y + height * 0.25, dx: -15, dy: -12 }; }
    const inset = type("start") || type("return") ? height * 0.15 : type("preparation") ? height * 0.25 : 0;
    return { x: x + width - inset, y: y + (type("preparation") ? 0 : inset), dx: -18, dy: 0 };
}

function drawBadges(element, document, badges, box) {
    const group = createTransientGroup(document, STATE_GROUP_CLASS);
    const anchor = badgeAnchor(element, { ...box, x: 0, y: 0 });
    for (const [i, name] of badges.entries()) {
        const badge = create(document, "g", {
            class: "clrs-diagram-badge", "data-state": name,
            transform: `translate(${anchor.x + anchor.dx * i} ${anchor.y + anchor.dy * i})`
        });
        badge.appendChild(create(document, "circle", { r: 7.5 }));
        for (const d of BADGES[name]) { badge.appendChild(create(document, "path", { d })); }
        group.appendChild(badge);
    }
    return group;
}

/**
 * Los estados son de las figuras y flechas del dibujo, no de sus elementos: una
 * que no está montada guarda los suyos y los muestra al montarse.
 */
function createPresenter(view) {
    const nodes = new Map();
    const edges = new Map();
    const arrowheads = presentArrowheads(view);
    // Piezas a las que el flujo aún no ha llegado: su estado ya es el nuevo, pero
    // se ven como antes. Cada una, con la petición que la retiene.
    const held = { nodes: new Map(), edges: new Map() };

    // Sin el paso actual. Una figura por la que ya se pasó sigue recorrida.
    function beforeArrival(state) {
        const { execution } = state;
        return execution?.phase === "active"
            ? { ...state, execution: execution.visited ? { ...execution, phase: "visited", live: false } : null } : state;
    }

    function applyNode(id, entry) {
        const { element } = entry;
        const facts = describeNode(entry.state);
        applyFacts(element, entry.facts, facts);
        entry.facts = facts;

        const next = composeNodeState(held.nodes.has(id) ? beforeArrival(entry.state) : entry.state);
        // De lejos una figura sólo muestra su contorno: anillos e insignias no se ven.
        const detailed = view.isDetailed(id);
        const key = JSON.stringify([next.contour, next.ants, next.live, next.rings, next.badges, detailed]);
        if (key === entry.key) { return; }
        entry.key = key;
        for (const [name, value] of [["data-clrs-contour", next.contour], ["data-clrs-ants", next.ants && "true"],
            ["data-clrs-live", next.live && "true"], ["data-clrs-rings", next.rings.length && next.rings.join(" ")]]) {
            if (value) { element.setAttribute?.(name, value); }
            else { element.removeAttribute?.(name); }
        }
        for (const extra of entry.extras) { extra.remove(); }
        entry.extras = [];
        if (!detailed || (!next.rings.length && !next.badges.length)) { return; }
        const outline = element.querySelector?.(NODE_SHAPES_SELECTOR);
        if (!outline?.cloneNode) { return; }
        const parent = outline.parentNode;
        if (next.rings.length) {
            const group = drawRings(outline, next.rings);
            parent.insertBefore(group, parent.firstChild);
            entry.extras.push(group);
        }
        // Una unión es más pequeña que su insignia y no corresponde a código.
        if (next.badges.length && !element.classList.contains("node-merge")) {
            const group = drawBadges(element, outline.ownerDocument, next.badges, view.getNodeBox(id));
            parent.appendChild(group);
            entry.extras.push(group);
        }
    }

    function applyEdge(id, entry) {
        const { element, state } = entry;
        const lit = state.visited && !held.edges.has(id);
        const facts = {
            classes: [state.visited && "clrs-diagram-execution-visited", state.selected && "clrs-diagram-entity-selected"].filter(Boolean),
            attributes: { ...(state.selected && { "aria-pressed": "true" }), ...(state.visited && !lit && { "data-clrs-unlit": "true" }) }
        };
        applyFacts(element, entry.facts, facts);
        entry.facts = facts;
        arrowheads.set(element, "visited", lit);
        arrowheads.set(element, "selected", state.selected);
        // Varias flechas comparten el último tramo hacia una unión. Repetir la
        // recorrida por encima: si no, una vecina sin ejecutar taparía su punta.
        const trail = lit && state.shared && !state.selected;
        for (const extra of entry.extras) { extra.remove(); }
        entry.extras = [];
        if (!trail || !element.cloneNode || !element.parentNode?.appendChild) { return; }
        const copy = element.cloneNode(false);
        for (const { name } of [...copy.attributes ?? []]) {
            if (!["d", "transform", "marker-end"].includes(name)) { copy.removeAttribute(name); }
        }
        copy.setAttribute("class", "clrs-diagram-execution-trail");
        copy.setAttribute("data-clrs-transient", "true");
        copy.setAttribute("aria-hidden", "true");
        element.parentNode.appendChild(copy);
        entry.extras.push(copy);
    }

    // Una actualización sustituye una capa completa, como la búsqueda o la
    // ejecución. `reset` es su valor en reposo y `next`, los elementos que la
    // tienen. Sólo se tocan los que cambian; las demás capas no se consultan.
    function updateLayer(entries, has, find, empty, apply, reset, next) {
        const keys = Object.keys(reset);
        for (const id of new Set([...next.keys(), ...entries.keys()])) {
            const change = next.get(id) ?? reset;
            let entry = entries.get(id);
            if (!entry) {
                if (!has(id)) { continue; }
                entry = { element: find(id), state: empty, facts: NO_FACTS, key: "", extras: [] };
                entries.set(id, entry);
            }
            if (keys.every(key => sameValue(entry.state[key], change[key]))) { continue; }
            entry.state = { ...entry.state, ...change };
            if (entry.element) { apply(id, entry); }
        }
    }

    // Una pieza se monta o se desmonta al mover la vista, o cambia de detalle.
    function release(entry) {
        for (const extra of entry.extras) { extra.remove(); }
        Object.assign(entry, { element: null, facts: NO_FACTS, key: "", extras: [] });
    }
    function attach(entries, id, element, apply) {
        const entry = entries.get(id);
        if (!entry) { return; }
        if (entry.element !== element) {
            release(entry);
            entry.element = element;
        }
        apply(id, entry);
    }
    view.onMounted(change => {
        for (const { kind, id, element } of change.removed) {
            const entry = (kind === "nodes" ? nodes : edges).get(id);
            if (entry?.element === element) { release(entry); }
        }
        for (const id of change.nodes) { attach(nodes, id, view.findNode(id), applyNode); }
        for (const id of change.edges) { attach(edges, id, view.findEdge(id), applyEdge); }
    });

    // El dibujo se actualizó en su sitio: un elemento conserva sus estados, pero
    // puede tener otro identificador o mostrar otra figura. Cada capa se vuelve a
    // aplicar después, así que basta con no perder de vista ninguno.
    function moveEntries(entries, ids, find, apply) {
        const byElement = new Map([...entries.values()].filter(({ element }) => element).map(entry => [entry.element, entry]));
        entries.clear();
        for (const id of byElement.size ? ids : []) {
            const element = find(id);
            const entry = byElement.get(element);
            if (!entry) { continue; }
            byElement.delete(element);
            entries.set(id, entry);
            // Los anillos y las copias repiten una geometría que pudo cambiar.
            if (entry.extras.length) {
                entry.key = "";
                apply(id, entry);
            }
        }
        for (const { extras } of byElement.values()) { for (const extra of extras) { extra.remove(); } }
    }

    /**
     * Retrasa el aspecto del paso actual hasta que la animación llegue a cada
     * pieza. Una petición posterior sobre la misma pieza sustituye a la anterior.
     */
    function hold(nodeId, edgeIds) {
        const request = {};
        const change = (kind, id, on) => {
            if (on) { held[kind].set(id, request); }
            else if (held[kind].get(id) !== request) { return; }
            else { held[kind].delete(id); }
            const entry = (kind === "nodes" ? nodes : edges).get(id);
            if (entry?.element) { (kind === "nodes" ? applyNode : applyEdge)(id, entry); }
        };
        change("nodes", nodeId, true);
        for (const id of edgeIds) { change("edges", id, true); }
        const releaseNode = () => change("nodes", nodeId, false);
        const releaseEdge = id => change("edges", id, false);
        return {
            releaseNode, releaseEdge,
            release() {
                releaseNode();
                edgeIds.forEach(releaseEdge);
            }
        };
    }

    return {
        hold,
        /** Identificadores vigentes tras actualizar el dibujo de esta vista. */
        rebind(nodeIds, edgeIds) {
            moveEntries(nodes, nodeIds, id => view.findNode(id), applyNode);
            moveEntries(edges, edgeIds, id => view.findEdge(id), applyEdge);
        },
        updateNodes(reset, next) {
            updateLayer(nodes, id => view.hasNode(id), id => view.findNode(id), EMPTY_NODE_STATE, applyNode, reset, next);
        },
        updateEdges(reset, next) {
            updateLayer(edges, id => view.hasEdge(id), id => view.findEdge(id), EMPTY_EDGE_STATE, applyEdge, reset, next);
        },
        /** Aspecto de cada pieza que tiene algún estado, esté montada o no. */
        getLooks() {
            const looks = new Map();
            for (const [id, { state }] of nodes) {
                const { contour } = state === EMPTY_NODE_STATE ? {} : composeNodeState(state);
                if (contour) { looks.set(id, contour); }
            }
            for (const [id, { state }] of edges) { if (state.visited) { looks.set(id, "execution-visited"); } }
            return looks;
        },
        reset() {
            for (const [entries, empty, apply] of [[nodes, EMPTY_NODE_STATE, applyNode], [edges, EMPTY_EDGE_STATE, applyEdge]]) {
                for (const [id, entry] of entries) {
                    entry.state = empty;
                    if (entry.element) { apply(id, entry); }
                }
            }
            nodes.clear();
            edges.clear();
        }
    };
}

/** Un presentador por vista. Al sustituir la vista se descarta con ella. */
export function presentDiagramStates(view) {
    if (!presenters.has(view)) { presenters.set(view, createPresenter(view)); }
    return presenters.get(view);
}
