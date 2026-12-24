import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONTOUR_PRIORITY, RING_ORDER, composeNodeState } from "../frontend/src/presentation/DiagramVisualState.js";
import { presentArrowheads } from "../frontend/src/presentation/DiagramArrowheads.js";
import { presentDiagramStates } from "../frontend/src/presentation/DiagramStatePresenter.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";

const css = readFileSync(new URL("../frontend/src/style.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const run = (phase, live = false) => ({ visited: true, phase, live });
const covered = status => ({ status, hits: 1, description: status });
const axes = {
    execution: [null, run("visited"), run("active"), run("waiting"), run("error")],
    diagnostic: [0, 1], search: [null, "match", "active"], location: [false, true],
    focus: [false, true], selected: [false, true],
    coverage: [null, ...["covered", "partial", "uncovered", "unknown"].map(covered)]
};
const combinations = Object.entries(axes).reduce((states, [key, values]) =>
    states.flatMap(state => values.map(value => ({ ...state, [key]: value }))), [{}]);

test("estados: las 1200 combinaciones de una figura se ven distintas entre sí", () => {
    assert.equal(combinations.length, 1200);
    const seen = new Map();
    for (const state of combinations) {
        const look = JSON.stringify(composeNodeState(state));
        assert.equal(seen.get(look), undefined, JSON.stringify([state, seen.get(look)]));
        seen.set(look, state);
    }
});

test("estados: un solo dueño del contorno; los demás conservan un anillo o una insignia", () => {
    for (const state of combinations) {
        const { contour, rings, badges, ants, live } = composeNodeState(state);
        assert.ok(contour === null || CONTOUR_PRIORITY.includes(contour));
        assert.ok(!rings.includes(contour));
        assert.deepEqual(rings, RING_ORDER.filter(name => rings.includes(name)));
        if (state.execution) { assert.equal(contour, "execution-" + state.execution.phase); }
        assert.equal(badges.includes("diagnostic"), state.diagnostic > 0);
        assert.equal(badges.some(name => name.startsWith("coverage-")), state.coverage !== null);
        for (const [name, on] of [["search-" + state.search, state.search], ["location", state.location],
            ["focus", state.focus], ["diagnostic", state.diagnostic]]) {
            assert.equal(contour === name || rings.includes(name), Boolean(on), name);
        }
        // La selección se ve una vez y no altera quién ocupa el contorno.
        assert.equal(Number(ants) + Number(rings.includes("selected")), Number(state.selected));
        assert.equal(composeNodeState({ ...state, selected: false }).contour, contour);
        assert.equal(live, false);
    }
    assert.equal(composeNodeState({ execution: run("active", true) }).live, true);
    assert.equal(composeNodeState({ execution: run("active"), selected: true }).ants, false);
    assert.equal(composeNodeState({ location: true, selected: true }).ants, true);
    assert.deepEqual(composeNodeState({}), { contour: null, live: false, ants: false, rings: [], badges: [] });
});

test("estados: cada dueño, anillo e insignia tiene su aspecto y ninguna regla compite por el trazo", () => {
    for (const name of CONTOUR_PRIORITY) {
        assert.match(css, new RegExp(`data-clrs-contour="${name}"\\][^{}]*\\{[^}]*--clrs-contour: var\\(--diagram-state-`, "u"), name);
    }
    for (const name of RING_ORDER) {
        assert.match(css, new RegExp(`\\.clrs-diagram-ring[^{}]*data-state="${name}"\\][^{}]*\\{[^}]*--clrs-ring-color:`, "u"), name);
    }
    const strokes = [...css.matchAll(/([^{}]*\.node[^{}]*)\{([^}]*)\}/gu)]
        .filter(([, , body]) => /(?:^|\s)stroke:/u.test(body)).map(([, selector]) => selector);
    assert.equal(strokes.length, 1, strokes.join("\n---\n"));
    assert.match(strokes[0], /\.node\[data-clrs-contour\]/u);
    // Los hechos siguen como clases, pero no pintan figuras.
    assert.doesNotMatch(css, /\.node[^{},]*\.clrs-diagram-(?:execution|coverage|search|diagnostic|node-active|entity-selected)/u);
});

// Doble mínimo del DOM que cuenta escrituras por elemento.
function createElement(name = "g", attributes = {}) {
    const classes = new Set((attributes.class ?? "").split(" ").filter(Boolean));
    const element = {
        name, children: [], parentNode: null, writes: 0, attrs: new Map(Object.entries(attributes)),
        ownerDocument: { createElementNS: (ns, tag) => createElement(tag) },
        style: { values: {}, setProperty(key, value) { this.values[key] = value; } },
        classList: {
            contains: value => classes.has(value),
            add(...values) { element.writes++; values.forEach(value => classes.add(value)); },
            remove(...values) { element.writes++; values.forEach(value => classes.delete(value)); },
            toggle(value, on) { element.classList[on ? "add" : "remove"](value); }
        },
        get attributes() { return [...element.attrs].map(([key, value]) => ({ name: key, value })); },
        get firstChild() { return element.children[0] ?? null; },
        getAttribute: key => element.attrs.get(key) ?? null,
        setAttribute(key, value) { element.writes++; element.attrs.set(key, value); },
        removeAttribute(key) { element.writes++; element.attrs.delete(key); },
        appendChild(child) { return element.insertBefore(child, null); },
        insertBefore(child, reference) {
            child.parentNode = element;
            element.children.splice(reference ? element.children.indexOf(reference) : element.children.length, 0, child);
            return child;
        },
        remove() { element.parentNode.children.splice(element.parentNode.children.indexOf(element), 1); },
        cloneNode: () => createElement(name, Object.fromEntries(element.attrs)),
        querySelector: () => element.children.find(child => child.name === "rect") ?? null
    };
    return element;
}

function createView(count) {
    const nodes = new Map(), edges = new Map(), parent = createElement();
    for (let i = 0; i < count; i++) {
        const node = createElement("g", { class: "node node-process" });
        node.appendChild(createElement("rect", { width: "100", height: "40", fill: "#FFF", style: "stroke: red" }));
        nodes.set("N" + i, node);
        edges.set("E" + i, parent.appendChild(createElement("path", { d: "M0 0L0 9", id: "e" + i, "marker-end": "url(#m)", tabindex: "0" })));
    }
    return createDiagramView({ nodes, edges, parent, svgElement: { querySelectorAll: () => [] } });
}

const writes = view => [...view.nodes.values(), ...view.edges.values()].map(element => element.writes);

test("presentador: avanzar un paso sólo toca las figuras y flechas que cambian", () => {
    const view = createView(200);
    const states = presentDiagramStates(view);
    assert.equal(presentDiagramStates(view), states);
    const step = index => {
        const ids = [...view.nodes.keys()].slice(0, index + 1);
        const nodes = new Map(ids.map(id => [id, { execution: run("visited") }]));
        nodes.set("N" + index, { execution: run("active", true) });
        states.updateNodes({ execution: null }, nodes);
        states.updateEdges({ visited: false, shared: false },
            new Map(ids.slice(1).map(id => [id.replace("N", "E"), { visited: true, shared: false }])));
    };
    step(150);
    const before = writes(view);
    step(151);
    const changed = writes(view).map((value, i) => value !== before[i] ? i : -1).filter(i => i >= 0);
    assert.deepEqual(changed, [150, 151, 200 + 151]);
    step(151);
    assert.deepEqual(writes(view).filter((value, i) => value !== before[i]).length, 3, "Repetir un paso no escribe");
    step(3);
    assert.equal(view.nodes.get("N150").getAttribute("data-clrs-contour"), null);
    assert.equal(view.nodes.get("N3").getAttribute("data-clrs-contour"), "execution-active");
});

test("presentador: retirar una capa restaura las restantes y elimina sus adornos", () => {
    const view = createView(2);
    const states = presentDiagramStates(view);
    const node = view.nodes.get("N0");
    const initial = [...node.attrs];
    const one = change => new Map([["N0", change]]);
    states.updateNodes({ location: false }, one({ location: true }));
    assert.equal(node.children.length, 1, "Un estado solo no añade elementos");
    states.updateNodes({ execution: null }, one({ execution: run("waiting") }));
    states.updateNodes({ selected: false }, one({ selected: true }));
    states.updateNodes({ diagnostic: 0 }, one({ diagnostic: 2 }));
    states.updateNodes({ coverage: null }, one({ coverage: covered("partial") }));
    assert.equal(node.getAttribute("data-clrs-contour"), "execution-waiting");
    assert.equal(node.getAttribute("data-clrs-rings"), "diagnostic location selected");
    assert.equal(node.getAttribute("aria-description"), "2 problemas en el código. partial");
    const [rings, outline, badges] = node.children;
    assert.equal(outline.name, "rect");
    // El anillo exterior se dibuja primero, por debajo de los demás.
    assert.deepEqual(rings.children.map(ring => ring.getAttribute("data-state")), ["selected", "location", "diagnostic"]);
    assert.deepEqual(rings.children.map(ring => ring.style.values["--clrs-ring"]), ["3", "2", "1"]);
    for (const ring of rings.children) {
        assert.deepEqual([...ring.attrs.keys()].sort(), ["class", "data-state", "height", "width"]);
    }
    assert.deepEqual(badges.children.map(badge => badge.getAttribute("data-state")), ["diagnostic", "coverage-partial"]);
    for (const group of [rings, badges]) {
        assert.equal(group.getAttribute("data-clrs-transient"), "true");
        assert.equal(group.getAttribute("aria-hidden"), "true");
        assert.equal(group.getAttribute("pointer-events"), "none");
    }
    states.updateNodes({ execution: null }, new Map());
    assert.equal(node.getAttribute("data-clrs-contour"), "diagnostic");
    assert.equal(node.getAttribute("data-clrs-ants"), "true");
    assert.ok(node.classList.contains("clrs-diagram-entity-selected"));
    states.updateNodes({ diagnostic: 0 }, new Map());
    states.updateNodes({ coverage: null }, new Map());
    states.updateNodes({ selected: false }, new Map());
    assert.equal(node.getAttribute("data-clrs-contour"), "location");
    assert.equal(node.getAttribute("aria-pressed"), "false");
    assert.equal(node.children.length, 1);
    states.reset();
    node.removeAttribute("aria-pressed");
    assert.deepEqual([...node.attrs], initial);
});

test("presentador: la flecha recorrida hacia una unión se repite por encima y conserva su punta", () => {
    const view = createView(3);
    const states = presentDiagramStates(view);
    states.updateEdges({ visited: false, shared: false }, new Map([["E0", { visited: true, shared: true }], ["E1", { visited: true, shared: false }]]));
    const trails = () => view.parent.children.filter(child => child.getAttribute("class") === "clrs-diagram-execution-trail");
    assert.equal(trails().length, 1);
    assert.equal(view.parent.children.at(-1), trails()[0]);
    assert.deepEqual([...trails()[0].attrs.keys()].sort(), ["aria-hidden", "class", "d", "data-clrs-transient", "marker-end"]);
    // Seleccionada muestra su propio patrón: la copia lo taparía.
    states.updateEdges({ selected: false }, new Map([["E0", { selected: true }]]));
    assert.equal(trails().length, 0);
    states.updateEdges({ selected: false }, new Map());
    assert.equal(trails().length, 1);
    // Al actualizar el dibujo la flecha tiene otro trazo y otro identificador.
    const [moved, other] = [view.edges.get("E0"), view.edges.get("E1")];
    moved.setAttribute("d", "M0 0L0 50");
    view.edges = new Map([["E7", moved]]);
    states.rebind([], ["E5", "E7"]);
    assert.deepEqual(trails().map(trail => trail.getAttribute("d")), ["M0 0L0 50"]);
    states.updateEdges({ visited: false, shared: false }, new Map());
    assert.equal(trails().length, 0);
    assert.ok(other.classList.contains("clrs-diagram-execution-visited"), "Una flecha retirada no se vuelve a tocar");
    states.reset();
});

test("presentador: una figura que continúa conserva sus estados con otro identificador", () => {
    const view = createView(3);
    const states = presentDiagramStates(view);
    const [first, second] = view.nodes.values();
    states.updateNodes({ search: null }, new Map([["N0", { search: "active" }], ["N1", { search: "match" }]]));
    states.updateNodes({ diagnostic: 0 }, new Map([["N1", { diagnostic: 1 }]]));
    const badge = second.children.at(-1);
    // Se insertó una figura antes de la segunda.
    view.nodes = new Map([["N0", first], ["N1", createElement("g")], ["N2", second]]);
    states.rebind([...view.nodes.keys()], []);
    const before = first.writes;
    assert.notEqual(second.children.at(-1), badge, "La insignia se dibuja otra vez sobre el contorno actual");
    states.updateNodes({ search: null }, new Map([["N0", { search: "active" }], ["N2", { search: "match" }]]));
    states.updateNodes({ diagnostic: 0 }, new Map());
    assert.equal(first.writes, before, "Sin cambios no se escribe");
    assert.equal(second.getAttribute("data-clrs-contour"), "search-match");
    assert.equal(second.children.length, 1);
    states.reset();
    assert.equal(second.getAttribute("data-clrs-contour"), null);
});

test("presentador: una figura guarda sus estados mientras no está montada y los muestra al montarse", () => {
    const view = createView(3);
    const all = new Map(view.nodes);
    let announce;
    Object.assign(view, {
        hasNode: id => all.has(id), hasEdge: id => view.edges.has(id), isDetailed: () => view.detailed ?? true,
        getNodeBox: () => ({ x: 40, y: 50, width: 100, height: 40 }), onMounted(listener) { announce = listener; return () => {}; }
    });
    const unmount = id => {
        const element = view.nodes.get(id);
        view.nodes.delete(id);
        announce({ nodes: [], edges: [], removed: [{ kind: "nodes", id, element }] });
    };
    const mount = (id, element = createElement("g", { class: "node node-process" })) => {
        if (!element.children.length) { element.appendChild(createElement("rect", { width: "100", height: "40" })); }
        view.nodes.set(id, element);
        announce({ nodes: [id], edges: [], removed: [] });
        return element;
    };
    const states = presentDiagramStates(view);
    unmount("N1");
    states.updateNodes({ search: null }, new Map([["N1", { search: "match" }], ["N2", { search: "active" }], ["N9", { search: "match" }]]));
    states.updateNodes({ coverage: null }, new Map([["N1", { coverage: covered("covered") }]]));
    assert.deepEqual([...states.getLooks()], [["N1", "search-match"], ["N2", "search-active"]], "La miniatura los conoce todos");
    const first = mount("N1");
    assert.equal(first.getAttribute("data-clrs-contour"), "search-match");
    assert.equal(first.getAttribute("data-clrs-coverage"), "covered");
    assert.equal(first.children.at(-1).children[0].getAttribute("transform"), "translate(100 0)", "La insignia usa la caja conocida");
    // Se desmonta, cambia su estado y vuelve en otro elemento.
    unmount("N1");
    states.updateNodes({ search: null }, new Map());
    const second = mount("N1");
    assert.equal(second.getAttribute("data-clrs-contour"), null);
    assert.equal(second.getAttribute("data-clrs-coverage"), "covered");
    assert.equal(first.getAttribute("data-clrs-contour"), "search-match", "Un elemento retirado no se vuelve a tocar");
    // De lejos conserva el contorno, sin insignias.
    states.updateNodes({ diagnostic: 0 }, new Map([["N1", { diagnostic: 1 }]]));
    assert.equal(second.children.length, 2);
    view.detailed = false;
    mount("N1", second);
    assert.equal(second.children.length, 1);
    assert.equal(second.getAttribute("data-clrs-contour"), "diagnostic");
    view.detailed = true;
    mount("N1", second);
    assert.equal(second.children.length, 2);
    states.reset();
    assert.equal(second.getAttribute("data-clrs-contour"), null);
    assert.equal(states.getLooks().size, 0);
});

test("puntas: todas comparten una; sólo la que se resalta recibe una copia, y se retira con su flecha", () => {
    const view = createView(3);
    const tip = createElement("path", { fill: "context-stroke" });
    const marker = createElement("marker", { id: "m" });
    marker.firstElementChild = tip;
    const defs = createElement("defs");
    defs.appendChild(marker);
    view.svgElement = { querySelectorAll: () => defs.children };
    const arrowheads = presentArrowheads(view);
    const [first, second] = view.edges.values();
    // Un recorrido completo no crea ninguna: la punta toma el color de la línea.
    for (const edge of view.edges.values()) { arrowheads.set(edge, "visited", true); }
    assert.equal(defs.children.length, 1);
    arrowheads.set(first, "selected", true);
    const copy = defs.children[1];
    assert.deepEqual(["visited", "selected"].map(reason => copy.classList.contains({
        visited: "clrs-diagram-execution-visited", selected: "clrs-diagram-edge-marker-selected" }[reason])), [true, true]);
    assert.equal(first.getAttribute("marker-end"), `url(#${copy.getAttribute("id")})`);
    // Señalarla y enfocarla a la vez: soltar una de las dos no la apaga.
    const active = () => copy.classList.contains("clrs-diagram-edge-marker-active");
    arrowheads.set(first, "hover", true);
    arrowheads.set(first, "focus", true);
    arrowheads.set(first, "hover", false);
    assert.ok(active());
    arrowheads.set(first, "focus", false);
    assert.ok(!active() && defs.children.length === 2);
    arrowheads.set(second, "hover", true);
    assert.equal(defs.children.length, 3);
    arrowheads.release(first);
    assert.equal(first.getAttribute("marker-end"), "url(#m)");
    arrowheads.dispose();
    assert.equal(defs.children.length, 1);
});
