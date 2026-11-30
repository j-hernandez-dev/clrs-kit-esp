/** VS Code reenvía desde el mismo origen efectivo y oculta window.parent a la vista. */
export function isWebviewHostEvent(event, target) {
    if (event == null || event.isTrusted === false) { return false; }
    const parent = target?.parent;
    if (typeof target?.origin === "string") {
        if (event.isTrusted !== true || target.origin === "null" || event.origin !== target.origin ||
            event.source == null || event.source === target) { return false; }
    }
    return parent == null || parent === target || event.source === parent;
}
