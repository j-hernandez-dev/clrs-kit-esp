// Mermaid preprocesa directivas, entidades propias y fórmulas aun dentro de
// una etiqueta entre comillas. Las expresiones CLRS son texto, no sintaxis Mermaid.
const LABEL_ENTITIES = Object.freeze({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
    "#": "#35;", "%": "#37;", "$": "#36;", "ﬂ": "#64258;", "¶": "#182;"
});

export function escapeMermaidLabel(text) {
    return String(text).replace(/[&<>"#%$ﬂ¶]/gu, character => LABEL_ENTITIES[character]);
}
