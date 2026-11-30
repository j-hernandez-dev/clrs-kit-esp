import { SVG_NAMESPACE, isDiagramSvgAttribute, isDiagramSvgElement, isDiagramSvgStyle } from "../../../src/api/shared/webview.js";

/** Analiza en un template inerte y sólo inserta un árbol SVG de presentación. */
export function parseDiagramSvgPreview(document, source, id) {
    const template = document.createElement("template");
    template.innerHTML = source;
    const root = template.content.firstElementChild;
    if (template.content.childElementCount !== 1 || root?.namespaceURI !== SVG_NAMESPACE ||
        root.localName !== "svg" || root.id !== id) { return null; }

    function filter(element, inLabel = false) {
        for (const attribute of [...element.attributes]) {
            if (!isDiagramSvgAttribute(attribute.namespaceURI, attribute.name, attribute.value, inLabel)) {
                element.removeAttributeNode(attribute);
            }
        }
        const labels = inLabel || element.localName === "foreignObject";
        for (const child of [...element.children]) {
            if (!isDiagramSvgElement(child.namespaceURI, child.localName, { preview: true, inLabel: labels }) ||
                (child.localName === "style" && !isDiagramSvgStyle(child.textContent, true))) {
                child.remove();
            } else {
                filter(child, labels);
            }
        }
    }
    filter(root);
    return root;
}
