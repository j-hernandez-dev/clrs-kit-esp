import {
    findDiagramNodeAtLocation,
    getDiagramNodes
} from "../../../src/api/shared/visualization.js";
import {
    DIAGRAM_ENTITY_TYPES,
    findDiagramEntityByIdentity,
    getDiagramEdges,
    isEditableDiagramEntity
} from "../../../src/api/shared/visualization.js";
import { findDiagramExecutionNode, projectDiagramExecutionEdges } from "../../../src/api/shared/visualization.js";
import { presentDiagramStates } from "../presentation/DiagramStatePresenter.js";
import { presentArrowheads } from "../presentation/DiagramArrowheads.js";

const INTERACTIVE_CLASS =
    "clrs-diagram-node-interactive";
const EDITABLE_CLASS =
    "clrs-diagram-entity-editable";
const EDGE_EDITABLE_CLASS =
    "clrs-diagram-edge-editable";
const EDGE_HITBOX_CLASS =
    "clrs-diagram-edge-hitbox";
const EDGE_FOCUS_CLASS = "clrs-diagram-edge-focus";
const EDGE_HOVER_CLASS =
    "clrs-diagram-edge-hover";

function writeAttribute(element, name, value) {
    if (element.getAttribute(name) !== value) { element.setAttribute(name, value); }
}

/**
 * Teclado, puntero y accesibilidad del dibujo montado. Un solo juego de
 * manejadores en el SVG atiende todas las figuras y flechas. Cada elemento se
 * enlaza una vez: `update` le asigna lo que muestra en otra revisión, enlaza los
 * nuevos y suelta los que ya no están.
 *
 * En un diagrama grande sólo hay una parte montada. Las piezas se enlazan al
 * montarse, y la que tiene el foco mantiene montadas a la anterior y la
 * siguiente: el tabulador recorre el diagrama entero, con la vista detrás.
 */
