// @ts-check

/**
 * Con código inválido, el diagrama conserva el dibujo de la última revisión
 * válida. Las líneas del texto actual ya no son las de ese dibujo: sin
 * traducirlas, un error o el cursor señalarían otra figura.
 *
 * @typedef {{startLine: number, removedLines: number, addedLines: number}} DiagramRevisionDrift
 * @typedef {{sourceCode: string, sourceOrigin?: {startLine: number, startColumn: number} | null}} DiagramRevision
 */

/** Más que cualquier archivo admitido: todo el texto cuenta como nuevo. */
const WHOLE_TEXT = 1_000_000;

/**
 * El único tramo que cambió entre la revisión dibujada y la actual, o null si
 * las líneas coinciden.
 * @param {DiagramRevision} drawn @param {DiagramRevision} current
 * @returns {DiagramRevisionDrift | null}
 */
export function describeRevisionDrift(drawn, current) {
    const origin = current.sourceOrigin?.startLine ?? 1;
    // Un fragmento que se movió: ninguna línea es comparable.
    if ((drawn.sourceOrigin?.startLine ?? 1) !== origin) {
        return { startLine: 1, removedLines: 0, addedLines: WHOLE_TEXT };
    }
    const before = drawn.sourceCode.split(/\r?\n/u);
    const after = current.sourceCode.split(/\r?\n/u);
    let prefix = 0;
    while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) { prefix++; }
    let suffix = 0;
    while (suffix < Math.min(before.length, after.length) - prefix && before.at(-1 - suffix) === after.at(-1 - suffix)) { suffix++; }
    const removedLines = before.length - prefix - suffix;
    const addedLines = after.length - prefix - suffix;
    return removedLines === 0 && addedLines === 0 ? null : { startLine: origin + prefix, removedLines, addedLines };
}

/**
 * Ubicación equivalente en la revisión dibujada. Una línea nueva no tiene
 * figura todavía: null.
 * @template {{startLine?: number, endLine?: number}} T
 * @param {T | null | undefined} location @param {DiagramRevisionDrift | null | undefined} drift
 * @returns {T | null}
 */
export function locateInDrawnRevision(location, drift) {
    if (location?.startLine == null) { return null; }
    if (!drift) { return location; }
    const { startLine, removedLines, addedLines } = drift;
    const line = location.startLine;
    if (line < startLine) { return location; }
    const offset = line - startLine;
    if (offset < addedLines && offset >= removedLines) { return null; }
    const moved = offset < addedLines ? 0 : removedLines - addedLines;
    return { ...location, startLine: line + moved, ...(location.endLine == null ? {} : { endLine: Math.max(line, location.endLine) + moved }) };
}
