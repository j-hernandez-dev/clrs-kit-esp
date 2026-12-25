export class LocationHelper {

    /**
     * Texto que abarca un nodo del CST, del primer al último símbolo escrito. Lo
     * calcula el parser mientras lee; un bloque vacío no tiene ubicación.
     *
     * @param {any} node
     */
    static from(node) {
        const location = node?.location;

        return Number.isFinite(location?.startOffset)
            ? this.fromMerge(location, location)
            : null;
    }

    /** @param {any} token */
    static fromTokens(token) {
        return this.fromMerge(token, token);
    }

    /**
     * @param {any} start
     * @param {any} end
     */
    static fromMerge(start, end) {
        if (!start || !end) {
            return null;
        }

        return {
            startLine: start.startLine,
            startColumn: start.startColumn,
            endLine: end.endLine,
            endColumn: end.endColumn
        };
    }
}
