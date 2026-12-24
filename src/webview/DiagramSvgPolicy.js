export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// Lo que escribe el dibujo del diagrama y nada más: sin hojas de estilo, HTML,
// imágenes, enlaces, filtros ni scripts.
const ELEMENTS = new Set(["svg", "g", "defs", "title", "path", "polygon", "circle", "rect", "text", "tspan", "marker"]);
const ATTRIBUTES = new Set([
    "class", "id", "aria-labelledby", "width", "height", "x", "y", "cx", "cy", "r", "rx", "ry", "d", "points", "transform", "viewBox",
    "fill", "stroke", "stroke-width", "stroke-linejoin", "marker-end", "markerWidth", "markerHeight", "markerUnits", "refX", "refY",
    "orient", "font-family", "font-size", "font-weight", "text-rendering", "text-anchor", "textLength", "lengthAdjust"
]);
const PAINT = /^(?:none|#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8}))$/iu;
// Una punta de flecha del propio árbol.
const LOCAL_REFERENCE = /^url\(#[\w:.-]+\)$/u;

export function isDiagramSvgElement(namespace, name) { return namespace === SVG_NAMESPACE && ELEMENTS.has(name); }

export function isDiagramSvgAttribute(namespace, name, value) {
    if (namespace === "http://www.w3.org/2000/xmlns/") { return name === "xmlns" && value === SVG_NAMESPACE; }
    if (namespace === "http://www.w3.org/XML/1998/namespace") { return name === "xml:space" && value === "preserve"; }
    if (namespace || !ATTRIBUTES.has(name)) { return false; }
    if (name === "fill" || name === "stroke") { return PAINT.test(value); }
    return name !== "marker-end" || LOCAL_REFERENCE.test(value);
}

// XML 1.0 no admite caracteres de control ni sustitutos sueltos, tampoco como
// entidad. Un solo carácter así impide abrir el archivo entero.
const INVALID_XML_CHARACTER = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

export function hasInvalidXmlCharacter(text) { return text.search(INVALID_XML_CHARACTER) >= 0; }

/** Un literal CLRS puede contenerlos: se ven como «�», igual que un texto dañado. */
export function replaceInvalidXmlCharacters(text) { return text.replace(INVALID_XML_CHARACTER, "\uFFFD"); }
