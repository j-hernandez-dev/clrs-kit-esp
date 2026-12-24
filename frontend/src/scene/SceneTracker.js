const sameNode = (a, b) => a.type === b.type && a.label.text === b.label.text;

/**
 * Empareja dos listas en orden. Un cambio suele ser contiguo: se reconoce lo que
 * hay antes y después, y lo que queda en medio se empareja por posición si es
 * compatible. Devuelve, para cada elemento nuevo, el índice del anterior o -1.
 */
export function alignSequences(before, after, same, compatible) {
    let start = 0;
    while (start < before.length && start < after.length && same(before[start], after[start])) { start++; }
    const shift = after.length - before.length;
    let end = before.length;
    while (end > start && end + shift > start && same(before[end - 1], after[end - 1 + shift])) { end--; }
    return after.map((item, i) => {
        if (i < start) { return i; }
        if (i >= end + shift) { return i - shift; }
        return i < end && compatible(before[i], item) ? i : -1;
    });
}

// Cada función se reconoce por su nombre, esté donde esté: al aislar una o al
// volver a verlas todas cambia su lugar. Las que quedan sin pareja en ambos lados
// se emparejan en orden, por si sólo se cambiaron de nombre.
function alignScopes(before, after) {
    const pending = new Map(before.map(known => [known.group.id, known]));
    const matches = after.map(group => {
        const known = pending.get(group.id);
        pending.delete(group.id);
        return known;
    });
    const rest = [...pending.values()];
    return matches.map((known, i) => {
        if (known) { return known; }
        const at = rest.findIndex(({ group }) => group.kind === after[i].kind);
        return at < 0 ? null : rest.splice(at, 1)[0];
    });
}

/**
 * Reconoce las piezas de un diagrama de una revisión a la siguiente. Los
 * identificadores del modelo se numeran de nuevo en cada análisis: aquí cada
 * figura conserva una clave propia mientras siga siendo la misma en su función.
 */
export function createSceneTracker() {
    let previous = [];
    let serial = 0;

    function track(scene) {
        const matches = alignScopes(previous, scene.groups);
        return scene.groups.map((group, i) => {
            const known = matches[i];
            const nodeMatches = known
                ? alignSequences(known.group.nodes, group.nodes, sameNode, (a, b) => a.type === b.type) : [];
            const nodes = group.nodes.map((node, j) => known?.nodes[nodeMatches[j]] ?? "n" + serial++);
            const byId = new Map(group.nodes.map((node, j) => [node.id, nodes[j]]));
            const repeated = new Map();
            // Una flecha es la misma si une las mismas figuras por la misma rama.
            const edges = group.edges.map(({ source, target, identity: { relation, insertion } }) => {
                const key = [byId.get(source), byId.get(target), relation, insertion?.branch].join(">");
                const count = repeated.get(key) ?? 0;
                repeated.set(key, count + 1);
                return count ? key + ">" + count : key;
            });
            return { key: known?.key ?? "g" + serial++, group, nodes, edges };
        });
    }

    return {
        /** Claves por ámbito, en el orden de la escena, frente a la última confirmada. */
        track,
        confirm(tracked) { previous = tracked; }
    };
}
