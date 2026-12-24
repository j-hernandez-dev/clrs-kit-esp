const COPY_CLASS = "clrs-diagram-edge-marker";
const REASON_CLASSES = Object.freeze({
    hover: "clrs-diagram-edge-marker-active", focus: "clrs-diagram-edge-marker-active",
    selected: "clrs-diagram-edge-marker-selected", visited: "clrs-diagram-execution-visited"
});
const controllers = new WeakMap();
let sequence = 0;

/**
 * Puntas de flecha resaltadas. En reposo todas las flechas comparten la punta del
 * dibujo; sólo la que se señala, se enfoca o se selecciona recibe una copia, que
 * puede crecer sin afectar a las demás. Un recorrido ejecutado no la necesita: la
 * punta compartida toma el color de su línea.
 */
function createArrowheads(svgElement) {
    const entries = new Map();

    function copyTip(element) {
        const attribute = element.getAttribute("marker-end");
        const id = /^url\(#(.+)\)$/u.exec(attribute)?.[1];
        const source = [...svgElement.querySelectorAll("marker")].find(marker => marker.getAttribute("id") === id);
        if (!source) { return null; }

        const marker = source.cloneNode(true);
        const copyId = `${id}-clrs-${++sequence}`;
        marker.setAttribute("id", copyId);
        marker.setAttribute("overflow", "visible");
        marker.classList.add(COPY_CLASS);
        source.parentNode.appendChild(marker);
        element.setAttribute("marker-end", `url(#${copyId})`);
        // Sin un estilo previo no habría desde dónde animar el primer resalte.
        void element.ownerDocument?.defaultView?.getComputedStyle(marker.firstElementChild).transform;
        return {
            marker,
            dispose() {
                element.setAttribute("marker-end", attribute);
                marker.remove();
            }
        };
    }

    function release(element) {
        entries.get(element)?.copy?.dispose();
        entries.delete(element);
    }

    return {
        /** `reason`: hover, focus, selected o visited. */
        set(element, reason, on) {
            let entry = entries.get(element);
            if (!entry) {
                if (!on) { return; }
                entry = { reasons: new Set(), copy: null };
                entries.set(element, entry);
            }
            const { reasons } = entry;
            if (on) { reasons.add(reason); }
            else { reasons.delete(reason); }
            const grows = reasons.size > (reasons.has("visited") ? 1 : 0);
            if (!entry.copy && grows) { entry.copy = copyTip(element); }
            const classes = new Set([...reasons].map(name => REASON_CLASSES[name]));
            for (const name of new Set(Object.values(REASON_CLASSES))) { entry.copy?.marker.classList.toggle(name, classes.has(name)); }
        },
        release,
        dispose() { for (const element of [...entries.keys()]) { release(element); } }
    };
}

/** Un controlador por vista, compartido por la interacción y los estados. */
export function presentArrowheads(view) {
    if (!controllers.has(view)) { controllers.set(view, createArrowheads(view.svgElement)); }
    return controllers.get(view);
}