export function bindDiagramInteractions({
    view,
    diagram,
    onNodeSelect,
    onEntitySelect
}) {
    const { svgElement } = view;
    const states = presentDiagramStates(view);
    const arrowheads = presentArrowheads(view);
    // Por elemento, y por la zona de clic ampliada de una flecha.
    const bindings = new Map();
    let nodes = new Map(), edges = new Map();
    // Orden del tabulador, el mismo que con todo montado.
    let order = null;
    let hitLayers = new Map();
    let hovered = null;
    let tabbing = false;
    // Lo último que se usó aquí fue el puntero. Al cerrar un formulario abierto
    // con él, el foco vuelve a la flecha sin dejarla resaltada.
    let pointing = false;

    // De lejos una pieza no está enlazada, pero se sabe cuál es.
    const createBinding = (element, id, entity, isEdge) => ({ element, id, entity, isEdge, title: null, hitTarget: null });
    function identify(element) {
        const piece = view.identify(element);
        const entity = piece && (piece.kind === "nodes" ? nodes : edges).get(piece.id);
        return entity ? createBinding(element, piece.id, entity, piece.kind === "edges") : null;
    }

    function find(event) {
        for (let element = event?.target; element && element !== svgElement; element = element.parentNode) {
            const binding = bindings.get(element) ?? identify(element);
            if (binding) { return binding; }
        }
        return null;
    }

    const isInteractive = node => node.location?.startLine != null || isEditableDiagramEntity(node);
    // Una flecha que no se edita sólo se resalta.
    const isActive = binding => binding && (binding.isEdge ? isEditableDiagramEntity(binding.entity) : isInteractive(binding.entity));

    function stop(event) {
        event.preventDefault?.();
        event.stopPropagation?.();
    }

    function activate({ entity, isEdge }, event) {
        stop(event);
        if (isEdge || (isEditableDiagramEntity(entity) && onEntitySelect)) { onEntitySelect?.(entity); }
        else { onNodeSelect?.(entity); }
    }

    function showEdgeFocus(element, on) {
        arrowheads.set(element, "focus", on);
        element.classList.toggle(EDGE_FOCUS_CLASS, on);
    }

    function hover(binding) {
        const next = binding?.isEdge ? binding : null;
        if (next?.element === hovered?.element) { return; }
        for (const [edge, on] of [[hovered, false], [next, true]]) {
            if (!edge) { continue; }
            arrowheads.set(edge.element, "hover", on);
            edge.element.classList.toggle(EDGE_HOVER_CLASS, on);
        }
        hovered = next;
    }

    /** Mantiene montadas la pieza del foco y las que recibirían el siguiente tabulador. */
    function holdFocus(id) {
        if (!view.isWindowed()) { return; }
        const at = order.positions.get(id);
        view.keep("focus", at === undefined ? [] : order.ids.slice(Math.max(0, at - 1), at + 2));
    }

    const listeners = {
        click(event) {
            const binding = find(event);
            if (isActive(binding)) { activate(binding, event); }
            else if (!event?.target?.closest?.(`.${EDITABLE_CLASS}`)) { onEntitySelect?.(null); }
        },
        keydown(event) {
            tabbing = event.key === "Tab";
            pointing = false;
            const binding = find(event);
            if (!isActive(binding)) { return; }
            if (event.key === "Enter" || event.key === " ") { activate(binding, event); }
            else if (event.key === "Escape" && isEditableDiagramEntity(binding.entity)) {
                stop(event);
                onEntitySelect?.(null);
            }
        },
        // El foco es un estado más: si el contorno ya está ocupado se dibuja
        // por fuera. Pulsar con el puntero no lo muestra.
        focusin(event) {
            const binding = find(event);
            if (!binding) { return; }
            const { element, id, isEdge } = binding;
            const visible = element.matches?.(":focus-visible");
            if (isEdge) { showEdgeFocus(element, Boolean(visible) && !pointing); }
            else if (visible) { states.updateNodes({ focus: false }, new Map([[id, { focus: true }]])); }
            holdFocus(id);
            // La vista sigue al tabulador. Con el diagrama por partes la pieza
            // del foco puede estar lejos aunque no se haya llegado con él.
            if (tabbing || (visible && view.isWindowed())) {
                view.viewport.showNode(isEdge ? view.getEdgeBox(id) : view.getNodeBox(id));
            }
        },
        focusout(event) {
            const binding = find(event);
            if (binding?.isEdge) { showEdgeFocus(binding.element, false); }
            else if (binding) { states.updateNodes({ focus: false }, new Map()); }
            if (!svgElement.contains?.(event.relatedTarget)) {
                tabbing = false;
                holdFocus(null);
            }
        },
        pointerover(event) { hover(find(event)); },
        pointerleave() { hover(null); }
    };
    // Antes de que lo reciba el visor: pulsar una figura no empieza a desplazar.
    const keepPointer = event => {
        tabbing = false;
        pointing = true;
        if (isActive(find(event))) { event.stopPropagation?.(); }
    };

    function describe(binding, label, title) {
        const { element, entity } = binding;
        describeEditable(element, isEditableDiagramEntity(entity) ? entity.identity : null);
        writeAttribute(element, "role", "button");
        writeAttribute(element, "tabindex", "0");
        writeAttribute(element, "aria-label", label);
        binding.title ??= appendTitle(element);
        if (binding.title && binding.title.textContent !== title) { binding.title.textContent = title; }
    }

    function release(binding) {
        const { element, hitTarget, title } = binding;
        if (hovered?.element === element) { hover(null); }
        describeEditable(element, null);
        for (const name of ["role", "tabindex", "aria-label"]) { element.removeAttribute(name); }
        element.classList.remove(INTERACTIVE_CLASS, EDGE_EDITABLE_CLASS, EDGE_FOCUS_CLASS);
        title?.remove?.();
        hitTarget?.remove?.();
        bindings.delete(hitTarget);
        binding.title = binding.hitTarget = null;
        if (binding.isEdge) { arrowheads.release(element); }
    }

    function unlink(element) {
        const binding = bindings.get(element);
        if (!binding) { return; }
        release(binding);
        bindings.delete(element);
    }

    function showNode(binding) {
        binding.element.classList.add(INTERACTIVE_CLASS);
        describe(binding, describeNodeAction(binding.entity), describeNodeTitle(binding.entity));
    }

    const describeEnd = id => {
        const node = nodes.get(id);
        return node?.type === "merge" ? "la unión" : `«${node?.type === "structure" ? node.label.split("\n")[0] : String(node?.label ?? "")}»`;
    };

    function showEdge(binding) {
        const { element, entity } = binding;
        if (!isEditableDiagramEntity(entity)) {
            if (binding.title) { release(binding); }
            return;
        }
        describe(binding, getEditableEdgeLabel(entity, describeEnd), "Seleccionar conexión para insertar una figura");
        element.classList.add(EDGE_EDITABLE_CLASS);
        if (!binding.hitTarget) {
            binding.hitTarget = createEdgeHitTarget(element, hitLayers);
            if (binding.hitTarget) { bindings.set(binding.hitTarget, binding); }
        }
        if (binding.hitTarget) {
            writeAttribute(binding.hitTarget, "data-clrs-edge-hitbox-for", entity.identity.id);
            const route = element.getAttribute("d");
            if (route !== null) { writeAttribute(binding.hitTarget, "d", route); }
        }
    }

    /** Enlaza el elemento montado de una figura o flecha. Devuelve cuál es. */
    function link(id, isEdge) {
        const entity = (isEdge ? edges : nodes).get(id);
        const element = isEdge ? view.findEdge(id) : view.findNode(id);
        if (!element || !entity) { return null; }
        // Los finales implícitos no tienen una instrucción propia en la fuente,
        // pero sí materializan un `retornar` al editarlos. Por eso deben
        // conservar interacción aunque todavía no posean `location`.
        if (!view.isDetailed(id) || (!isEdge && !isInteractive(entity))) {
            unlink(element);
            return null;
        }
        let binding = bindings.get(element);
        if (!binding) {
            binding = createBinding(element, id, entity, isEdge);
            bindings.set(element, binding);
        }
        Object.assign(binding, { id, entity });
        if (isEdge) { showEdge(binding); }
        else { showNode(binding); }
        return element;
    }

    // Con la vista en un hueco, o de lejos, no hay nada enlazado: el tabulador
    // entra por el principio del programa.
    function holdEntrance() {
        if (!view.isWindowed()) { return; }
        const some = [...bindings.values()].some(binding => binding.title && binding.id !== order.ids[0]);
        view.keep("entrance", some ? [] : order.ids.slice(0, 1));
    }

    function update(diagram) {
        nodes = new Map(getDiagramNodes(diagram).map(node => [node.id, node]));
        edges = new Map(getDiagramEdges(diagram).map(edge => [edge.identity?.modelId, edge]));
        states.rebind([...nodes.keys()], [...edges.keys()]);
        if (view.isWindowed()) {
            const ids = [diagram, ...diagram.subgraphs ?? []].flatMap(scope => [
                ...scope.edges.filter(isEditableDiagramEntity).map(edge => edge.identity.modelId),
                ...scope.nodes.filter(isInteractive).map(node => node.id)
            ]);
            order = { ids, positions: new Map(ids.map((id, i) => [id, i])) };
        }
        hitLayers = new Map();
        const linked = new Set();
        for (const id of nodes.keys()) { linked.add(link(id, false)); }
        for (const id of edges.keys()) { linked.add(link(id, true)); }
        for (const [element, binding] of [...bindings]) {
            if (element === binding.element && !linked.has(element)) { unlink(element); }
        }
        // El foco puede haber quedado en otra pieza, o en ninguna.
        const focused = svgElement?.ownerDocument?.activeElement;
        holdFocus(bindings.get(focused)?.id ?? null);
        holdEntrance();
    }

    const stopFollowing = view.onMounted(change => {
        for (const { element } of change.removed) { unlink(element); }
        hitLayers = new Map();
        for (const id of change.nodes) { link(id, false); }
        for (const id of change.edges) { link(id, true); }
        holdEntrance();
    });
    update(diagram);
    for (const [type, listener] of Object.entries(listeners)) { svgElement?.addEventListener?.(type, listener); }
    svgElement?.addEventListener?.("mousedown", keepPointer, true);

    return {
        update,
        dispose() {
            stopFollowing();
            for (const [type, listener] of Object.entries(listeners)) { svgElement?.removeEventListener?.(type, listener); }
            svgElement?.removeEventListener?.("mousedown", keepPointer, true);
            states.reset();
            for (const [element, binding] of [...bindings]) { if (element === binding.element) { release(binding); } }
            bindings.clear();
            arrowheads.dispose();
        }
    };
}

