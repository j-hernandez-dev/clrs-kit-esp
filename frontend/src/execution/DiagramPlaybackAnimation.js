import { NODE_SHAPES_SELECTOR } from "../presentation/DiagramStatePresenter.js";

export const DIAGRAM_PLAYBACK_DURATIONS = Object.freeze({
    900: 650,
    500: 450,
    250: 250
});
export const DIAGRAM_PLAYBACK_ARRIVAL_MS = 100;

export function getDiagramPlaybackDuration(speed) {
    return DIAGRAM_PLAYBACK_DURATIONS[speed] ??
        DIAGRAM_PLAYBACK_DURATIONS[500];
}

/** Animaciones de presentación: nunca bloquean ni reprograman la traza. */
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
    return {
        async play(edges, targetId, totalDuration = DIAGRAM_PLAYBACK_DURATIONS[500]) {
            // Un nuevo avance sustituye por completo la presentación del
            // anterior. Así, varios clics rápidos no dejan pulsos o destellos
            // pertenecientes a un prefijo que ya no es el activo.
            for (const cancel of [...pending]) { cancel(); }
            if (reducedMotion()) { return; }
            // En un diagrama grande la flecha recorrida puede no estar montada.
            view?.keep("playback", [...edges.map(edge => edge.identity?.modelId), targetId].filter(Boolean));
            const paths = edges.map(edge => view?.findEdge(edge.identity?.modelId));
            if (paths.some(path => !path?.animate || !path?.getTotalLength)) { return; }
            const lengths = paths.map(path => path.getTotalLength());
            const total = lengths.reduce((sum, length) => sum + length, 0);
            if (paths.length > 0 && !(Number.isFinite(total) && total > 0)) { return; }

            // Los pulsos y el destello se programan juntos, sin esperar uno por
            // otro: la secuencia dura lo pactado aunque se retrase un fotograma,
            // y cancelar retira también lo que aún no empezó.
            const pulseDuration = paths.length > 0 ? Math.max(1, totalDuration - DIAGRAM_PLAYBACK_ARRIVAL_MS) : 0;
            let delay = 0;
            const completions = paths.map((path, index) => {
                const pulse = path.cloneNode(false), length = lengths[index];
                for (const attribute of [...pulse.attributes]) {
                    if (!["d", "transform"].includes(attribute.name)) { pulse.removeAttribute(attribute.name); }
                }
                pulse.setAttribute("class", "clrs-diagram-playback-pulse");
                pulse.setAttribute("data-clrs-transient", "true");
                pulse.setAttribute("aria-hidden", "true");
                const dash = Math.max(1, length * 0.15);
                pulse.style.strokeDasharray = `${dash} ${length + dash}`;
                pulse.style.opacity = "0";
                path.parentNode.appendChild(pulse);
                const duration = pulseDuration * length / total;
                const animation = pulse.animate([
                    { strokeDashoffset: String(dash), opacity: 0 },
                    { opacity: 1, offset: 0.12 },
                    { opacity: 1, offset: 0.88 },
                    { strokeDashoffset: String(-length), opacity: 0 }
                ], { duration, delay, easing: "linear" });
                delay += duration;
                return track(animation, () => pulse.remove());
            });

            // Los saltos entre ámbitos pertenecen a la secuencia visual pero
            // deliberadamente no inventan una flecha entre ámbitos. Aun sin aristas,
            // el destino recibe el mismo destello inequívoco de llegada. Parte del
            // brillo que tenga la figura y vuelve a él.
            const color = svgElement?.ownerDocument?.defaultView?.getComputedStyle?.(svgElement)
                .getPropertyValue("--diagram-state-success").trim() || "#73c991";
            for (const shape of view?.findNode(targetId)?.querySelectorAll?.(NODE_SHAPES_SELECTOR) ?? []) {
                if (!shape.animate) { continue; }
                completions.push(track(shape.animate([{ filter: `drop-shadow(0 0 10px ${color})`, offset: 0.3 }],
                    { duration: DIAGRAM_PLAYBACK_ARRIVAL_MS, delay: pulseDuration, easing: "ease-out" })));
            }
            await Promise.all(completions);
        },
        cancel() {
            for (const cancel of [...pending]) { cancel(); }
            view?.keep("playback", []);
        }
    };
}
