const MAX_FORMULA_LENGTH = 8192;

export function renderClrsFormula(katex, source, displayMode) {
    if (typeof source !== "string" || source.length > MAX_FORMULA_LENGTH) { return null; }
    return katex.renderToString(source, {
        displayMode,
        throwOnError: false,
        strict: "ignore",
        trust: false,
        maxExpand: 300,
        maxSize: 24,
        output: "html"
    });
}

// Una instancia por función seleccionada. No se comparte HTML entre informes
// y las fórmulas que excedan el presupuesto siguen la ruta de render normal.
export function createReportFormulaRenderer() {
    const htmlByFormula = new Map();
    let remaining = 256 * 1024;

    return (katex, source, displayMode) => {
        if (typeof source !== "string" || source.length > MAX_FORMULA_LENGTH) return null;
        const key = (displayMode ? "block:" : "inline:") + source;
        if (htmlByFormula.has(key)) return htmlByFormula.get(key);

        const html = renderClrsFormula(katex, source, displayMode);
        const size = key.length + html.length;
        if (htmlByFormula.size < 64 && size <= remaining) {
            htmlByFormula.set(key, html);
            remaining -= size;
        }
        return html;
    };
}
