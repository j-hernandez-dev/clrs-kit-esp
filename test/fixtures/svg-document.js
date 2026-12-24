import assert from "node:assert/strict";
import { SVG_NAMESPACE, isDiagramSvgAttribute, isDiagramSvgElement } from "../../src/api/shared/webview.js";

// Sólo tienen sentido en el panel.
const PANEL_ONLY = new Set(["fill=context-stroke", "pointer-events=none"]);

/**
 * Doble mínimo del DOM para el dibujo SVG. Sólo acepta primitivas de la política
 * del Host. Un documento `portable` rechaza además lo que pertenece al panel, como
 * las propiedades CSS. `writes` cuenta lo que se escribe.
 */
export function createSvgDocument({ portable = false } = {}) {
    const document = {
        writes: { created: 0, attributes: 0, texts: 0, moved: 0, removed: 0 },
        createElementNS(ns, name) {
            assert.equal(ns, SVG_NAMESPACE);
            assert.ok(isDiagramSvgElement(ns, name), name);
            document.writes.created++;
            return new Element(document, name, portable);
        }
    };
    return document;
}

class Element {
    attrs = {};
    vars = {};
    children = [];
    parentNode = null;
    #text;

    constructor(ownerDocument, name, portable) {
        Object.assign(this, { ownerDocument, name });
        this.portable = portable;
        this.style = { setProperty: (key, value) => {
            assert.ok(!portable && key.startsWith("--"), key);
            ownerDocument.writes.attributes++;
            this.vars[key] = value;
        } };
    }
    get textContent() { return this.#text; }
    set textContent(value) {
        this.ownerDocument.writes.texts++;
        this.#text = value;
    }
    setAttributeNS(namespace, key, value) {
        assert.ok((!this.portable && PANEL_ONLY.has(`${key}=${value}`)) || isDiagramSvgAttribute(namespace, key, value), key + "=" + value);
        this.ownerDocument.writes.attributes++;
        this.attrs[key] = value;
    }
    setAttribute(key, value) { this.setAttributeNS(null, key, value); }
    removeAttribute(key) {
        this.ownerDocument.writes.attributes++;
        delete this.attrs[key];
    }
    appendChild(child) { this.insertBefore(child, null); }
    insertBefore(child, reference) {
        if (child.parentNode) { child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1); }
        const at = reference ? this.children.indexOf(reference) : this.children.length;
        assert.ok(at >= 0, "La referencia es un hermano");
        this.children.splice(at, 0, child);
        child.parentNode = this;
        this.ownerDocument.writes.moved++;
    }
    remove() {
        this.ownerDocument.writes.removed++;
        this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
        this.parentNode = null;
    }
    get nextSibling() { return this.parentNode.children[this.parentNode.children.indexOf(this) + 1] ?? null; }
}

// Compara dibujos completos salvo los identificadores propios de cada vista.
export const flatten = ({ name, attrs, vars, children, textContent }) => ({
    name, textContent, vars: { ...vars }, attrs: Object.fromEntries(Object.entries(attrs).sort().map(([key, value]) =>
        [key, String(value).replace(/diagram-[\da-f-]{36}/gu, "diagram")])),
    children: children.map(flatten)
});

/** Elementos montados de cada figura y flecha, en el orden de la escena. */
export function mountedPieces(drawing, { groups }) {
    const index = (kind, find) => new Map(groups.flatMap(group => group[kind])
        .map(({ id }) => [id, find(id)]).filter(([, element]) => element));
    return { nodes: index("nodes", drawing.findNode), edges: index("edges", drawing.findEdge) };
}