/** ¿Forma parte del dibujo, esté montada o no? */
function isDrawn(view, node) {
    return Boolean(node) && view.hasNode(node.id);
}

export function highlightDiagramEntitySelection({
    view,
    diagram,
    identityId = null
}) {
    const states = presentDiagramStates(view);
    const found = identityId ? findDiagramEntityByIdentity(diagram, identityId) : null;
    const entity = isEditableDiagramEntity(found) ? found : null;
    const isNode = entity?.identity.entityType === DIAGRAM_ENTITY_TYPES.NODE;
    const only = id => new Map([[id, { selected: true }]]);

    states.updateNodes({ selected: false }, isNode ? only(entity.id) : new Map());
    states.updateEdges({ selected: false },
        entity && !isNode ? only(entity.identity.modelId) : new Map());

    if (!entity) { return null; }
    const { modelId } = entity.identity;
    return (isNode ? view.hasNode(entity.id) : view.hasEdge(modelId)) ? entity : null;
}

export function highlightDiagramSearch({
    view,
    matches = [],
    activeNodeId = null
}) {
    presentDiagramStates(view).updateNodes({ search: null }, new Map(matches.map(node =>
        [node.id, { search: node.id === activeNodeId ? "active" : "match" }])));

    return activeNodeId == null
        ? null
        : matches.find(node =>
            node.id === activeNodeId
        ) ?? null;
}

