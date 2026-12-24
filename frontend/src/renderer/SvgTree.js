import { SVG_NAMESPACE } from "../../../src/api/shared/webview.js";

const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const NOTHING = Object.freeze([]);

/**
 * Describe un elemento SVG sin crearlo. `content` es su texto o la lista de sus
 * hijos. `key` lo reconoce entre sus hermanos en la descripción siguiente; sin
 * ella cuenta su posición. `common` son los atributos que comparte con otros
 * muchos elementos: el mismo objeto no se compara ni se copia. Un atributo cuyo
 * nombre empieza por `--` es una propiedad CSS: la política del Webview no
 * admite el atributo `style`.
 */
export function svg(name, attributes, { content = NOTHING, key = null, common = NOTHING } = {}) {
    return { name, attributes, content, key, common, element: null };
}

function write(element, name, value) {
    if (name.startsWith("--")) { element.style.setProperty(name, value); }
    else if (name.startsWith("xml:")) { element.setAttributeNS(XML_NAMESPACE, name, value); }
    else { element.setAttribute(name, String(value)); }
}

/** Crea los elementos descritos. Cada descripción guarda el suyo en `element`. */
export function mountSvg(document, item) {
    const element = document.createElementNS(SVG_NAMESPACE, item.name);
    for (const attributes of [item.common, item.attributes]) {
        for (const name of Object.keys(attributes)) { write(element, name, attributes[name]); }
    }
    if (typeof item.content === "string") { element.textContent = item.content; }
    else { for (const child of item.content) { element.appendChild(mountSvg(document, child)); } }
    item.element = element;
    return element;
}

function patchAttributes(element, before, after) {
    if (before === after) { return; }
    for (const name of Object.keys(after)) {
        if (before[name] !== after[name]) { write(element, name, after[name]); }
    }
    for (const name of Object.keys(before)) {
        if (!Object.hasOwn(after, name)) { element.removeAttribute(name); }
    }
}

/** Una descripción que ya no está montada no debe retener sus elementos. */
function forget(item) {
    item.element = null;
    if (typeof item.content !== "string") { for (const child of item.content) { forget(child); } }
}

/**
 * Lleva los elementos de `previous` al estado que describe `next`. Compara las
 * dos descripciones, no el documento: lo que añadieron la interacción y los
 * estados (clases, títulos, anillos, zonas de clic) no se lee ni se retira.
 */
export function patchSvg(document, previous, next) {
    // La misma descripción sigue montada: no hay nada que comparar.
    if (previous === next) { return; }
    const { element } = previous;
    previous.element = null;
    next.element = element;
    patchAttributes(element, previous.common, next.common);
    patchAttributes(element, previous.attributes, next.attributes);
    if (typeof next.content === "string") {
        if (previous.content !== next.content) { element.textContent = next.content; }
    } else { patchChildren(document, element, previous.content, next.content); }
}

function patchChildren(document, parent, previous, next) {
    const keyOf = (child, i) => child.key ?? i + child.name;
    const pending = new Map(previous.map((child, i) => [keyOf(child, i), child]));
    // Los elementos propios que continúan, en el orden en que están.
    const elements = new Map(previous.map(child => [child, child.element]));
    for (const [i, child] of next.entries()) {
        const key = keyOf(child, i);
        const known = pending.get(key);
        if (known) {
            pending.delete(key);
            patchSvg(document, known, child);
        } else { mountSvg(document, child); }
    }
    for (const child of pending.values()) {
        elements.delete(child);
        child.element.remove();
        forget(child);
    }

    // Sólo se mueve lo nuevo y lo que cambió de orden. Lo ajeno que haya entre
    // los propios elementos se queda donde estaba.
    const order = [...elements.values()];
    const kept = new Set(order);
    let cursor = 0, last = null;
    for (const { element } of next) {
        if (order[cursor] === element) { cursor++; }
        else {
            if (kept.has(element)) { order.splice(order.indexOf(element, cursor), 1); }
            parent.insertBefore(element, last ? last.nextSibling : order[cursor] ?? null);
        }
        last = element;
    }
}
