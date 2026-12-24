import { NODE_SHAPES_SELECTOR, createTransientGroup, presentDiagramStates } from "../presentation/DiagramStatePresenter.js";
import { ARROW_REACH } from "../renderer/ArrowShape.js";

export const DIAGRAM_PLAYBACK_DURATIONS = Object.freeze({
    5000: 4200,
    900: 800,
    500: 480,
    250: 240
});
/** Parte de la duración en la que el flujo ya está en la figura. */
export const DIAGRAM_PLAYBACK_ARRIVAL = 0.4;

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
// Arranca y llega con suavidad. `timeAt` es su inversa aproximada.
const TRAVEL_EASING = "cubic-bezier(0.37, 0, 0.63, 1)";
const timeAt = progress => Math.acos(1 - 2 * Math.min(1, Math.max(0, progress))) / Math.PI;
// Capas del cometa, de atrás hacia delante, y la parte de la cola que ocupan.
// Superpuestas forman una estela que se afila sin necesitar filtros.
const COMET = Object.freeze({ halo: 0.7, tail: 1, body: 0.45, core: 0.2 });
const CONTACT_SAMPLES = 72;

export function getDiagramPlaybackDuration(speed) {
    return DIAGRAM_PLAYBACK_DURATIONS[speed] ??
        DIAGRAM_PLAYBACK_DURATIONS[500];
}

/**
 * Un solo recorrido para todas las flechas del paso, hasta el contacto con la
 * figura. Entre dos hay una unión: el cometa la cruza sin detenerse.
 */
function joinRoutes(paths) {
    const last = paths.at(-1);
    const total = last.getTotalLength();
    const end = last.getPointAtLength(total);
    const before = last.getPointAtLength(Math.max(0, total - 0.5));
    const step = Math.hypot(end.x - before.x, end.y - before.y) || 1;
    const contact = {
        x: end.x + (end.x - before.x) / step * ARROW_REACH,
        y: end.y + (end.y - before.y) / step * ARROW_REACH
    };
    const joined = paths.map(path => path.getAttribute("d")).join(" ").replace(/(?!^)M/gu, "L");
    return { d: `${joined} L${contact.x} ${contact.y}`, contact };
}

function addShape(source, parent, name) {
    const shape = source.cloneNode(false);
    for (const { name: attribute } of [...shape.attributes]) {
        if (/^(?:class|id|style|role|tabindex|fill.*|stroke.*|aria-.*|data-.*)$/u.test(attribute)) { shape.removeAttribute(attribute); }
    }
    shape.setAttribute("class", "clrs-diagram-playback-" + name);
    parent.appendChild(shape);
    return shape;
}

/** Punto del contorno más próximo al contacto, como distancia recorrida sobre él. */
function locateContact(outline, length, { x, y }) {
    let best = 0, nearest = Infinity;
    for (let i = 0; i < CONTACT_SAMPLES; i++) {
        const at = length * i / CONTACT_SAMPLES;
        const point = outline.getPointAtLength(at);
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < nearest) { [best, nearest] = [at, distance]; }
    }
    return best;
}

/**
 * El flujo pasa de una figura a la siguiente: un cometa recorre la flecha y la
 * enciende a su paso; al llegar, la luz rodea el contorno desde el punto de
 * contacto y se disipa en una onda. Es sólo presentación: nunca bloquea ni
 * reprograma la traza.
 */