const mergeNodes = new WeakMap();

function isMergeNode(diagram, nodeId) {
    if (!mergeNodes.has(diagram)) {
        mergeNodes.set(diagram, new Set(getDiagramNodes(diagram)
            .filter(node => node.type === "merge").map(node => node.id)));
    }
    return mergeNodes.get(diagram).has(nodeId);
}

export function highlightDiagramExecution({
    view,
    diagram,
    steps = [],
    resolvedNodes = null,
    activeIndex = -1,
    status = "idle",
    lastStepFailed = status === "error",
    presentationState = null,
    projection = null
}) {
    const lastIndex = Math.min(
        activeIndex,
        steps.length - 1
    );
    const executionProjection = projection ?? projectDiagramExecutionEdges(
        diagram,
        steps,
        resolvedNodes ?? steps.map(step => findDiagramExecutionNode(diagram, step)),
        lastIndex,
        presentationState
    );
    const activeNode = executionProjection.activeNode;
    const isLast = lastIndex === steps.length - 1;
    const activeFlow = isLast && presentationState?.flow
        ? presentationState.flow
        : steps[lastIndex]?.flow;
    const isError = lastStepFailed && isLast;
    const isWaiting = !isError && ["wait", "paused"].includes(activeFlow?.kind);

    const visited = new Set(executionProjection.visitedNodeIds);
    const nodes = new Map([...visited].map(id =>
        [id, { execution: { visited: true, phase: "visited", live: false } }]));
    if (activeNode) {
        nodes.set(activeNode.id, { execution: {
            visited: visited.has(activeNode.id),
            phase: isError ? "error" : isWaiting ? "waiting" : "active",
            live: status === "running" && isLast && !isWaiting
        } });
    }
    const states = presentDiagramStates(view);
    states.updateNodes({ execution: null }, nodes);
    states.updateEdges({ visited: false, shared: false }, new Map(executionProjection.visited.map(edge =>
        [edge.identity?.modelId, { visited: true, shared: isMergeNode(diagram, edge.target) }])));

    return activeNode;
}

