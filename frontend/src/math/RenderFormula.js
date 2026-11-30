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
