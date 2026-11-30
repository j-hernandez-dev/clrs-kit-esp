export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
export const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

const SVG_ELEMENTS = new Set([
    "svg", "g", "defs", "style", "title", "desc", "path", "polygon", "polyline", "line",
    "circle", "ellipse", "rect", "text", "tspan", "marker", "clipPath", "mask",
    "linearGradient", "radialGradient", "stop", "filter", "feDropShadow", "feGaussianBlur", "feOffset",
    "feComposite", "feMerge", "feMergeNode", "feFlood", "feBlend", "feColorMatrix"
]);
const LABEL_ELEMENTS = new Set(["div", "span", "p", "br", "b", "strong", "i", "em", "code", "s", "sub", "sup"]);
const SVG_ATTRIBUTES = new Set([
    "class", "id", "version", "style", "role", "aria-labelledby", "aria-describedby", "aria-roledescription", "aria-hidden",
    "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "dx", "dy", "rx", "ry", "r", "d", "points",
    "transform", "viewBox", "preserveAspectRatio", "vector-effect", "overflow", "display", "visibility", "opacity", "color",
    "fill", "fill-opacity", "fill-rule", "stroke", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin",
    "stroke-miterlimit", "stroke-width", "stroke-opacity", "marker-start", "marker-mid", "marker-end", "markerWidth",
    "markerHeight", "markerUnits", "refX", "refY", "orient", "font-family", "font-weight", "font-size", "font-style",
    "text-anchor", "dominant-baseline", "alignment-baseline", "textLength", "lengthAdjust", "letter-spacing",
    "clip-path", "clipPathUnits", "clip-rule", "mask", "maskUnits", "maskContentUnits", "pointer-events", "filter",
    "filterUnits", "primitiveUnits", "stdDeviation", "in", "in2", "result", "operator", "mode", "values", "type",
    "flood-color", "flood-opacity", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "spreadMethod"
]);
const LABEL_ATTRIBUTES = new Set(["class", "style", "title", "dir"]);
const REFERENCE_ATTRIBUTES = new Set(["fill", "stroke", "marker-start", "marker-mid", "marker-end", "clip-path", "mask", "filter"]);
const CSS_FUNCTION = /(?<![\w-])([\w-]+)\s*\(/gu;
const LOCAL_URL = /\burl\(\s*(?:#[\w:.-]+|"#[\w:.-]+"|'#[\w:.-]+')\s*\)/giu;
const SAFE_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "calc", "min", "max", "clamp", "cubic-bezier", "steps",
    "drop-shadow",
    "translate", "translatex", "translatey", "matrix", "scale", "scalex", "scaley", "rotate", "skew", "skewx", "skewy",
    "not", "is", "where", "nth-child", "nth-of-type"]);

export function isDiagramSvgElement(namespace, name, { preview = false, inLabel = false } = {}) {
    if (inLabel) { return preview && namespace === XHTML_NAMESPACE && LABEL_ELEMENTS.has(name); }
    return namespace === SVG_NAMESPACE && (SVG_ELEMENTS.has(name) || (preview && name === "foreignObject"));
}

/** Restringe el CSS a presentación sin carga externa ni escapes CSS. */
export function isDiagramSvgStyle(value, sheet = false) {
    if (typeof value !== "string" || value.length > (sheet ? 128 * 1024 : 8192) ||
        /[\\<&\u0000]/u.test(value) || value.includes("/*") || (!sheet && /[{}@]/u.test(value))) { return false; }
    // Mermaid incluye estas dos animaciones locales en el tema base.
    const normalized = value.replace(/@keyframes\s+(?:edge-animation-frame|dash)\s*(?=\{)/gu, "");
    if (normalized.includes("@")) { return false; }
    const css = normalized.replace(LOCAL_URL, "none");
    return !/(?:\/\/|\b(?:https?|data|blob|file|javascript)\s*:)/iu.test(css) &&
        [...css.matchAll(CSS_FUNCTION)].every(match => SAFE_FUNCTIONS.has(match[1].toLowerCase()));
}

export function isDiagramSvgAttribute(namespace, name, value, inLabel = false) {
    if (namespace === "http://www.w3.org/2000/xmlns/") {
        return (name === "xmlns" && value === (inLabel ? XHTML_NAMESPACE : SVG_NAMESPACE)) ||
            (name === "xmlns:xlink" && value === "http://www.w3.org/1999/xlink");
    }
    if (namespace === "http://www.w3.org/XML/1998/namespace") {
        return name === "xml:space" && /^(?:default|preserve)$/u.test(value);
    }
    if (namespace || !(inLabel ? LABEL_ATTRIBUTES : SVG_ATTRIBUTES).has(name) && !(!inLabel && /^data-[a-z0-9_-]+$/u.test(name))) {
        return false;
    }
    if (name === "style") { return isDiagramSvgStyle(value); }
    // Las referencias SVG legítimas apuntan a marcadores/gradientes del propio árbol.
    if (REFERENCE_ATTRIBUTES.has(name)) { return isDiagramSvgStyle(value) && !/['"/\\]/u.test(value.replace(LOCAL_URL, "")); }
    return true;
}