export function highlightDiagramDiagnostics({
    view,
    diagram,
    diagnostics = []
}) {
    const counts = new Map();

    for (const diagnostic of diagnostics) {
        const node =
            findDiagramNodeAtLocation(
                diagram,
                diagnostic?.location
            );

        if (isDrawn(view, node)) {
            counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
        }
    }

    presentDiagramStates(view).updateNodes({ diagnostic: 0 },
        new Map([...counts].map(([id, count]) => [id, { diagnostic: count }])));

    return Object.freeze([...counts.keys()]);
}

export function highlightDiagramCoverage({
    view,
    diagram,
    coverage = null
}) {
    const pointsByNode = new Map();

    for (const point of Array.isArray(coverage?.points) ? coverage.points : []) {
        const node = findDiagramNodeAtLocation(
            diagram,
            point?.location
        );

        if (!isDrawn(view, node)) {
            continue;
        }

        const points = pointsByNode.get(node.id) ?? [];

        points.push(point);
        pointsByNode.set(node.id, points);
    }

    const layer = new Map();
    const result = [];

    for (const [nodeId, points] of pointsByNode) {
        const status = coverageStatus(
            coverage,
            points
        );
        const hits = points.reduce(
            (total, point) =>
                total + point.hitCount,
            0
        );

        layer.set(nodeId, { coverage: {
            status, hits, description: coverageDescription(status, hits)
        } });
        result.push(Object.freeze({
            nodeId,
            status,
            hitCount: hits
        }));
    }

    presentDiagramStates(view).updateNodes({ coverage: null }, layer);

    return Object.freeze(result);
}

function coverageStatus(coverage, points) {
    const anyHit = points.some(point =>
        point.hitCount > 0
    );

    if (!anyHit) {
        return coverage.complete
            ? "uncovered"
            : "unknown";
    }

    const allPointsHit = points.every(point =>
        point.hitCount > 0
    );
    const allOutcomesCovered = points.every(point =>
        !isCoverageCondition(point) ||
        (
            point.outcomeCounts?.true > 0 &&
            point.outcomeCounts?.false > 0
        )
    );

    return allPointsHit && allOutcomesCovered
        ? "covered"
        : "partial";
}

function isCoverageCondition(point) {
    return point.kind === "branch" ||
        point.kind === "loop";
}

function coverageDescription(status, hits) {
    return ({
        covered:
            `Cubierto por las pruebas; ${hits} ejecuciones.`,
        partial:
            `Cobertura parcial; ${hits} ejecuciones.`,
        uncovered:
            "No fue ejecutado por las pruebas.",
        unknown:
            "Sin evidencia concluyente de cobertura."
    })[status];
}

export function highlightDiagramLocation({
    view,
    diagram,
    location
}) {
    const found =
        findDiagramNodeAtLocation(
            diagram,
            location
        );
    const node = isDrawn(view, found) ? found : null;

    presentDiagramStates(view).updateNodes({ location: false },
        new Map(node ? [[node.id, { location: true }]] : []));

    return node;
}

