/**
 * Caché por pasadas con presupuesto. Una pasada es un dibujo completo: lo que
 * usa no se expulsa aunque supere el presupuesto, porque ese dibujo ya lo
 * necesita entero y volvería a pedirlo todo en el siguiente. El presupuesto
 * limita lo que se conserva de dibujos anteriores.
 */
export function createPassCache({ maxEntries, maxWeight }) {
    const entries = new Map();
    let weight = 0;
    let pass = 0;

    return {
        beginPass() { pass++; },
        get(key) {
            const entry = entries.get(key);
            if (!entry) { return undefined; }
            // Al final del orden de expulsión.
            entries.delete(key);
            entries.set(key, entry);
            entry.pass = pass;
            return entry.value;
        },
        set(key, value, cost) {
            weight += cost - (entries.get(key)?.cost ?? 0);
            entries.delete(key);
            entries.set(key, { value, cost, pass });
            for (const [oldest, entry] of entries) {
                if ((entries.size <= maxEntries && weight <= maxWeight) || entry.pass === pass) { break; }
                entries.delete(oldest);
                weight -= entry.cost;
            }
        },
        clear() {
            entries.clear();
            weight = 0;
        },
        get size() { return entries.size; },
        get weight() { return weight; }
    };
}
