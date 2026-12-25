/** Orden en que aparecen dos ubicaciones en un archivo. */
export function compareLocations(left, right) {
    return (
        (left?.startLine ?? 0) - (right?.startLine ?? 0) ||
        (left?.startColumn ?? 0) - (right?.startColumn ?? 0)
    );
}

/** Lo mismo en un programa de varios archivos: van en el orden en que se ejecutan. */
export function programOrder(linkage = null) {
    const unit = location => linkage?.orderOf(location?.sourceId) ?? 0;

    return (left, right) => unit(left) - unit(right) || compareLocations(left, right);
}
