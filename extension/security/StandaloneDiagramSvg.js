import sax from "sax";
import { MAX_DIAGRAM_SVG_UNITS, SVG_NAMESPACE, isDiagramSvgAttribute, isDiagramSvgElement, isDiagramSvgStyle } from "../../src/api/shared/webview.js";
import { ApplicationError } from "../../src/api/shared/application.js";

/** El SVG se guardará fuera de VS Code, donde no tendrá la CSP del webview. */
export function assertStandaloneDiagramSvg(source) {
    const reject = () => { throw ApplicationError.invalidRequest("El diagrama no produjo un SVG autónomo válido y seguro."); };
    if (typeof source !== "string" || source.length > MAX_DIAGRAM_SVG_UNITS) { reject(); }
    const xml = source.trim().replace(/^<\?xml\s+version="1\.0"\s+encoding="UTF-8"\?>\s*/u, "");
    const parser = sax.parser(true, { xmlns: true, strictEntities: true });
    const stack = [];
    let rootSeen = false;
    let elements = 0;
    let css = "";

    parser.onerror = reject;
    parser.ondoctype = reject;
    parser.onprocessinginstruction = reject;
    parser.oncdata = reject;
    parser.onopentag = element => {
        if (++elements > 150_000 || stack.length >= 72 || !isDiagramSvgElement(element.uri, element.local) ||
            element.prefix || stack.at(-1) === "style") { reject(); }
        if (stack.length === 0) {
            const bounds = element.attributes.viewBox?.value?.trim().split(/[\s,]+/u).map(Number);
            if (rootSeen || element.local !== "svg" || element.uri !== SVG_NAMESPACE || bounds?.length !== 4 ||
                !bounds.every(Number.isFinite) || bounds[2] <= 0 || bounds[3] <= 0) { reject(); }
            rootSeen = true;
        }
        for (const attribute of Object.values(element.attributes)) {
            if (!isDiagramSvgAttribute(attribute.uri, attribute.name, attribute.value)) { reject(); }
        }
        stack.push(element.local);
        if (element.local === "style") { css = ""; }
    };
    parser.ontext = text => {
        if (stack.length === 0 && text.trim()) { reject(); }
        if (stack.at(-1) === "style") {
            css += text;
            if (css.length > 128 * 1024) { reject(); }
        }
    };
    parser.onclosetag = () => {
        if (stack.pop() === "style" && !isDiagramSvgStyle(css, true)) { reject(); }
    };
    parser.write(xml).close();
    if (!rootSeen || stack.length !== 0) { reject(); }
}
