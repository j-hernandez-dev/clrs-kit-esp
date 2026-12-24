export {
    createVisualizationMessage,
    decodeVisualizationMessage,
    MAX_DIAGRAM_SOURCE_UNITS,
    MAX_DIAGRAM_SVG_UNITS,
    MAX_REPORT_PDF_UNITS,
    VISUALIZATION_PROTOCOL_VERSION,
    WebviewDirection,
    WebviewMode,
    WebviewProtocolError
} from "../../webview/VisualizationProtocol.js";
export { SVG_NAMESPACE, hasInvalidXmlCharacter, replaceInvalidXmlCharacters,
    isDiagramSvgElement, isDiagramSvgAttribute } from "../../webview/DiagramSvgPolicy.js";