export function createDiagramPlaybackAnimation(view) {
    const svgElement = view?.svgElement;
    const pending = new Set();
    const reducedMotion = () => svgElement?.ownerDocument?.defaultView
        ?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    function track(animation, cleanup = () => {}) {
        const cancel = () => { animation.cancel(); cleanup(); pending.delete(cancel); };
        pending.add(cancel);
        return animation.finished.then(() => {
            pending.delete(cancel); cleanup(); return true;
        }, () => { pending.delete(cancel); cleanup(); return false; });
    }

    function travel(paths, isNew, duration, absorption, held) {
        const [first] = paths;
        const { d, contact } = joinRoutes(paths);
        const group = createTransientGroup(first.ownerDocument, "clrs-diagram-playback-comet");
        const layer = name => {
            const path = first.ownerDocument.createElementNS(SVG_NAMESPACE, "path");
            path.setAttribute("d", d);
            path.setAttribute("class", "clrs-diagram-playback-" + name);
            group.appendChild(path);
            return path;
        };
        first.parentNode.appendChild(group);
        const length = layer("trace").getTotalLength();
        const trace = group.firstChild;
        const completions = [];

        // La flecha se enciende detrás del cometa. Una ya recorrida, como en la
        // segunda vuelta de un ciclo, sigue encendida.
        trace.style.strokeDasharray = `${length} ${length}`;
        completions.push(track(trace.animate([
            { strokeDashoffset: String(length), easing: TRAVEL_EASING },
            { strokeDashoffset: String(ARROW_REACH) }
        ], { duration, fill: "both" })));

        const reach = Math.min(110, Math.max(24, length * 0.5));
        for (const [name, share] of Object.entries(COMET)) {
            const path = layer(name), dash = reach * share;
            path.style.strokeDasharray = `${dash} ${length + dash}`;
            completions.push(track(path.animate([
                { strokeDashoffset: String(dash), easing: TRAVEL_EASING },
                { strokeDashoffset: String(dash - length), offset: duration / (duration + absorption) },
                // La cola termina de entrar en la figura.
                { strokeDashoffset: String(-length) }
            ], { duration: duration + absorption, fill: "both" })));
        }

        let covered = 0;
        for (const [i, path] of paths.entries()) {
            covered += path.getTotalLength() + ARROW_REACH;
            if (!isNew[i]) { continue; }
            // Sin fotogramas: sólo marca el momento en que el cometa la termina.
            completions.push(track(group.animate([], { duration: duration * timeAt(covered / length) }), () => held.releaseEdge(i)));
        }
        return { completions, contact, dispose: () => group.remove() };
    }

    function arrive(targetId, contact, delay, duration, held) {
        const element = view.findNode(targetId);
        const outline = element?.querySelector?.(NODE_SHAPES_SELECTOR);
        const length = outline?.animate && outline.getTotalLength ? outline.getTotalLength() : 0;
        if (!(length > 0)) { return { completions: [], dispose() {} }; }
        const box = view.getNodeBox(targetId);
        const from = locateContact(outline, length, contact
            ? { x: contact.x - box.x, y: contact.y - box.y } : { x: box.width / 2, y: 0 });
        const wave = createTransientGroup(outline.ownerDocument, "clrs-diagram-playback-arrival");
        const light = createTransientGroup(outline.ownerDocument, "clrs-diagram-playback-arrival");
        outline.parentNode.insertBefore(wave, outline.parentNode.firstChild);
        outline.parentNode.insertBefore(light, outline.nextSibling);

        const surround = duration * 0.6;
        // Dos trazos que parten del contacto, uno por cada lado, y se encuentran
        // enfrente. El patrón se repite con el perímetro: cruza su origen.
        const wrap = [
            { opacity: 1, strokeDasharray: `0 ${length}`, strokeDashoffset: String(-from) },
            { opacity: 1, strokeDasharray: `${length} 0`, strokeDashoffset: String(length / 2 - from) }
        ];
        const completions = [
            track(addShape(outline, light, "flash").animate([{ fillOpacity: 0 }, { fillOpacity: 0.32, offset: 0.35 }, { fillOpacity: 0 }],
                { duration, delay, easing: "ease-out" })),
            track(addShape(outline, light, "wrap").animate(wrap, { duration: surround, delay, easing: "ease-out", fill: "forwards" }),
                () => held.releaseNode()),
            track(addShape(outline, light, "spark").animate(
                [wrap[0], { ...wrap[1], offset: 0.6 }, { ...wrap[1], opacity: 0 }], { duration, delay, easing: "ease-out" })),
            track(addShape(outline, wave, "wave").animate(
                [{ strokeWidth: "5px", strokeOpacity: 0.65 }, { strokeWidth: "34px", strokeOpacity: 0 }],
                { duration: duration - surround / 2, delay: delay + surround / 2, easing: "ease-out" }))
        ];
        return { completions, dispose() { wave.remove(); light.remove(); } };
    }

    return {
        /** `known`: flechas que ya se habían recorrido antes de este paso. */
        async play(edges, targetId, totalDuration = DIAGRAM_PLAYBACK_DURATIONS[500], { known = [] } = {}) {
            // Un nuevo avance sustituye por completo la presentación del
            // anterior. Así, varios clics rápidos no dejan cometas o destellos
            // pertenecientes a un prefijo que ya no es el activo.
            for (const cancel of [...pending]) { cancel(); }
            if (reducedMotion()) { return; }
            const ids = edges.map(edge => edge.identity?.modelId);
            // En un diagrama grande la flecha recorrida puede no estar montada.
            view?.keep("playback", [...ids, targetId].filter(Boolean));
            const paths = ids.map(id => view?.findEdge(id));
            if (paths.some(path => !path?.animate || !(path.getTotalLength?.() > 0))) { return; }

            // Todo se programa a la vez, sin esperar una parte por otra: dura lo
            // pactado aunque se retrase un fotograma, y cancelar retira también
            // lo que aún no empezó.
            const arrival = totalDuration * DIAGRAM_PLAYBACK_ARRIVAL;
            const duration = paths.length ? totalDuration - arrival : 0;
            const isNew = edges.map(edge => !known.includes(edge));
            // Hasta que llega el flujo, la figura y las flechas se ven como antes.
            const held = presentDiagramStates(view).hold(targetId, ids.filter((_, i) => isNew[i]));
            const parts = [];
            const dispose = () => {
                if (!pending.delete(dispose)) { return; }
                for (const part of parts) { part.dispose(); }
                held.release();
            };
            pending.add(dispose);
            if (paths.length) {
                parts.push(travel(paths, isNew, duration, arrival / 2,
                    { releaseEdge: i => held.releaseEdge(ids[i]) }));
            }
            parts.push(arrive(targetId, parts[0]?.contact, duration, arrival, held));
            await Promise.all(parts.flatMap(({ completions }) => completions));
            dispose();
        },
        cancel() {
            for (const cancel of [...pending]) { cancel(); }
            view?.keep("playback", []);
        }
    };
}
