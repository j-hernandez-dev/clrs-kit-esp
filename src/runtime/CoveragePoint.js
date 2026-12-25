/** Qué se cuenta al medir la cobertura. Una decisión y un ciclo cuentan aparte cuándo se cumplen y cuándo no. */
export const CoverageKind = Object.freeze({
    STATEMENT: "statement",
    BRANCH: "branch",
    LOOP: "loop",
    FUNCTION: "function"
});

/**
 * Un punto del código que se mide. Su identidad es su clase, su lugar y, en una
 * función, su nombre: no dice de qué archivo es, porque lo sabe quien lo pide.
 *
 * @param {string} kind
 * @param {{ startLine?: number, startColumn?: number, endLine?: number, endColumn?: number }|null|undefined} location
 * @param {{ name?: string|null }} [options]
 * @returns {Readonly<{ pointId: string, kind: string, location: any, name?: string }>|null}
 *   Null si no tiene lugar en el código, como lo que agrega el compilador.
 */
export function createCoveragePoint(kind, location, { name = null } = {}) {
    if (!Number.isInteger(location?.startLine)) {
        return null;
    }

    const { startLine, startColumn = 1, endLine = startLine, endColumn = startColumn } = location;

    return Object.freeze({
        pointId: [kind, startLine, startColumn, endLine, endColumn, ...(name == null ? [] : [encodeURIComponent(name)])].join(":"),
        kind,
        location: Object.freeze({ startLine, startColumn, endLine, endColumn }),
        ...(name == null ? {} : { name })
    });
}