/** `identity` es la de una figura o flecha editable; null si no se edita. */
function describeEditable(element, identity) {
    if (!identity) {
        element.classList.remove(EDITABLE_CLASS);
        for (const name of ["data-clrs-identity-id", "data-clrs-entity-type", "aria-pressed"]) { element.removeAttribute(name); }
        return;
    }
    element.classList.add(EDITABLE_CLASS);
    writeAttribute(element, "data-clrs-identity-id", identity.id);
    writeAttribute(element, "data-clrs-entity-type", identity.entityType);
    // La selección escribe después su propio valor.
    if (element.getAttribute("aria-pressed") == null) { element.setAttribute("aria-pressed", "false"); }
}

// Todas las zonas ampliadas quedan debajo de todos los trazos visibles. Junto a
// una unión, la zona de una flecha no debe tapar la línea de su vecina.
function createEdgeHitTarget(element, layers) {
    const parent = element?.parentNode;

    if (
        typeof element?.cloneNode !==
            "function" ||
        typeof parent?.insertBefore !==
            "function"
    ) {
        return null;
    }

    const hitTarget = element.cloneNode(false);

    for (const attribute of [
        "marker-end",
        "role",
        "tabindex",
        "aria-label",
        "aria-pressed",
        "data-clrs-identity-id",
        "data-clrs-entity-type"
    ]) {
        hitTarget.removeAttribute?.(attribute);
    }

    hitTarget.classList?.remove(
        EDGE_EDITABLE_CLASS,
        "clrs-diagram-entity-selected"
    );
    hitTarget.classList?.add(
        EDITABLE_CLASS,
        EDGE_HITBOX_CLASS
    );
    hitTarget.setAttribute?.(
        "aria-hidden",
        "true"
    );
    hitTarget.setAttribute?.(
        "focusable",
        "false"
    );
    if (!layers.has(parent)) {
        let first = parent.firstChild ?? element;
        while (first?.classList?.contains(EDGE_HITBOX_CLASS)) { first = first.nextSibling; }
        layers.set(parent, first);
    }
    parent.insertBefore(hitTarget, layers.get(parent));

    return hitTarget;
}

function getEditableNodeLabel(node) {
    return (
        `Editar figura ${getFigureLabel(
            node.identity?.figure
        )}: ${String(node.label ?? "").replaceAll("\n", ", ")}. ` +
        getLocationLabel(node.location)
    );
}

// Sin ver el dibujo, sólo el origen y el destino distinguen una flecha de otra.
function getEditableEdgeLabel(edge, describeEnd) {
    const branch = edge.label ? `, rama ${edge.label}` : "";

    return `Insertar una figura entre ${describeEnd(edge.source)} y ${describeEnd(edge.target)}${branch}`;
}

function getFigureLabel(figure) {
    return ({
        return: "retorno",
        assignment: "proceso",
        read: "entrada",
        write: "salida",
        if: "decisión",
        while: "decisión en bucle",
        "for-to": "preparación ascendente",
        "for-downto":
            "preparación descendente",
        "function-call": "subproceso",
        "structure-declaration": "tipo de dato"
    })[figure] ?? "de diagrama";
}

function describeNodeAction(node) {
    return isEditableDiagramEntity(node) ? getEditableNodeLabel(node) : getAccessibleLabel(node);
}

function describeNodeTitle(node) {
    return (isEditableDiagramEntity(node) ? "Seleccionar figura para editar. " : "") + getLocationLabel(node.location);
}

function getAccessibleLabel(node) {
    return (
        `${String(node.label ?? node.type).replaceAll("\n", ", ")}. ` +
        getLocationLabel(node.location)
    );
}

function getLocationLabel(location) {
    if (location?.startLine == null) {
        return "Sin instrucción asociada todavía";
    }

    return (
        `Línea ${location.startLine}, ` +
        `columna ${location.startColumn ?? 1}`
    );
}

function appendTitle(element, label = "") {
    const document = element.ownerDocument;

    if (
        typeof document?.createElementNS !==
        "function"
    ) {
        return null;
    }

    const title = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "title"
    );

    title.textContent = label;
    title.setAttribute(
        "data-clrs-location-title",
        "true"
    );
    element.prepend(title);

    return title;
}
