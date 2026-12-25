/** Una ubicación completa, con su archivo si lo indica, o null si le falta algo. */
export function normalizeLocation(location) {
    const { startLine, startColumn, endLine, endColumn, sourceId = null } = location ?? {};

    return [startLine, startColumn, endLine, endColumn].every(Number.isFinite)
        ? Object.freeze({ startLine, startColumn, endLine, endColumn, ...(sourceId == null ? {} : { sourceId }) })
        : null;
}

/**
 * El elemento más pequeño que hay donde está el cursor, o null. También cuenta el
 * que termina justo antes: ahí queda el cursor al escribir un nombre o elegirlo.
 *
 * @template T
 * @param {readonly T[]} items
 * @param {{ line: number, column: number }} position desde 1
 * @param {(item: T) => any} [locationOf]
 * @returns {T|null}
 */
export function findAtCursor(items, position, locationOf = item => item.location) {
    let selected = null;

    if (!Number.isFinite(position?.line) || !Number.isFinite(position?.column)) {
        return null;
    }

    for (const item of items) {
        const location = locationOf(item);

        if (location != null && touches(location, position) &&
            (selected == null || sizeOf(location) < sizeOf(locationOf(selected)))) {
            selected = item;
        }
    }

    return selected;
}

function touches({ startLine, startColumn, endLine, endColumn }, { line, column }) {
    return (line > startLine || (line === startLine && column >= startColumn)) &&
        (line < endLine || (line === endLine && column <= endColumn + 1));
}

function sizeOf({ startLine, startColumn, endLine, endColumn }) {
    return (endLine - startLine) * 1_000_000 + endColumn - startColumn;
}
